"""Relief layer: Copernicus DEM GLO-30 point cloud and multiresolution tiles."""

import ctypes
import json
import math
import os
import sys
import time
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory

import httpx
import numpy as np
from rasterio.enums import Resampling

from clima_nqn.io import era5
from clima_nqn.layers.manifest import MANIFEST_NAME, LayerManifest, load_manifest
from clima_nqn.publish import RELIEF_INDEX
from clima_nqn.stages.ar.catalog import _points_in_polygon

BUCKET_URL = "https://copernicus-dem-30m.s3.amazonaws.com"
SOURCE = "Copernicus DEM GLO-30 (ESA)"
# Verified on registry.opendata.aws/copernicus-dem: free for the general public under the
# Licence linked there. The licence's formal title was not verified.
LICENSE = (
    "Copernicus DEM licence (free basis for the general public; terms at "
    "https://dataspace.copernicus.eu/explore-data/data-collections/"
    "copernicus-contributing-missions/collections-description/COP-DEM)"
)
# AWS registry: "Copernicus DEM 2021 release" (acquisition period not verified).
PERIOD = "2021-01-01/2021-12-31"
# Bbox (lon_min, lat_min, lon_max, lat_max): the whole ERA5 crop rectangle the IVT frames cover (era5.NEUQUEN_BOX is
# N, W, S, E), so the relief spans the same area as the IVT raster.
_N, _W, _S, _E = era5.NEUQUEN_BOX
NEUQUEN_BBOX = (_W, _S, _E, _N)
# degrees: 1/66 so each 1-degree tile decimates to exactly 66 samples (~1.68 km in lat); the 72 tiles of the
# rectangle give 72 * 66^2 = 313,632 points at most (fewer: tiles over the Pacific do not exist), ~3.8 MB.
DEFAULT_STEP = 1 / 66
MAX_BYTES = 15_000_000
STRIDE = 3
_SOURCE_SIZE = 3600
_CORE_SIZE = 225
_TILE_NODATA = -32768
_LEVELS = (("1", 16), ("2", 4))

# backend/src/clima_nqn/io/dem.py -> repo root is parents[4]
_DATA = Path(__file__).resolve().parents[4] / "data"
RAW_DIR = _DATA / "raw" / "glo30"
OUT_DIR = _DATA / "processed" / "relief"


def tile_name(lat: int, lon: int) -> str:
    """Tile name from its south-west corner (integer degrees)."""
    ns, ew = ("N" if lat >= 0 else "S"), ("E" if lon >= 0 else "W")
    return f"Copernicus_DSM_COG_10_{ns}{abs(lat):02d}_00_{ew}{abs(lon):03d}_00_DEM"


def tile_url(lat: int, lon: int) -> str:
    name = tile_name(lat, lon)
    return f"{BUCKET_URL}/{name}/{name}.tif"


def tiles_for_bbox(bbox: tuple[float, float, float, float]) -> list[tuple[int, int]]:
    """(lat, lon) south-west corners of the 1x1 degree tiles covering the bbox."""
    lon_min, lat_min, lon_max, lat_max = bbox
    return [
        (lat, lon)
        for lat in range(math.floor(lat_min), math.ceil(lat_max))
        for lon in range(math.floor(lon_min), math.ceil(lon_max))
    ]


def _absent_marker(path: Path) -> Path:
    return path.with_suffix(".404")


def _source_tiles(
    raw_dir: Path, bbox: tuple[float, float, float, float]
) -> Iterator[tuple[int, int, Path]]:
    for lat, lon in tiles_for_bbox(bbox):
        path = raw_dir / f"{tile_name(lat, lon)}.tif"
        if path.exists():
            yield lat, lon, path
        elif not _absent_marker(path).exists():
            raise FileNotFoundError(f"missing tile {path}; run `clima-nqn dem fetch`")


def fetch_tiles(
    bbox: tuple[float, float, float, float] = NEUQUEN_BBOX,
    dest: Path = RAW_DIR,
    timeout: float = 120.0,
    retries: int = 4,
) -> list[Path]:
    """Stream each tile to `dest`, skipping files that already exist.

    A tile that does not exist in the bucket (HTTP 404: open ocean, no DEM) gets an empty `<name>.404` marker so it is
    not requested again and `build_relief` knows it is absent on purpose; it is not in the returned list.
    """
    dest.mkdir(parents=True, exist_ok=True)
    paths = []
    with httpx.Client(timeout=timeout, follow_redirects=True) as client:
        for lat, lon in tiles_for_bbox(bbox):
            path = dest / f"{tile_name(lat, lon)}.tif"
            if path.exists():
                paths.append(path)
                continue
            if _absent_marker(path).exists():
                continue
            tmp = path.with_suffix(".part")
            for attempt in range(1, retries + 1):
                try:
                    with client.stream("GET", tile_url(lat, lon)) as r:
                        if r.status_code == 404:
                            _absent_marker(path).touch()
                            break
                        r.raise_for_status()
                        with tmp.open("wb") as f:
                            for chunk in r.iter_bytes(1 << 20):
                                f.write(chunk)
                    break
                except httpx.TransportError:
                    if attempt == retries:
                        raise
                    time.sleep(2 * attempt)
            if tmp.exists():
                tmp.rename(path)
                paths.append(path)
    return paths


def find_or_fetch_tiles(
    bbox: tuple[float, float, float, float], source: Path, cache: Path
) -> list[Path]:
    """Read available tiles from source and download missing tiles to a separate cache."""
    paths = []
    for lat, lon in tiles_for_bbox(bbox):
        path = source / f"{tile_name(lat, lon)}.tif"
        if path.is_file():
            paths.append(path)
        else:
            paths.extend(fetch_tiles((lon, lat, lon + 1, lat + 1), cache))
    return paths


def decimate_tile(ds, step: float) -> np.ndarray:
    """Read an open raster decimated to `step` degrees; return (N, 3) float32 [lon, lat, elev]."""
    left, bottom, right, top = ds.bounds
    width = max(1, round((right - left) / step))
    height = max(1, round((top - bottom) / step))
    band = ds.read(1, out_shape=(height, width), resampling=Resampling.average, masked=True)
    data = np.ma.masked_invalid(band)
    if ds.nodata is not None:
        data = np.ma.masked_equal(data, ds.nodata)
    dx, dy = (right - left) / width, (top - bottom) / height
    lon = left + (np.arange(width) + 0.5) * dx
    lat = top - (np.arange(height) + 0.5) * dy
    lon_g, lat_g = np.meshgrid(lon, lat)
    valid = ~np.ma.getmaskarray(data)
    return np.column_stack([lon_g[valid], lat_g[valid], data.data[valid]]).astype(np.float32)


def clip_bbox(pts: np.ndarray, bbox: tuple[float, float, float, float]) -> np.ndarray:
    lon_min, lat_min, lon_max, lat_max = bbox
    keep = (
        (pts[:, 0] >= lon_min) & (pts[:, 0] <= lon_max)
        & (pts[:, 1] >= lat_min) & (pts[:, 1] <= lat_max)
    )  # fmt: skip
    return pts[keep]


def clip_polygon(pts: np.ndarray, ring: list[tuple[float, float]]) -> np.ndarray:
    """Keep the points whose (lon, lat) fall inside `ring` (even-odd ray casting, bbox prefilter)."""
    if len(pts) == 0:
        return pts
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    keep = np.zeros(len(pts), dtype=bool)
    in_box = (
        (pts[:, 0] >= min(xs)) & (pts[:, 0] <= max(xs))
        & (pts[:, 1] >= min(ys)) & (pts[:, 1] <= max(ys))
    )  # fmt: skip
    keep[in_box] = _points_in_polygon(pts[in_box, 0], pts[in_box, 1], ring)
    return pts[keep]


@contextmanager
def _lock_layer_directory(folder: Path) -> Iterator[None]:
    """Serialize the tile swap and manifest writers on POSIX."""
    if os.name != "posix":
        yield
        return

    from fcntl import LOCK_EX, flock

    fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
    try:
        flock(fd, LOCK_EX)
        yield
    finally:
        os.close(fd)


def write_relief(
    pts: np.ndarray, out_dir: Path, bbox: tuple[float, float, float, float], step: float
) -> Path:
    """Write relief.bin (interleaved little-endian Float32), meta and a validated manifest."""
    pts = np.ascontiguousarray(pts, dtype="<f4")
    if pts.nbytes >= MAX_BYTES:
        raise ValueError(f"relief.bin would be {pts.nbytes} bytes, limit is 15 MB")
    out_dir.mkdir(parents=True, exist_ok=True)
    bin_path = out_dir / "relief.bin"
    bin_path.write_bytes(pts.tobytes())
    meta = {
        "count": len(pts),
        "stride": STRIDE,
        "fields": ["lon", "lat", "elev_m"],
        "dtype": "float32-le",
        "bbox": list(bbox),
        "elev_min": float(pts[:, 2].min()) if len(pts) else None,
        "elev_max": float(pts[:, 2].max()) if len(pts) else None,
        "step": step,
    }
    (out_dir / "relief.meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    with _lock_layer_directory(out_dir):
        files = ["relief.bin", "relief.meta.json"]
        if (out_dir / RELIEF_INDEX).is_file():
            files.append(RELIEF_INDEX)
        manifest = LayerManifest(
            id="relief",
            title="Relieve",
            kind="points",
            source=SOURCE,
            period=PERIOD,
            license=LICENSE,
            updated_at=datetime.now(UTC),
            files=files,
        )
        (out_dir / MANIFEST_NAME).write_text(manifest.model_dump_json(indent=2), encoding="utf-8")
    return bin_path


def build_relief(
    raw_dir: Path = RAW_DIR,
    out_dir: Path = OUT_DIR,
    bbox: tuple[float, float, float, float] = NEUQUEN_BBOX,
    step: float = DEFAULT_STEP,
    clip_ring: list[tuple[float, float]] | None = None,
) -> Path:
    """Decimate each tile in turn (one in memory at a time) and write the layer.

    Points are clipped to `bbox` (default: the whole ERA5 rectangle) and, only when `clip_ring` is given, to that
    polygon; by default there is no polygon clip. Tiles marked absent by `fetch_tiles` (`.404`) are skipped; any
    other missing tile is an error.
    """
    import rasterio

    chunks = []
    for _, _, path in _source_tiles(raw_dir, bbox):
        with rasterio.open(path) as ds:
            pts = clip_bbox(decimate_tile(ds, step), bbox)
            chunks.append(pts if clip_ring is None else clip_polygon(pts, clip_ring))
    pts = np.concatenate(chunks) if chunks else np.empty((0, 3), dtype=np.float32)
    return write_relief(pts, out_dir, bbox, step)


def _source_offset(ds, lat: int, lon: int) -> tuple[float, float]:
    transform = ds.transform
    if (
        (ds.width, ds.height) != (_SOURCE_SIZE, _SOURCE_SIZE)
        or ds.crs != "EPSG:4326"
        or transform.b != 0
        or transform.d != 0
        or not math.isclose(transform.a, 1 / _SOURCE_SIZE, abs_tol=1e-12)
        or not math.isclose(transform.e, -1 / _SOURCE_SIZE, abs_tol=1e-12)
    ):
        raise ValueError(f"expected a north-up GLO-30 tile: {ds.name}")
    return transform.c - lon, transform.f - (lat + 1)


def _reduce_source(ds) -> dict[str, np.ndarray]:
    """Read the source in strips aligned to both reduction block sizes."""
    from rasterio.windows import Window

    reduced = {
        level: np.full((_SOURCE_SIZE // block, _SOURCE_SIZE // block), _TILE_NODATA, dtype="<i2")
        for level, block in _LEVELS
    }
    for y in range(0, _SOURCE_SIZE, 256):
        height = min(256, _SOURCE_SIZE - y)
        strip = ds.read(1, window=Window(0, y, _SOURCE_SIZE, height), masked=True)
        valid = np.isfinite(strip.data) & ~np.ma.getmaskarray(strip)
        for level, block in _LEVELS:
            shape = (height // block, block, _SOURCE_SIZE // block, block)
            mask = valid.reshape(shape)
            counts = mask.sum(axis=(1, 3))
            sums = strip.data.reshape(shape).sum(axis=(1, 3), where=mask, dtype=np.float64)
            nonempty = counts > 0
            np.divide(sums, counts, out=sums, where=nonempty)
            np.rint(sums, out=sums)
            means = sums[nonempty]
            if (means <= _TILE_NODATA).any() or (means > 32767).any():
                raise ValueError(f"elevation does not fit Int16 in {ds.name}")
            output = reduced[level][y // block : (y + height) // block]
            output[nonempty] = means
    return reduced


def _write_level(
    staging: Path, sources: dict[tuple[int, int], Path], level: str, block: int
) -> list[str]:
    samples = _SOURCE_SIZE // block
    pieces = samples // _CORE_SIZE
    (staging / "tiles" / level).mkdir(parents=True)
    files = []
    # The center is a reduced degree. Its eight surrounding slices come from adjacent degrees.
    destinations = (slice(0, 1), slice(1, -1), slice(-1, None))
    source_edges = (slice(-1, None), slice(None), slice(0, 1))
    for tile_row, tile_col in sources:
        padded = np.full((samples + 2, samples + 2), _TILE_NODATA, dtype="<i2")
        for y in range(3):
            for x in range(3):
                neighbor = sources.get((tile_row + y - 1, tile_col + x - 1))
                if neighbor is not None:
                    grid = np.load(neighbor / f"{level}.npy", mmap_mode="r")
                    padded[destinations[y], destinations[x]] = grid[source_edges[y], source_edges[x]]
                    del grid
        for row in range(pieces):
            for col in range(pieces):
                y, x = row * _CORE_SIZE, col * _CORE_SIZE
                tile = padded[y : y + _CORE_SIZE + 2, x : x + _CORE_SIZE + 2]
                if (tile[1:-1, 1:-1] != _TILE_NODATA).any():
                    name = f"tiles/{level}/{tile_col * pieces + col}_{tile_row * pieces + row}.bin"
                    tile.tofile(staging / name)
                    files.append(name)
    return sorted(files)


def _exchange_directories(first: Path, second: Path) -> None:
    """Swap same-filesystem directories in one rename so the active index never disappears."""
    libc = ctypes.CDLL(None, use_errno=True)
    first_path, second_path = os.fsencode(first), os.fsencode(second)
    if sys.platform == "linux" and hasattr(libc, "renameat2"):
        result = libc.renameat2(-100, first_path, -100, second_path, 2)  # AT_FDCWD, RENAME_EXCHANGE
    elif sys.platform == "darwin":
        result = libc.renamex_np(first_path, second_path, 2)  # RENAME_SWAP
    else:
        raise OSError("replacing relief tiles requires atomic directory exchange")
    if result:
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error), first, None, second)


def _install_tiles(staging: Path, out_dir: Path, manifest: LayerManifest) -> None:
    active = out_dir / "tiles"
    candidate = staging / "tiles"
    staged_manifest = staging / MANIFEST_NAME
    if RELIEF_INDEX not in manifest.files:
        manifest.files.append(RELIEF_INDEX)
        staged_manifest.write_text(manifest.model_dump_json(indent=2), encoding="utf-8")

    replacing = active.exists() or active.is_symlink()
    if replacing:
        _exchange_directories(candidate, active)
    else:
        candidate.rename(active)
    try:
        if staged_manifest.is_file():
            staged_manifest.replace(out_dir / MANIFEST_NAME)
    except OSError:
        if replacing:
            _exchange_directories(candidate, active)
        else:
            active.rename(candidate)
        raise


def build_relief_tiles(
    raw_dir: Path = RAW_DIR,
    out_dir: Path = OUT_DIR,
    bbox: tuple[float, float, float, float] = NEUQUEN_BBOX,
) -> Path:
    """Build the bordered pyramids for the source degrees covering bbox."""
    import rasterio

    manifest = load_manifest(out_dir / MANIFEST_NAME)
    if manifest.id != "relief":
        raise ValueError(f"expected a relief layer in {out_dir}")
    west, south, east, north = bbox
    if not west < east or not south < north:
        raise ValueError("bbox must have positive width and height")
    west, south, east, north = math.floor(west), math.floor(south), math.ceil(east), math.ceil(north)
    with TemporaryDirectory(prefix=".relief-tiles-", dir=out_dir) as tmp:
        staging = Path(tmp)
        sources = {}
        offset = None
        with rasterio.Env(GDAL_CACHEMAX=32 * 1024**2):
            for lat, lon, path in _source_tiles(raw_dir, bbox):
                with rasterio.open(path) as ds:
                    current_offset = _source_offset(ds, lat, lon)
                    if offset is None:
                        offset = current_offset
                    elif not np.allclose(offset, current_offset, rtol=0, atol=1e-9):
                        raise ValueError(f"source tile does not align with the relief grid: {path}")
                    grids = _reduce_source(ds)
                row, col = north - lat - 1, lon - west
                source = staging / f"{row}_{col}"
                source.mkdir()
                for level, grid in grids.items():
                    np.save(source / f"{level}.npy", grid)
                sources[row, col] = source
                del grids, grid
        if offset is None:
            offset = (-0.5 / _SOURCE_SIZE, 0.5 / _SOURCE_SIZE)
        levels = []
        for level, block in _LEVELS:
            pieces = _SOURCE_SIZE // block // _CORE_SIZE
            levels.append({
                "id": level, "step": block / _SOURCE_SIZE, "span": 1 / pieces,
                "cols": (east - west) * pieces, "rows": (north - south) * pieces,
                "files": _write_level(staging, sources, level, block),
            })
        index = {
            "version": 1, "origin": [west + offset[0], north + offset[1]],
            "core": _CORE_SIZE, "border": 1, "nodata": _TILE_NODATA, "levels": levels,
        }
        (staging / RELIEF_INDEX).write_text(json.dumps(index), encoding="utf-8")
        with _lock_layer_directory(out_dir):
            _install_tiles(staging, out_dir, load_manifest(out_dir / MANIFEST_NAME))
    return out_dir / RELIEF_INDEX

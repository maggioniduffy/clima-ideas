"""Build flowsim terrain and rainfall inputs from a published debris layer."""

import json
import math
from itertools import pairwise
from pathlib import Path
from tempfile import TemporaryDirectory

import rasterio
from shapely.geometry import shape

from clima_nqn.io import dem
from clima_nqn.layers.manifest import MANIFEST_NAME, load_manifest
from clima_nqn.publish import FLOOD_INDEX
from clima_nqn.stages.debris.run import read_dem
from clima_nqn.stages.debris.scs import runoff_depth_mm

DURATION_S = 86400
STEP_S = 1800
STEP_H = STEP_S / 3600
BLOCK_COUNT = DURATION_S // STEP_S
DEM_BUFFER_DEG = 0.003
STORMS_FILE = "flood/storms.json"
DEM_PATH = "flood/dem/{id}.tif"
UNVERIFIED = "sin verificar"


def _duration_blocks(depth_mm: dict[str, float]) -> list[float]:
    """Half-hour depth increments in duration order, before alternating placement."""
    table = sorted((float(duration), depth) for duration, depth in depth_mm.items())
    if (
        len(table) < 2
        or table[0][0] != STEP_H
        or table[-1][0] != DURATION_S / 3600
        or any(not math.isfinite(depth) or depth <= 0 for _, depth in table)
        or any(d1 <= d0 or p1 < p0 for (d0, p0), (d1, p1) in pairwise(table))
    ):
        raise ValueError("La tabla IDF debe abarcar de 0,5 a 24 h y tener profundidades crecientes.")
    depths = [0.0, table[0][1]]
    for (d0, p0), (d1, p1) in pairwise(table):
        exponent = math.log(p1 / p0) / math.log(d1 / d0)
        for block in range(math.floor(d0 / STEP_H) + 1, math.floor(d1 / STEP_H) + 1):
            duration = block * STEP_H
            depths.append(p1 if duration == d1 else p0 * (duration / d0) ** exponent)
    return [current - previous for previous, current in pairwise(depths)]


def gross_blocks(depth_mm: dict[str, float]) -> list[float]:
    """Gross depths in mm, highest at the center with smaller blocks on alternating sides."""
    ranked = sorted(_duration_blocks(depth_mm), reverse=True)
    blocks = [0.0] * BLOCK_COUNT
    center = BLOCK_COUNT // 2 - 1
    for offset, depth in enumerate(ranked):
        position = center + (offset + 1) // 2 * (1 if offset % 2 else -1)
        blocks[position] = depth
    return blocks


def build_storms(peaks: dict) -> tuple[dict, list[str]]:
    rain = peaks["rain"]
    storms = {}
    notes = []
    for period in peaks["return_periods"]:
        t = f"{period:g}"
        depth_mm = rain["depth_mm"][t]
        blocks = gross_blocks(depth_mm)
        deviations = []
        for duration, depth in depth_mm.items():
            n = round(float(duration) / STEP_H)
            if n * STEP_H != float(duration):
                continue
            largest = max(math.fsum(blocks[i : i + n]) for i in range(BLOCK_COUNT - n + 1))
            if not math.isclose(depth, largest, abs_tol=1e-8):
                deviations.append(f"{duration} h: {largest - depth:+.3f} mm")
        if deviations:
            notes.append(
                f"T = {t} años: los incrementos de la tabla IDF no son monótonos. "
                "Al ordenar los bloques, las profundidades máximas difieren de la tabla "
                f"({', '.join(deviations)})."
            )

        scenarios = {}
        for scenario in peaks["cn"]["scenarios"]:
            cn = scenario["cn"]
            cumulative = excess = 0.0
            series = []
            for i, block in enumerate(blocks):
                cumulative += block
                runoff = runoff_depth_mm(cumulative, cn)
                series.append({"t_s": i * STEP_S, "intensity_mm_h": (runoff - excess) / STEP_H})
                excess = runoff
            scenarios[scenario["id"]] = {
                "series": series,
                "total_mm": math.fsum(blocks),
                "excess_mm": excess,
            }
        storms[t] = scenarios
    return {
        "version": 1,
        "source": rain["source"],
        "period": rain["period"],
        "method": "Bloques alternos con interpolación log-log y exceso SCS-CN (Ia = 0,2 S); "
        "criterios propios del proyecto, sin verificar.",
        "duration_s": DURATION_S,
        "step_s": STEP_S,
        "storms": storms,
    }, notes


def _read_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _write_json(path: Path, payload: dict) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")


def write_inputs(layer_dir: Path, dem_dir: Path, ids: list[str] | None = None) -> tuple[Path, list[str]]:
    manifest_path = layer_dir / MANIFEST_NAME
    manifest = load_manifest(manifest_path)
    if manifest.id != "debris-catchments":
        raise ValueError("El manifiesto debe corresponder a la capa debris-catchments.")
    peaks = _read_json(layer_dir / "peaks.json")
    features = {
        str(feature["properties"]["id"]): feature
        for feature in _read_json(layer_dir / "catchments.geojson")["features"]
    }
    if ids is None:
        ids = [
            identifier
            for identifier, feature in features.items()
            if not feature["properties"]["planar_flow"] and feature["properties"]["overlaps_id"] is None
        ]
    ids = list(dict.fromkeys(ids))
    for identifier in ids:
        if not (identifier.isascii() and identifier.isdecimal() and identifier in features):
            raise ValueError(f"ID de cuenca desconocido: {identifier!r}.")

    storms, storm_notes = build_storms(peaks)
    notes = [
        "Manning n = 0,035: elección propia del proyecto, sin verificar.",
        "Bloques alternos y exceso SCS-CN: elecciones propias del proyecto, sin verificar.",
        "Modelo verificado con casos de referencia; sin verificar para sitios reales.",
        *storm_notes,
    ]
    (layer_dir / "flood/dem").mkdir(parents=True, exist_ok=True)
    files = [STORMS_FILE]
    with TemporaryDirectory(prefix="flowsim-tiles-") as tile_cache:
        for identifier in ids:
            left, bottom, right, top = shape(features[identifier]["geometry"]).bounds
            bbox = (
                left - DEM_BUFFER_DEG,
                bottom - DEM_BUFFER_DEG,
                right + DEM_BUFFER_DEG,
                top + DEM_BUFFER_DEG,
            )
            data, transform = read_dem(bbox, dem_dir, tile_cache=Path(tile_cache))
            rel = DEM_PATH.format(id=identifier)
            with rasterio.open(
                layer_dir / rel,
                "w",
                driver="GTiff",
                height=data.shape[0],
                width=data.shape[1],
                count=1,
                dtype="float32",
                crs="EPSG:4326",
                transform=transform,
                nodata=math.nan,
                compress="deflate",
                predictor=3,
            ) as dst:
                dst.write(data, 1)
            files.append(rel)

    catchments = peaks.get("catchments_source", {})
    _write_json(layer_dir / STORMS_FILE, storms)
    path = layer_dir / FLOOD_INDEX
    _write_json(
        path,
        {
            "version": 1,
            "ids": ids,
            "dem": {
                "path": DEM_PATH,
                "source": {
                    "name": dem.SOURCE,
                    "attribution": dem.LICENSE,
                    "period": dem.PERIOD,
                    "verified": False,
                    "url": "https://registry.opendata.aws/copernicus-dem/",
                },
            },
            "catchment": {
                "source": " · ".join(catchments.get("sources", [])) or UNVERIFIED,
                "period": " · ".join(catchments.get("periods", [])) or UNVERIFIED,
            },
            "manning": {"n": 0.035, "source": UNVERIFIED, "period": UNVERIFIED},
            "cell_size_m": 30,
            "tail_s": 21600,
            "storms": STORMS_FILE,
            "files": files,
            "notes": notes,
        },
    )
    payload = _read_json(manifest_path)
    files = payload["files"]
    if files.count(FLOOD_INDEX) != 1:
        if FLOOD_INDEX in files:
            start = files.index(FLOOD_INDEX) + 1
            files[start:] = [name for name in files[start:] if name != FLOOD_INDEX]
        else:
            files.append(FLOOD_INDEX)
        with TemporaryDirectory(dir=layer_dir, prefix=".flowsim-") as staging:
            staged_manifest = Path(staging) / MANIFEST_NAME
            _write_json(staged_manifest, payload)
            staged_manifest.replace(manifest_path)
    return path, storm_notes

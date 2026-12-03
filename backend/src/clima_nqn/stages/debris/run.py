"""Run F4.1 over a bbox: mosaic GLO-30 tiles (io/dem.py), read target GeoJSON, write catchments Parquet.

Targets GeoJSON: LineString/Polygon features (lon/lat) with ``properties.name`` (or ``ref``). Roads can be
exported from OSM with Overpass (e.g. ``way["ref"~"^(RN ?5|RN ?7|5|7)$"]`` inside the Neuquén area; exact tag
values sin verificar). Overpass was not reachable from the dev container, so no run on real roads exists yet.
"""

from __future__ import annotations

import json
import math
from contextlib import ExitStack
from pathlib import Path

import numpy as np
from shapely.geometry import shape

from clima_nqn.io import dem
from clima_nqn.stages.debris import catchments

OUT_PATH = dem._DATA / "processed" / "debris" / "catchments.parquet"


def load_targets(path: Path) -> list[tuple[str, object]]:
    gj = json.loads(path.read_text(encoding="utf-8"))
    out = []
    for i, f in enumerate(gj["features"]):
        props = f.get("properties") or {}
        out.append(
            (str(props.get("name") or props.get("ref") or f"target_{i}"), shape(f["geometry"]))
        )
    return out


def read_dem(
    bbox: tuple[float, float, float, float],
    raw_dir: Path = dem.RAW_DIR,
    *,
    tile_cache: Path | None = None,
):
    """Mosaic and crop to bbox, returning (float array with NaN nodata, Affine).

    With a separate tile cache, leave raw_dir read-only and cover the full bbox
    with cells aligned to the source grid.
    """
    import rasterio
    from rasterio.merge import merge

    paths = (
        dem.fetch_tiles(bbox, raw_dir)
        if tile_cache is None
        else dem.find_or_fetch_tiles(bbox, raw_dir, tile_cache)
    )
    with ExitStack() as stack:
        srcs = [stack.enter_context(rasterio.open(path)) for path in paths]
        bounds = bbox if tile_cache is None else _cover_on_source_grid(bbox, srcs)
        arr, transform = merge(srcs, bounds=bounds, nodata=np.nan, dtype="float32")
    return arr[0].astype("float64"), transform


def _cover_on_source_grid(bbox, sources):
    if not sources:
        raise ValueError("No hay teselas GLO-30 para cubrir la cuenca.")
    grid = sources[0].transform
    inverse = ~grid
    for source in sources:
        transform = source.transform
        col, row = inverse @ (transform.c, transform.f)
        if (
            source.crs is None
            or source.crs.to_epsg() != 4326
            or not transform.is_rectilinear
            or not transform.a > 0 > transform.e
            or not math.isclose(transform.a, grid.a)
            or not math.isclose(transform.e, grid.e)
            or not math.isclose(col, round(col), abs_tol=1e-6, rel_tol=0)
            or not math.isclose(row, round(row), abs_tol=1e-6, rel_tol=0)
        ):
            raise ValueError("Las teselas GLO-30 deben compartir una grilla EPSG:4326.")
    left, bottom, right, top = bbox
    first_col, first_row = inverse @ (left, top)
    last_col, last_row = inverse @ (right, bottom)
    west, north = grid @ (math.floor(first_col), math.floor(first_row))
    east, south = grid @ (math.ceil(last_col), math.ceil(last_row))
    return west, south, east, north


def run(
    bbox: tuple[float, float, float, float],
    targets_path: Path,
    out: Path = OUT_PATH,
    min_area_km2: float = catchments.DEFAULT_MIN_AREA_KM2,
    max_area_km2: float = catchments.DEFAULT_MAX_AREA_KM2,
) -> tuple[Path, int]:
    arr, transform = read_dem(bbox)
    found = catchments.delineate(
        arr, transform, load_targets(targets_path), min_area_km2, max_area_km2
    )
    return catchments.write_parquet(found, out), len(found)

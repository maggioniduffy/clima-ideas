import json
import math

import numpy as np
import pytest
import rasterio
from rasterio.transform import from_origin
from typer.testing import CliRunner

from clima_nqn.cli import app
from clima_nqn.io import dem

DURATIONS = (0.5, 1, 2, 3, 6, 12, 24)
RAIN = {
    "2": [6.5, 10.4, 15.3, 18.1, 22.5, 28.9, 35.9],
    "5": [9.9, 15.0, 22.2, 26.9, 34.4, 46.6, 59.5],
    "10": [12.5, 17.9, 26.8, 33.4, 44.2, 61.0, 78.7],
    "25": [16.1, 21.2, 32.8, 42.5, 59.2, 83.0, 108.0],
    "50": [19.2, 23.6, 37.4, 49.9, 72.7, 102.4, 134.2],
    "100": [22.4, 25.9, 42.0, 57.8, 88.4, 125.0, 164.4],
}
CNS = {"hsg-b": 77, "hsg-c": 85, "hsg-d": 88}
# At these durations the published IDF has rising marginal intensities, so ranking
# the half-hour blocks by intensity changes the maximum contiguous depths.
WINDOW_DEVIATIONS_MM = {
    ("2", 6): 0.0536,
    ("5", 6): 0.2476,
    ("10", 6): 0.1478,
    ("25", 1): 1.0658,
    ("50", 1): 2.8945,
    ("50", 2): 2.0319,
    ("100", 1): 4.9647,
    ("100", 2): 4.6647,
    ("100", 3): 2.2279,
    ("100", 6): 0.1082,
}


@pytest.fixture
def peaks():
    return {
        "return_periods": [float(t) for t in RAIN],
        "rain": {
            "source": "GPM IMERG Final V07",
            "period": "2000/01–2024/25 (años julio–junio)",
            "depth_mm": {
                t: {f"{d:g}": v for d, v in zip(DURATIONS, values, strict=True)}
                for t, values in RAIN.items()
            },
        },
        "cn": {"scenarios": [{"id": name, "cn": cn} for name, cn in CNS.items()]},
        "catchments_source": {"sources": [dem.SOURCE], "periods": [dem.PERIOD]},
        "n_ranked": 1,
    }


def _runoff(depth, cn, storage_factor):
    storage = storage_factor * (100 / cn - 1)
    available = max(0, depth - 0.2 * storage)
    return available**2 / (available + storage)


def test_full_storm_matrix(peaks):
    from clima_nqn.stages.debris.flowsim_inputs import build_storms, gross_blocks

    payload, notes = build_storms(peaks)
    assert payload["duration_s"] == 86400
    assert payload["step_s"] == 1800
    assert payload["source"] == peaks["rain"]["source"]
    assert payload["period"] == peaks["rain"]["period"]
    assert list(payload["storms"]) == list(RAIN)
    assert len(notes) == 6
    assert _runoff(5, 80, 10) == pytest.approx(2.89, abs=0.005)

    previous_t = dict.fromkeys(CNS, 0)
    for t, storms in payload["storms"].items():
        gross = gross_blocks(peaks["rain"]["depth_mm"][t])
        assert len(gross) == 48 and min(gross) >= 0
        for d, depth in zip(DURATIONS, RAIN[t], strict=True):
            n = int(2 * d)
            actual = max(math.fsum(gross[i : i + n]) for i in range(49 - n))
            expected = depth + WINDOW_DEVIATIONS_MM.get((t, d), 0)
            assert actual == pytest.approx(expected, abs=0.0001)
            if (t, d) in WINDOW_DEVIATIONS_MM:
                assert any(f"T = {t} " in note and f"{d:g} h" in note for note in notes)
        assert list(storms) == list(CNS)
        previous_cn = 0
        for name, cn in CNS.items():
            storm = storms[name]
            series = storm["series"]
            assert [block["t_s"] for block in series] == list(range(0, 86400, 1800))
            assert all(block["intensity_mm_h"] >= 0 for block in series)
            total = RAIN[t][-1]
            assert storm["total_mm"] == pytest.approx(total)
            excess = math.fsum(block["intensity_mm_h"] / 2 for block in series)
            assert excess == pytest.approx(_runoff(total, cn, 254))
            assert storm["excess_mm"] == pytest.approx(excess)
            assert excess > previous_cn and excess > previous_t[name]
            previous_cn = previous_t[name] = excess


def _tile(folder, lon, base):
    path = folder / f"{dem.tile_name(0, lon)}.tif"
    cells = np.arange(10_000, dtype="float32").reshape(100, 100) + base
    if lon == 1:
        cells[49, 0] = -9999
        cells[50, 1] = np.nan
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        width=100,
        height=100,
        count=1,
        dtype="float32",
        nodata=-9999,
        crs="EPSG:4326",
        transform=from_origin(lon, 1, 0.01, 0.01),
    ) as dst:
        dst.write(cells, 1)
    return path


def _feature(identifier, *, planar=False, overlap=None):
    return {
        "type": "Feature",
        "properties": {"id": identifier, "planar_flow": planar, "overlaps_id": overlap},
        "geometry": {
            "type": "Polygon",
            "coordinates": [[[0.989, 0.489], [1.011, 0.489], [1.011, 0.511], [0.989, 0.489]]],
        },
    }


def test_cli_writes_only_ranked_inputs_and_native_dem_cells(tmp_path, monkeypatch, peaks):
    layer = tmp_path / "debris-catchments"
    layer.mkdir()
    tile_dir = tmp_path / "tiles"
    tile_dir.mkdir()
    west, east = _tile(tile_dir, 0, 0), _tile(tile_dir, 1, 10000)
    source_stats = {p: p.stat().st_mtime_ns for p in (west, east)}

    def unexpected_fetch(*_args, **_kwargs):
        pytest.fail("Both tiles are already in the supplied directory")

    monkeypatch.setattr(dem, "fetch_tiles", unexpected_fetch)
    manifest = {
        "id": layer.name,
        "title": "Cuencas",
        "kind": "polygons",
        "source": dem.SOURCE,
        "period": dem.PERIOD,
        "license": dem.LICENSE,
        "updated_at": "2026-01-02T03:04:05Z",
        "files": ["catchments.geojson", "peaks.json"],
    }
    manifest_text = json.dumps(manifest)
    (layer / "manifest.json").write_text(manifest_text)
    (layer / "peaks.json").write_text(json.dumps(peaks))
    features = [_feature(7), _feature(8, planar=True), _feature(9, overlap=7)]
    (layer / "catchments.geojson").write_text(json.dumps({"features": features}))
    command = ["debris", "flowsim-inputs", str(layer), "--dem-dir", str(tile_dir)]
    result = CliRunner().invoke(app, command)
    assert result.exit_code == 0, result.output or result.exception
    updated = json.loads((layer / "manifest.json").read_text())
    assert list(updated) == list(manifest)
    assert updated == {**manifest, "files": [*manifest["files"], "flood/index.json"]}
    assert {p: p.stat().st_mtime_ns for p in tile_dir.iterdir()} == source_stats
    index = json.loads((layer / "flood/index.json").read_text())
    assert index["ids"] == ["7"]
    assert index["files"] == ["flood/storms.json", "flood/dem/7.tif"]
    assert index["cell_size_m"] == 30
    assert index["tail_s"] == 21600
    assert index["catchment"] == {"source": dem.SOURCE, "period": dem.PERIOD}
    assert index["dem"]["path"] == "flood/dem/{id}.tif"
    assert index["dem"]["source"]["verified"] is False
    assert index["manning"] == {"n": 0.035, "source": "sin verificar", "period": "sin verificar"}
    assert any("Manning" in note and "propia" in note for note in index["notes"])
    with rasterio.open(layer / "flood/dem/7.tif") as ds:
        assert ds.crs.to_epsg() == 4326
        assert ds.dtypes == ("float32",)
        assert ds.bounds.left <= 0.986 and ds.bounds.right >= 1.014
        assert ds.bounds.bottom <= 0.486 and ds.bounds.top >= 0.514
        assert math.isnan(ds.nodata)
        with rasterio.open(west) as left, rasterio.open(east) as right:
            for row, col in np.ndindex(ds.shape):
                x, y = ds.xy(row, col)
                source = left if x < 1 else right
                assert source.xy(*source.index(x, y)) == pytest.approx((x, y))
                value = next(source.sample([(x, y)]))[0]
                actual = ds.read(1)[row, col]
                if value == source.nodata or np.isnan(value):
                    assert np.isnan(actual)
                else:
                    assert actual == value
    explicit = CliRunner().invoke(app, [*command, "--ids", "9,8"])
    assert explicit.exit_code == 0, explicit.output or explicit.exception
    assert json.loads((layer / "manifest.json").read_text()) == updated
    assert json.loads((layer / "flood/index.json").read_text())["ids"] == ["9", "8"]
    assert CliRunner().invoke(app, [*command, "--ids", "../7"]).exit_code != 0


def test_legacy_read_dem_keeps_requested_origin(tmp_path, monkeypatch):
    from clima_nqn.stages.debris.run import read_dem

    tile = _tile(tmp_path, 0, 0)
    monkeypatch.setattr(dem, "fetch_tiles", lambda bbox, raw_dir: [tile])
    bbox = (0.103, 0.493, 0.137, 0.527)
    data, transform = read_dem(bbox, tmp_path)
    assert transform.c == bbox[0] and transform.f == bbox[3]
    assert data.dtype == np.dtype("float64")
    assert data.shape == (3, 3)

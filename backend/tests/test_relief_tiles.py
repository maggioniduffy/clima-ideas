import json
from pathlib import Path

import numpy as np
import pytest
import rasterio
from fastapi.testclient import TestClient
from rasterio.transform import from_origin
from rasterio.windows import Window
from typer.testing import CliRunner

from clima_nqn.api.app import create_app
from clima_nqn.cli import app
from clima_nqn.io import dem
from clima_nqn.publish import plan_layer_uploads, plan_uploads

NODATA = -32768
SHIFT = 1 / 7200
BOX = (-2.0, -2.0, 0.0, 0.0)
INDEX = "tiles/index.json"


def _base(out: Path) -> None:
    dem.write_relief(np.array([[-1, -1, 50]]), out, BOX, dem.DEFAULT_STEP)


def _raw_path(raw: Path, lat: int, lon: int) -> Path:
    return raw / f"{dem.tile_name(lat, lon)}.tif"


def _raster(raw: Path, lat: int, lon: int, patches=()) -> None:
    raw.mkdir(exist_ok=True)
    with rasterio.open(
        _raw_path(raw, lat, lon),
        "w",
        driver="GTiff",
        width=3600,
        height=3600,
        count=1,
        dtype="float32",
        crs="EPSG:4326",
        transform=from_origin(lon - SHIFT, lat + 1 + SHIFT, 1 / 3600, 1 / 3600),
        nodata=NODATA,
        tiled=True,
        sparse_ok=True,
        blockxsize=256,
        blockysize=256,
    ) as ds:
        for y, x, values in patches:
            ds.write(values, 1, window=Window(x, y, *values.shape[::-1]))


def _patch(seed: int) -> np.ndarray:
    vals = np.arange(16 * 16, dtype="float32").reshape(16, 16) - seed * 10
    vals[::2] = NODATA
    return vals


def _oracle(samples, patches, block):
    """Trace each nonempty source block independently into global sample coordinates."""
    result = {}
    for tile_x, tile_y, y, x, data in patches:
        for i in range(0, data.shape[0], block):
            for j in range(0, data.shape[1], block):
                pixels = data[i : i + block, j : j + block]
                valid = pixels[(pixels != NODATA) & np.isfinite(pixels)]
                if valid.size:
                    row = tile_y * samples + (y + i) // block
                    col = tile_x * samples + (x + j) // block
                    result[row, col] = round(float(np.mean(valid, dtype=np.float64)))
    return result


def test_relief_tiles_format_all_borders_corners_and_both_levels(tmp_path):
    raw, out = tmp_path / "raw", tmp_path / "relief"
    _base(out)
    base = [(out / file).read_bytes() for file in ["relief.bin", "relief.meta.json"]]
    original = json.loads((out / "manifest.json").read_text())
    patches = []
    for y, x in [(0, 0), (0, 1), (1, 0), (1, 1)]:
        cells = [
            (r, c, _patch((y * 2 + x) * 4 + n))
            for n, (r, c) in enumerate([(0, 0), (0, 3584), (3584, 0), (3584, 3584)])
        ]
        near_half = np.full((16, 16), NODATA, dtype="float32")
        near_half[0, :4] = [-2.5001, -2.4999, -2.5, -3.5]
        near_half[0, 4:8] = [-2.5, -2.5, -2.5, -2.5]
        near_half[4, :4] = [-2.4999, -2.4999, -2.4999, np.nan]
        near_half[4, 4:8] = [-2.5001, -2.5001, -2.5001, np.inf]
        cells.extend([(896, 896, near_half), (912, 912, _patch(50))])
        _raster(raw, -1 - y, -2 + x, cells)
        patches.extend((x, y, r, c, vals) for r, c, vals in cells)
    # Noninteger edges select the same source tiles, and the origin uses their true edge.
    index = dem.build_relief_tiles(raw, out, (-1.9, -1.9, -0.1, -0.1))
    assert index == out / INDEX
    manifest = json.loads((out / "manifest.json").read_text())
    assert manifest == {**original, "files": [*original["files"], INDEX]}
    assert base == [(out / file).read_bytes() for file in ["relief.bin", "relief.meta.json"]]
    payload = json.loads(index.read_text())
    assert payload["origin"] == pytest.approx([-2 - SHIFT, SHIFT])
    assert {key: payload[key] for key in ("version", "core", "border", "nodata")} == {
        "version": 1,
        "core": 225,
        "border": 1,
        "nodata": NODATA,
    }
    expectations = [("1", 16, 1, 2), ("2", 4, 0.25, 8)]
    for level, (level_id, block, span, n) in zip(payload["levels"], expectations, strict=True):
        samples = 3600 // block
        points = _oracle(samples, patches, block)
        if block == 4:
            assert [points[i, j] for i, j in [(224, 225), (225, 224), (225, 225)]] == [-2, -2, -3]
        cores = {(col // 225, row // 225) for row, col in points}
        files = sorted(f"tiles/{level_id}/{col}_{row}.bin" for col, row in cores)
        assert level == {
            "id": level_id,
            "step": 1 / samples,
            "span": span,
            "cols": n,
            "rows": n,
            "files": files,
        }
        for col, row in cores:
            path = out / f"tiles/{level_id}/{col}_{row}.bin"
            expect = np.full((227, 227), NODATA, dtype="<i2")
            for (y, x), height in points.items():
                i, j = y - row * 225 + 1, x - col * 225 + 1
                if 0 <= i < 227 and 0 <= j < 227:
                    expect[i, j] = height
            assert path.stat().st_size == 103_058
            np.testing.assert_array_equal(np.fromfile(path, dtype="<i2").reshape(227, 227), expect)
        assert (
            sorted(p.relative_to(out).as_posix() for p in (out / "tiles" / level_id).glob("*.bin"))
            == files
        )


def test_relief_tiles_marked_and_unmarked_missing_rebuild_and_rollback(tmp_path):
    raw, out = tmp_path / "raw", tmp_path / "relief"
    _base(out)
    _raster(raw, -1, -2, [(0, 3584, _patch(1))])
    absent = _raw_path(raw, -1, -1)
    bbox = (-2, -1, 0, 0)
    with pytest.raises(FileNotFoundError, match="missing tile"):
        dem.build_relief_tiles(raw, out, bbox)
    assert not (out / INDEX).exists()
    absent.with_suffix(".404").touch()
    index = dem.build_relief_tiles(raw, out, bbox)
    level = np.fromfile(out / "tiles/1/0_0.bin", dtype="<i2").reshape(227, 227)
    assert (level[:, -1] == NODATA).all()
    _raster(raw, -1, -1, [(0, 0, _patch(4))])
    dem.build_relief_tiles(raw, out, bbox)
    before = {p.relative_to(out): p.read_bytes() for p in out.rglob("*") if p.is_file()}
    absent.write_bytes(b"broken")
    with pytest.raises(rasterio.errors.RasterioIOError):
        dem.build_relief_tiles(raw, out, bbox)
    assert before == {p.relative_to(out): p.read_bytes() for p in out.rglob("*") if p.is_file()}
    # Remove the old east tile from the selected rectangle and rebuild into the same layer.
    dem.build_relief_tiles(raw, out, (-2, -1, -1, 0))
    stale = "tiles/1/1_0.bin"
    assert not (out / stale).exists()
    assert stale not in index.read_text()
    assert (
        TestClient(create_app(tmp_path))
        .get("/layers/relief/data", params={"file": stale})
        .status_code
        == 404
    )
    _base(out)
    assert INDEX in json.loads((out / "manifest.json").read_text())["files"]
    index.unlink()
    _base(out)
    assert INDEX not in json.loads((out / "manifest.json").read_text())["files"]


def test_relief_tiles_cli_builds_an_empty_index_for_a_full_nodata_tile(tmp_path, monkeypatch):
    raw, out = tmp_path / "raw", tmp_path / "relief"
    _base(out)
    _raster(raw, -1, -2)
    original = dem.build_relief_tiles
    monkeypatch.setattr(
        dem, "build_relief_tiles", lambda raw, out: original(raw, out, (-2, -1, -1, 0))
    )
    result = CliRunner().invoke(app, ["dem", "tiles", "--raw", str(raw), "--out", str(out)])
    assert result.exit_code == 0, result.output
    assert INDEX in result.output
    levels = json.loads((out / INDEX).read_text())["levels"]
    assert [level["files"] for level in levels] == [[], []]


def test_relief_tiles_index_allowlist_for_api_and_publish(tmp_path):
    out = tmp_path / "relief"
    _base(out)
    # Even a manifest entry cannot bypass the piece allowlist.
    manifest = json.loads((out / "manifest.json").read_text())
    known, finer, hidden = "tiles/1/0_0.bin", "tiles/2/0_0.bin", "tiles/1/1_0.bin"
    (out / "manifest.json").write_text(
        json.dumps({**manifest, "files": [*manifest["files"], INDEX, hidden]})
    )
    (out / "tiles/1").mkdir(parents=True)
    (out / "tiles/2").mkdir()
    for name in [known, finer, hidden, "tiles/1/other.txt"]:
        (out / name).write_bytes(b"piece")
    outside = tmp_path / "outside.bin"
    outside.write_bytes(b"private")
    escape = "tiles/1/2_0.bin"
    (out / escape).symlink_to(outside)
    bad = [
        f"{out}/{hidden}",
        "tiles/1/../2/0_0.bin",
        escape,
        "tiles/1/other.txt",
        "tiles/1/3_0.bin",
    ]
    index = out / INDEX
    index.write_text(
        json.dumps(
            {
                "version": 1,
                "origin": [0, 1],
                "core": 225,
                "border": 1,
                "nodata": NODATA,
                "levels": [
                    {
                        "id": "1",
                        "step": 1 / 225,
                        "span": 1,
                        "cols": 4,
                        "rows": 1,
                        "files": [known, *bad, False, 3, {}, finer],
                    },
                    {
                        "id": "2",
                        "step": 1 / 900,
                        "span": 0.25,
                        "cols": 16,
                        "rows": 4,
                        "files": [finer],
                    },
                ],
            }
        )
    )
    api = TestClient(create_app(tmp_path))
    for name in [known, finer, INDEX]:
        assert api.get("/layers/relief/data", params={"file": name}).status_code == 200
    for name in [hidden, *bad]:
        assert api.get("/layers/relief/data", params={"file": name}).status_code == 404
    expected = [known, finer, INDEX, "manifest.json"]
    for uploads in (plan_uploads(tmp_path), plan_layer_uploads(tmp_path, "relief")):
        assert [
            u.key
            for u in uploads
            if u.key.startswith("relief/tiles/") or u.key == "relief/manifest.json"
        ] == [f"relief/{name}" for name in expected]
    index.write_text('{"version": 1, "levels": {}}')
    for name in [known, INDEX]:
        assert api.get("/layers/relief/data", params={"file": name}).status_code == 404
    index.unlink()
    index.symlink_to(outside)
    assert api.get("/layers/relief/data", params={"file": INDEX}).status_code == 404
    assert all(u.path != index for u in plan_uploads(tmp_path))

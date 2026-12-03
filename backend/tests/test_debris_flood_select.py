import hashlib
import json
from pathlib import Path

import pytest
from typer.testing import CliRunner

from clima_nqn.cli import app

PERIODS = (2, 5, 10, 25, 50, 100)


def put(root, name, contents):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(contents)


def put_json(root, name, payload):
    put(root, name, json.dumps(payload).encode())


def get_json(root, name):
    return json.loads((root / name).read_bytes())


def snapshot(root):
    return {
        path.relative_to(root).as_posix(): path.read_bytes()
        for path in root.rglob("*")
        if path.is_file()
    }


def result_paths(identifier, period):
    stem = f"flood/results/{identifier}_T{period}_hsg-c"
    return f"{stem}.json", f"{stem}.maxH.bin"


@pytest.fixture
def source(tmp_path):
    root = tmp_path / "source"
    put_json(
        root,
        "manifest.json",
        {
            "id": "debris-catchments",
            "title": "Aluviones",
            "kind": "polygons",
            "source": "Fixture",
            "license": "Fixture",
            "period": "2020-01-01/2020-12-31",
            "updated_at": "2020-12-31T00:00:00Z",
            "files": [
                "catchments.geojson",
                "peaks.json",
                "notes/source.txt",
                "flood/index.json",
                "flood/results.json",
            ],
        },
    )
    put(root, "catchments.geojson", b'{"type":"FeatureCollection","features":[]}\n')
    put(root, "peaks.json", b'{"return_periods":[2,5,10,25,50,100]}\n')
    put(root, "notes/source.txt", b"source")
    put(root, "unlisted.txt", b"ignore")
    put(root, "flood/storms.json", b'{ "storms": {} }\n')
    put(root, "flood/results/unlisted.bin", b"ignore")
    for identifier in ("5", "31", "53"):
        put(root, f"flood/dem/{identifier}.tif", identifier.encode())
    put_json(
        root,
        "flood/index.json",
        {
            "version": 1,
            "ids": ["53", "31", "5"],
            "dem": {"path": "flood/dem/{id}.tif"},
            "storms": "flood/storms.json",
            "notes": ["sin verificar"],
            "files": [
                "flood/dem/5.tif",
                "flood/storms.json",
                "flood/dem/31.tif",
                "flood/dem/53.tif",
            ],
        },
    )
    runs = []
    for period in reversed(PERIODS):
        for identifier in ("5", "31", "53"):
            result, binary = result_paths(identifier, period)
            data = f"{identifier}/{period}".encode()
            put(root, binary, data)
            put_json(
                root,
                result,
                {
                    "maxH": {"path": binary},
                    "verificationStatus": "sin verificar para sitios reales",
                    "metadata": {"maxHSha256": hashlib.sha256(data).hexdigest()},
                },
            )
            runs.append(
                {"id": identifier, "cn": "hsg-c", "t": period, "json": result, "maxh": binary}
            )
    put_json(
        root,
        "flood/results.json",
        {
            "version": 1,
            "runs": runs,
            "description": "fixture",
            "files": [path for run in reversed(runs) for path in (run["maxh"], run["json"])],
        },
    )
    return root


def select(source, out, ids):
    return CliRunner().invoke(
        app, ["debris", "flood-select", "--source", str(source), "--out", str(out), "--ids", ids]
    )


def test_select_copies_exact_subset_in_catalog_order(source, tmp_path):
    before = snapshot(source)
    out = tmp_path / "layers" / "selected"
    result = select(source, out, "5,53")
    assert result.exit_code == 0, result.output

    index = get_json(source, "flood/index.json")
    index["ids"] = ["53", "5"]
    index["files"] = ["flood/dem/5.tif", "flood/storms.json", "flood/dem/53.tif"]
    assert get_json(out, "flood/index.json") == index
    results = get_json(source, "flood/results.json")
    expected_runs = []
    for period in (100, 50, 25, 10, 5, 2):
        for identifier in ("5", "53"):
            path, binary = result_paths(identifier, period)
            expected_runs.append(
                {"id": identifier, "cn": "hsg-c", "t": period, "json": path, "maxh": binary}
            )
    results["runs"] = expected_runs
    results["files"] = [
        path
        for period in PERIODS
        for identifier in ("53", "5")
        for path in reversed(result_paths(identifier, period))
    ]
    assert get_json(out, "flood/results.json") == results
    copied = {
        "manifest.json",
        "catchments.geojson",
        "peaks.json",
        "notes/source.txt",
        *index["files"],
        *results["files"],
    }
    assert {
        path: data
        for path, data in snapshot(out).items()
        if path not in {"flood/index.json", "flood/results.json"}
    } == {path: before[path] for path in copied}
    assert snapshot(source) == before


@pytest.mark.parametrize("ids", ["", "5,5", "5,x", "5,77", "5,", "５"])
def test_rejects_invalid_ids_without_writing(source, tmp_path, ids):
    before = snapshot(source)
    out = tmp_path / "selected"
    result = select(source, out, ids)
    assert result.exit_code == 1, result.output
    assert not out.exists()
    assert snapshot(source) == before


@pytest.mark.parametrize(
    "defect",
    [
        "missing-period",
        "wrong-scenario",
        "missing-file",
        "missing-manifest-file",
        "unlisted-result",
        "escape",
        "symlink-escape",
        "hash",
        "status",
        "manifest-id",
    ],
)
def test_rejects_invalid_source_without_writing(source, tmp_path, defect):
    result_name, binary = result_paths("5", 2)
    if defect in {"missing-period", "wrong-scenario", "unlisted-result", "escape"}:
        payload = get_json(source, "flood/results.json")
        if defect == "missing-period":
            payload["runs"] = [run for run in payload["runs"] if run["json"] != result_name]
        elif defect == "wrong-scenario":
            payload["runs"][15]["cn"] = "hsg-b"
            assert payload["runs"][15]["json"] == result_name
        elif defect == "unlisted-result":
            payload["files"].remove(binary)
        else:
            put(tmp_path, "escape.bin", b"outside")
            payload["files"].append("flood/../../escape.bin")
        put_json(source, "flood/results.json", payload)
    elif defect == "missing-file":
        (source / binary).unlink()
    elif defect == "missing-manifest-file":
        (source / "notes/source.txt").unlink()
    elif defect == "symlink-escape":
        (source / binary).unlink()
        put(tmp_path, "escape.bin", b"5/2")
        (source / binary).symlink_to(tmp_path / "escape.bin")
    elif defect == "hash":
        put(source, binary, b"changed")
    elif defect == "status":
        payload = get_json(source, result_name)
        payload["verificationStatus"] = "verificado"
        put_json(source, result_name, payload)
    elif defect == "manifest-id":
        payload = get_json(source, "manifest.json")
        payload["id"] = "different-layer"
        put_json(source, "manifest.json", payload)

    before = snapshot(source)
    out = tmp_path / "selected"
    result = select(source, out, "5")
    assert result.exit_code == 1, result.output
    assert not out.exists()
    assert snapshot(source) == before


@pytest.mark.parametrize("existing", ["directory", "file", "dangling-link", "inside-source"])
def test_refuses_existing_output_or_a_write_inside_source(source, tmp_path, existing):
    out = tmp_path / "selected"
    if existing == "directory":
        out.mkdir()
    elif existing == "file":
        out.write_text("keep")
    elif existing == "dangling-link":
        out.symlink_to(tmp_path / "missing")
    else:
        out = source / "selected"
    before = sorted(tmp_path.iterdir()), snapshot(tmp_path)

    result = select(source, out, "5")

    assert result.exit_code == 1, result.output
    assert (sorted(tmp_path.iterdir()), snapshot(tmp_path)) == before
    if existing == "directory":
        assert list(out.iterdir()) == []
    elif existing == "dangling-link":
        assert out.readlink() == Path(tmp_path / "missing")
    elif existing == "inside-source":
        assert not out.exists()

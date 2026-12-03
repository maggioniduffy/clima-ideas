"""Select and validate finished flowsim files for a debris layer publish."""

import hashlib
import re
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

from clima_nqn.layers.manifest import MANIFEST_NAME, load_manifest
from clima_nqn.publish import FLOOD_INDEXES, flood_files, is_flood_path
from clima_nqn.stages.debris.flowsim_inputs import _read_json, _write_json

LAYER_ID = "debris-catchments"
PERIODS = {2, 5, 10, 25, 50, 100}
VERIFICATION_STATUS = "sin verificar para sitios reales"


def _file(source: Path, name: str, *, flood: bool = False) -> Path:
    if (
        not isinstance(name, str)
        or "\\" in name
        or any(part in {"", ".", ".."} for part in name.split("/"))
        or (flood and not name.startswith("flood/"))
    ):
        raise ValueError(f"Ruta inválida en la capa: {name!r}.")
    path = source / name
    boundary = source / "flood" if flood else source
    try:
        inside = path.resolve().is_relative_to(boundary)
    except RuntimeError:
        inside = False
    if not inside:
        raise ValueError(f"La ruta sale de la capa: {name!r}.")
    if not path.is_file():
        raise ValueError(f"Falta el archivo {name!r}.")
    return path


def _catalog_files(source: Path, catalog: dict) -> list[str]:
    files = catalog["files"]
    if not isinstance(files, list):
        raise TypeError("La lista de archivos del índice es inválida.")
    for name in files:
        _file(source, name, flood=True)
        if name in FLOOD_INDEXES:
            raise ValueError(f"La lista de archivos referencia un índice: {name!r}.")
    return files


def _keep_files(files: list[str], keep: set[str]) -> list[str]:
    if missing := keep.difference(files):
        raise ValueError(f"Faltan archivos en el índice: {', '.join(sorted(missing))}.")
    return [name for name in files if name in keep]


def _verify_result(root: Path, run: dict) -> None:
    result = _read_json(root / run["json"])
    if result["verificationStatus"] != VERIFICATION_STATUS:
        raise ValueError(f"Estado de verificación inválido en {run['json']}.")
    if "maxH" in result and result["maxH"]["path"] != run["maxh"]:
        raise ValueError(f"La ruta de maxH difiere del índice en {run['json']}.")
    with (root / run["maxh"]).open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if digest != result["metadata"]["maxHSha256"]:
        raise ValueError(f"SHA-256 distinto para {run['maxh']}.")


def select_flood(source: Path, out: Path, ids: str) -> None:
    """Copy the selected simulations into a new layer directory."""
    if not re.fullmatch(r"[0-9]+(?:,[0-9]+)*", ids):
        raise ValueError("Ingresa IDs de cuenca numéricos separados por comas.")
    identifiers = ids.split(",")
    selected = set(identifiers)
    if len(selected) != len(identifiers):
        raise ValueError("Hay IDs de cuenca repetidos.")

    source = source.resolve()
    out = out.absolute()
    if out.exists() or out.is_symlink():
        raise FileExistsError(f"El destino ya existe: {out}.")
    out = out.parent.resolve() / out.name
    if out.is_relative_to(source):
        raise ValueError("El destino debe estar fuera de la capa de origen.")

    manifest = load_manifest(_file(source, MANIFEST_NAME))
    if manifest.id != LAYER_ID:
        raise ValueError(f"El manifiesto debe corresponder a la capa {LAYER_ID}.")
    index_name, results_name = FLOOD_INDEXES
    index = _read_json(_file(source, index_name, flood=True))
    results = _read_json(_file(source, results_name, flood=True))
    input_files = _catalog_files(source, index)
    result_files = _catalog_files(source, results)

    if unknown := selected.difference(index["ids"]):
        raise ValueError(f"IDs de cuenca desconocidos: {', '.join(sorted(unknown))}.")
    index["ids"] = [identifier for identifier in index["ids"] if identifier in selected]
    dem_template = index["dem"]["path"]
    index["files"] = _keep_files(
        input_files, {index["storms"], *(dem_template.replace("{id}", i) for i in selected)}
    )

    all_runs = results["runs"]
    runs = [run for run in all_runs if run["id"] in selected]
    available = {(run["id"], run["t"]) for run in runs if run["cn"] == "hsg-c"}
    missing_periods = [
        f"{identifier}/T{period}"
        for identifier in index["ids"]
        for period in sorted(PERIODS)
        if (identifier, period) not in available
    ]
    if missing_periods:
        raise ValueError(f"Faltan corridas hsg-c para {', '.join(missing_periods)}.")
    results["runs"] = runs
    listed = set(result_files)
    for run in all_runs:
        if run["json"] not in listed or run["maxh"] not in listed:
            raise ValueError(f"Faltan archivos en el índice para la corrida {run['json']!r}.")
    results["files"] = _keep_files(
        result_files, {run[key] for run in runs for key in ("json", "maxh")}
    )

    manifest_files = [name for name in manifest.files if not is_flood_path(name)]
    copies = dict.fromkeys([MANIFEST_NAME, *manifest_files, *index["files"], *results["files"]])
    if set(manifest.files).difference([*copies, *FLOOD_INDEXES]):
        raise ValueError("El manifiesto referencia archivos fuera de la selección.")
    paths = {name: _file(source, name, flood=is_flood_path(name)) for name in copies}
    staging_parent = next(parent for parent in out.parents if parent.is_dir())
    with TemporaryDirectory(dir=staging_parent, prefix=".flood-select-") as temporary:
        stage = Path(temporary)
        for name, path in paths.items():
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, target)
        _write_json(stage / index_name, index)
        _write_json(stage / results_name, results)
        expected = {*FLOOD_INDEXES, *index["files"], *results["files"]}
        if set(flood_files(stage)) != expected:
            raise ValueError("La capa seleccionada contiene referencias de archivos inválidas.")
        for run in all_runs:
            _verify_result(stage if run["id"] in selected else source, run)
        out.parent.mkdir(parents=True, exist_ok=True)
        if out.exists() or out.is_symlink():
            raise FileExistsError(f"El destino ya existe: {out}.")
        stage.rename(out)

"""Publish processed layers to Cloudflare R2 (S3 API) as a static mirror of the FastAPI routes."""

import json
import logging
import mimetypes
import re
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Any

from clima_nqn.layers.manifest import MANIFEST_NAME, LayerManifest, discover_layers, load_layer

logger = logging.getLogger(__name__)

FRAMES_INDEX = "frames/index.json"  # same rule as api/app.py get_layer_frames
FLOOD_INDEX = "flood/index.json"
FLOOD_INDEXES = (FLOOD_INDEX, "flood/results.json")
RELIEF_INDEX = "tiles/index.json"
_FRAME_ID = re.compile(r"^[A-Za-z0-9_-]+$")
_RELIEF_PIECE = re.compile(r"tiles/([12])/[0-9]+_[0-9]+\.bin")
INDEX_NAME = "layers.json"
INDEX_CACHE = "public, max-age=300"
DATA_CACHE = "public, max-age=86400"
ENV_VARS = ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET")

_CONTENT_TYPES = {".json": "application/json", ".geojson": "application/geo+json"}
# Python's built-in table only: the global ``mimetypes`` also reads the host's /etc/mime.types, so the
# same file got a different Content-Type on machines whose system table knows it (e.g. .parquet).
_MIME = mimetypes.MimeTypes(filenames=())


@dataclass(frozen=True)
class Upload:
    key: str
    content_type: str
    cache_control: str
    path: Path | None = None
    data: bytes | None = None

    @property
    def body(self) -> bytes:
        return self.data if self.data is not None else self.path.read_bytes()  # type: ignore[union-attr]

    @property
    def size(self) -> int:
        return len(self.data) if self.data is not None else self.path.stat().st_size  # type: ignore[union-attr]


def content_type(name: str) -> str:
    suffix = Path(name).suffix.lower()
    if suffix in _CONTENT_TYPES:
        return _CONTENT_TYPES[suffix]
    guessed, _ = _MIME.guess_type(name)
    return guessed or "application/octet-stream"


def index_json(index: list[LayerManifest]) -> bytes:
    """Same JSON as `GET /layers` (pydantic JSON mode, list of manifests)."""
    return json.dumps([m.model_dump(mode="json") for m in index]).encode("utf-8")


def is_flood_path(name: str) -> bool:
    return PurePosixPath(name).parts[:1] == ("flood",)


def is_relief_tile_path(name: str) -> bool:
    return PurePosixPath(name).parts[:1] == ("tiles",)


def _contained_file(folder: Path, namespace: str, name: object) -> bool:
    if (
        not isinstance(name, str)
        or not name.startswith(f"{namespace}/")
        or "\\" in name
        or any(part in {"", ".", ".."} for part in name.split("/"))
    ):
        return False
    path = folder / name
    try:
        return path.resolve().is_relative_to(folder.resolve() / namespace) and path.is_file()
    except (OSError, RuntimeError, ValueError):
        return False


def flood_files(folder: Path) -> list[str]:
    """Serve and upload the two flood indexes and their allowed files, indexes last."""
    data = []
    indexes = []

    for index in FLOOD_INDEXES:
        if not _contained_file(folder, "flood", index):
            continue
        try:
            payload = json.loads((folder / index).read_text(encoding="utf-8"))
            files = payload.get("files") if isinstance(payload, dict) else None
        except (OSError, ValueError):
            files = None
        if not isinstance(files, list):
            logger.warning("ignoring invalid flood index %s", folder / index)
            continue
        indexes.append(index)
        for name in files:
            if name not in FLOOD_INDEXES and _contained_file(folder, "flood", name):
                data.append(name)
    return list(dict.fromkeys([*data, *indexes]))


def relief_tile_files(folder: Path, requested: str | None = None) -> list[str]:
    """Resolve the relief index allowlist, with the index after its pieces."""
    if not _contained_file(folder, "tiles", RELIEF_INDEX):
        return []
    try:
        payload = json.loads((folder / RELIEF_INDEX).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    if not isinstance(payload, dict) or type(payload.get("version")) is not int or payload["version"] != 1:
        return []
    levels = payload.get("levels")
    if not isinstance(levels, list):
        return []
    data = []
    for level in levels:
        if (
            not isinstance(level, dict)
            or level.get("id") not in ("1", "2")
            or not isinstance(level.get("files"), list)
        ):
            return []
        for name in level["files"]:
            if not isinstance(name, str) or (requested is not None and name != requested):
                continue
            piece = _RELIEF_PIECE.fullmatch(name)
            if piece and piece[1] == level["id"] and _contained_file(folder, "tiles", name):
                data.append(name)
    return list(dict.fromkeys([*data, RELIEF_INDEX]))


def _layer_files(root: Path, m: LayerManifest) -> list[str]:
    """Relative uploads, including files referenced by optional layer indexes."""
    folder = root / m.id
    rels = [name for name in m.files if not is_flood_path(name)]
    if m.id == "relief":
        rels = [name for name in rels if not is_relief_tile_path(name)]
        if RELIEF_INDEX in m.files:
            rels.extend(relief_tile_files(folder))
    if FRAMES_INDEX in m.files:
        rels += [
            f"frames/{p.name}"
            for p in sorted((folder / "frames").glob("*.bin"))
            if _FRAME_ID.fullmatch(p.stem)
        ]
    rels.extend(flood_files(folder))
    return list(dict.fromkeys(rels))


def build_index(root: Path) -> list[LayerManifest]:
    """Valid layers whose listed files all exist; incomplete layers are logged and left out."""
    root = Path(root)
    if not root.is_dir():
        raise FileNotFoundError(f"data root not found: {root}")
    index = []
    for m in discover_layers(root):
        missing = [f for f in m.files if not (root / m.id / f).is_file()]
        if missing:
            logger.warning("layer %s skipped: listed files missing: %s", m.id, ", ".join(missing))
            continue
        index.append(m)
    return index


def plan_uploads(root: Path, prefix: str = "") -> list[Upload]:
    """Upload order: each layer's data, then its manifest; `layers.json` last.

    A failed run then never exposes a manifest or index entry whose objects are not uploaded yet.
    """
    root = Path(root)
    pre = prefix.strip("/") + "/" if prefix.strip("/") else ""
    index = build_index(root)
    uploads: list[Upload] = []
    for m in index:
        folder = root / m.id
        for rel in _layer_files(root, m):
            uploads.append(
                Upload(f"{pre}{m.id}/{rel}", content_type(rel), DATA_CACHE, path=folder / rel)
            )
        uploads.append(
            Upload(
                f"{pre}{m.id}/{MANIFEST_NAME}",
                "application/json",
                INDEX_CACHE,
                path=folder / MANIFEST_NAME,
            )
        )
    uploads.append(
        Upload(pre + INDEX_NAME, "application/json", INDEX_CACHE, data=index_json(index))
    )
    return uploads


def resolve_credentials(env: Mapping[str, str]) -> dict[str, str]:
    """Return the four R2 settings; raise ValueError naming (never showing) missing variables."""
    missing = [v for v in ENV_VARS if not env.get(v)]
    if missing:
        raise ValueError("missing environment variables: " + ", ".join(missing))
    return {v: env[v] for v in ENV_VARS}


def make_client(account_id: str, access_key_id: str, secret_access_key: str) -> Any:
    import boto3

    return boto3.client(
        "s3",
        endpoint_url=f"https://{account_id}.r2.cloudflarestorage.com",
        region_name="auto",
        aws_access_key_id=access_key_id,
        aws_secret_access_key=secret_access_key,
    )


def publish_layers(root: Path, client: Any, bucket: str, prefix: str = "") -> tuple[int, int]:
    """Upload every planned object; returns (objects, total bytes)."""
    total = 0
    uploads = plan_uploads(root, prefix)
    for u in uploads:
        body = u.body
        client.put_object(
            Bucket=bucket,
            Key=u.key,
            Body=body,
            ContentType=u.content_type,
            CacheControl=u.cache_control,
        )
        total += len(body)
    return len(uploads), total


class PublishError(Exception):
    """A publish step was refused (nothing, or nothing further, was uploaded)."""


def plan_layer_uploads(root: Path, layer_id: str, prefix: str = "") -> list[Upload]:
    """One layer's data files, then its manifest (no index). Raises PublishError if it is not publishable."""
    root = Path(root)
    pre = prefix.strip("/") + "/" if prefix.strip("/") else ""
    m = load_layer(root, layer_id)
    if m is None:
        raise PublishError(f"layer {layer_id!r} not found or invalid under {root}")
    missing = [f for f in m.files if not (root / m.id / f).is_file()]
    if missing:
        raise PublishError(f"layer {layer_id} lists missing files: {', '.join(missing)}")
    folder = root / m.id
    uploads = [
        Upload(f"{pre}{m.id}/{rel}", content_type(rel), DATA_CACHE, path=folder / rel)
        for rel in _layer_files(root, m)
    ]
    uploads.append(
        Upload(
            f"{pre}{m.id}/{MANIFEST_NAME}",
            "application/json",
            INDEX_CACHE,
            path=folder / MANIFEST_NAME,
        )
    )
    return uploads


def _live_index_read_error(exc: Exception) -> str:
    text = f"cannot read the live {INDEX_NAME}: {type(exc).__name__}"
    response = getattr(exc, "response", None)
    if not isinstance(response, dict):
        return text

    error = response.get("Error")
    code = error.get("Code") if isinstance(error, dict) else None
    message = error.get("Message") if isinstance(error, dict) else None
    metadata = response.get("ResponseMetadata")
    status = metadata.get("HTTPStatusCode") if isinstance(metadata, dict) else None

    details = []
    if isinstance(code, str) and (code := " ".join(code.split())):
        details.append(code)
    if type(status) is int:
        details.append(f"HTTP {status}")
    if details:
        text += f" ({', '.join(details)})"
    if isinstance(message, str) and (message := " ".join(message.split())[:200]):
        text += f": {message}"
    return text


def read_live_index(client: Any, bucket: str, prefix: str = "") -> list[dict]:
    """The live ``layers.json``; any failure to read or parse it raises PublishError."""
    pre = prefix.strip("/") + "/" if prefix.strip("/") else ""
    try:
        obj = client.get_object(Bucket=bucket, Key=pre + INDEX_NAME)
        index = json.loads(obj["Body"].read())
    except Exception as exc:
        raise PublishError(_live_index_read_error(exc)) from exc
    if not isinstance(index, list) or not all(isinstance(e, dict) and "id" in e for e in index):
        raise PublishError(f"the live {INDEX_NAME} is not a list of layer manifests")
    return index


def publish_one_layer(
    root: Path, layer_id: str, client: Any, bucket: str, prefix: str = ""
) -> tuple[int, int]:
    """Upload only ``layer_id`` and merge its entry into the live ``layers.json`` (never rebuilds the index).

    The live index is read first and the run is refused if it cannot be read, so a daily job that only
    owns one layer can never wipe the catalog. Other entries are kept as they are; the list stays sorted by id.
    """
    uploads = plan_layer_uploads(root, layer_id, prefix)
    live = read_live_index(client, bucket, prefix)
    entry = load_layer(Path(root), layer_id).model_dump(mode="json")  # type: ignore[union-attr]
    merged = sorted([e for e in live if e["id"] != layer_id] + [entry], key=lambda e: e["id"])
    pre = prefix.strip("/") + "/" if prefix.strip("/") else ""
    uploads.append(
        Upload(
            pre + INDEX_NAME,
            "application/json",
            INDEX_CACHE,
            data=json.dumps(merged).encode("utf-8"),
        )
    )
    total = 0
    for u in uploads:
        body = u.body
        client.put_object(
            Bucket=bucket,
            Key=u.key,
            Body=body,
            ContentType=u.content_type,
            CacheControl=u.cache_control,
        )
        total += len(body)
    return len(uploads), total

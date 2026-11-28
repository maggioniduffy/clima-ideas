#!/usr/bin/env python3
"""Build the viewer's clipped river reference from the original shapefile ZIPs."""
import argparse
from collections import defaultdict
from itertools import groupby
import json
from pathlib import Path
import struct
from zipfile import ZipFile

from shapely.geometry import LineString, MultiLineString, box
from shapely.ops import linemerge

BASIN_EXPLORER = Path.home() / "Desktop/Documents/code/basin-explorer"
OUTPUT = Path(__file__).resolve().parents[2] / "web/public/geo/rivers.geojson"
COVER_BOX = (-74, -43, -66, -34)
IGN_ZIP = "data/raw/ign/lineas_de_aguas_continentales_perenne.zip"
NATURAL_EARTH_FILE = "ne_10m_rivers_lake_centerlines.zip"
SIMPLIFY_DEGREES = 0.0015


def shapefile_lines(archive, encoding):
    """Read aligned dBASE rows and ESRI PolyLine records, skipping out-of-box records."""
    west, south, east, north = COVER_BOX
    with ZipFile(archive) as source:
        dbf = source.read(next(name for name in source.namelist() if name.endswith(".dbf")))
        count, header_size, row_size = struct.unpack_from("<IHH", dbf, 4)
        offset = 1  # dBASE deletion flag
        fields = {}
        for start in range(32, header_size - 1, 32):
            descriptor = dbf[start : start + 32]
            name = descriptor[:11].split(b"\0", 1)[0].decode("ascii")
            size = descriptor[16]
            fields[name] = slice(offset, offset + size)
            offset += size
        selected = {"nam", "gna", "name", "featurecla", "scalerank"} & fields.keys()

        with source.open(next(name for name in source.namelist() if name.endswith(".shp"))) as geometry:
            geometry.read(100)
            for index in range(count):
                _, words = struct.unpack(">2i", geometry.read(8))
                record = geometry.read(words * 2)
                row_start = header_size + index * row_size
                row = dbf[row_start : row_start + row_size]
                shape_type, = struct.unpack_from("<i", record)
                if not shape_type or row[0] == ord("*"):
                    continue
                if shape_type != 3:
                    raise ValueError(f"Expected a PolyLine shapefile, got shape type {shape_type}")
                x0, y0, x1, y1, parts, points = struct.unpack_from("<4d2i", record, 4)
                if x0 > east or y0 > north or x1 < west or y1 < south:
                    continue
                properties = {
                    name: row[fields[name]].decode(encoding).strip(" \0")
                    for name in selected
                }
                starts = (*struct.unpack_from(f"<{parts}i", record, 44), points)
                coordinates = list(struct.iter_unpack("<2d", record[44 + parts * 4 :]))
                for start, end in zip(starts, starts[1:]):
                    if end - start >= 2:
                        yield properties, LineString(coordinates[start:end])


def lines(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == "LineString":
        yield geometry
    elif hasattr(geometry, "geoms"):
        for part in geometry.geoms:
            yield from lines(part)


def build(root, natural_earth):
    # Classes for the basin-explorer roster use the Strahler order at the mouth.
    with (root / "data/out/nqn/rivers.ndjson").open(encoding="utf-8") as roster:
        widths = {
            river["shortName"]: 3 if river["mouth"]["strahler"] >= 6 else 2 if river["mouth"]["strahler"] == 5 else 1
            for river in map(json.loads, roster)
            if river["mouth"]["strahler"] >= 4
        }
    widths.update(Colorado=3, Barrancas=2, Grande=2)

    extent = box(*COVER_BOX)
    groups = defaultdict(list)
    for attributes, geometry in shapefile_lines(root / IGN_ZIP, "latin-1"):
        name = attributes["nam"]
        if name in widths and attributes["gna"] in ("Río", "Arroyo"):
            # These short names also occur on unrelated arroyos.
            if name not in ("Colorado", "Grande", "Negro") or attributes["gna"] == "Río":
                groups["IGN", name, widths[name]].extend(lines(geometry.intersection(extent)))

    for attributes, geometry in shapefile_lines(natural_earth, "utf-8"):
        name = attributes["name"]
        if attributes["featurecla"] == "River" and name and name not in widths:
            width = 2 if int(attributes["scalerank"]) <= 6 else 1
            groups["Natural Earth", name, width].extend(lines(geometry.intersection(extent)))

    for (source, name, width), parts in sorted(groups.items()):
        if not parts:
            continue
        paths = []
        for line in lines(linemerge(MultiLineString(parts))):
            reduced = line.simplify(SIMPLIFY_DEGREES, preserve_topology=False)
            rounded = [(round(x, 4), round(y, 4)) for x, y in reduced.coords]
            path = [point for point, _ in groupby(rounded)]
            if len(path) >= 2:
                paths.append(path)
        if paths:
            yield {
                "type": "Feature",
                "properties": {"name": name, "width": width, "source": source},
                "geometry": {"type": "MultiLineString", "coordinates": paths},
            }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("basin_explorer", type=Path, nargs="?", default=BASIN_EXPLORER)
    parser.add_argument("--natural-earth", type=Path, required=True, metavar="ZIP",
                        help=f"local Natural Earth 1:10m archive ({NATURAL_EARTH_FILE})")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    collection = {"type": "FeatureCollection", "features": list(build(args.basin_explorer, args.natural_earth))}
    content = json.dumps(collection, ensure_ascii=False, separators=(",", ":")) + "\n"
    args.output.write_text(content, encoding="utf-8")
    print(f"{len(collection['features'])} features, {len(content.encode('utf-8'))} bytes")


if __name__ == "__main__":
    main()

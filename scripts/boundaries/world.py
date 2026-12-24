# /// script
# requires-python = ">=3.12"
# dependencies = ["duckdb==2.0.1", "shapely==2.1.2"]
# ///
"""The borders of the world's countries, and the countries the maps light,
from Overture Maps' divisions (OpenStreetMap's boundaries, a release a
month), for the boundary tiles beside China's own (build.mjs):

  uv run --script scripts/boundaries/world.py fetch   # after fetch.sh
  uv run --script scripts/boundaries/world.py build   # after build.mjs

fetch keeps in $BOUNDARIES_WORK/overture/:
- lines.parquet: every border on land between two countries (or a country
  and a disputed area), with the two sides' ISO codes;
- areas.parquet: the countries the maps light (countries.mjs), each with
  its territorial sea where it has one, as the basemap's water hides it;
- states.parquet: the states of those the maps light state by state (the
  US), each with its waters where it has them, the same way;
- release.txt: the Overture release.

build writes, in $BOUNDARIES_WORK/out/:
- world-lines.geojsonseq: those borders but China's, which build.mjs draws
  (China's own line on the disputed stretches): every one with China, 香港
  or 澳门 on a side goes, and every stretch inside China or along its
  border, as a neighbour's border with a third country in a place China
  claims (藏南's edges with Bhutan and Myanmar). A border cut short there
  is carried on to China's line, so that the two meet;
- countries.geojsonseq: the lit countries, less any part of China, and
  countries.json, their codes and Chinese names;
- states.geojsonseq: the states, and states.json, their codes, Chinese
  names and shapes simplified to about 200 m, from which the site's build
  tells which state a place or a route is in (src/utils/boundaries.ts);
and adds the borders' count and length, and the states' areas, to
report.json (world).
"""

import json
import math
import os
import re
import sys
import urllib.request
from pathlib import Path

import duckdb
import shapely
from shapely.geometry import LineString, MultiLineString, mapping, shape
from shapely.ops import nearest_points

ROOT = Path(__file__).resolve().parents[2]
WORK = Path(os.environ.get("BOUNDARIES_WORK", ROOT / ".boundaries"))
OVERTURE = WORK / "overture"
OUT = WORK / "out"
STAC = "https://stac.overturemaps.org/catalog.json"
BUCKET = "s3://overturemaps-us-west-2/release"
# China's side of a border, drawn by build.mjs
CHINA = {"CN", "HK", "MO"}
# how near China's border a neighbour's line counts as running along it,
# and how near its cut end is carried on to it, in degrees (about 30 and
# 60 m): the two come from the same OpenStreetMap ways, a month apart
ALONG = 0.0003
MEET = 0.0006
# the countries the maps light state by state, as China by province: the
# US
BY_STATE = ["US"]
# how far the states' shapes in states.json are simplified, in degrees
# (about 200 m): enough to tell which state a point is in
SIMPLIFY = 0.002


def log(*args):
    print("[world]", *args, flush=True)


def connect():
    con = duckdb.connect()
    # the runner has 7 GB, and nothing else runs meanwhile
    con.execute("SET memory_limit = '2GB'; SET threads = 2;")
    con.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial;")
    con.execute("SET geometry_always_xy = true; SET s3_region = 'us-west-2';")
    return con


def fetch():
    release = json.load(urllib.request.urlopen(STAC))["latest"]
    lit = (OVERTURE / "countries.txt").read_text().split()
    if not lit:
        sys.exit("no countries to light: run countries.mjs first")
    base = f"{BUCKET}/{release}/theme=divisions"
    con = connect()
    log("release", release, "; countries lit:", " ".join(lit))
    con.execute(f"""
      CREATE TABLE divisions AS SELECT id, country FROM read_parquet('{base}/type=division/*')
      WHERE subtype IN ('country', 'dependency')""")
    con.execute(f"""
      COPY (
        SELECT d1.country AS a, d2.country AS z, coalesce(b.is_disputed, false) AS disputed,
               ST_AsWKB(b.geometry) AS wkb
        FROM read_parquet('{base}/type=division_boundary/*') b
        LEFT JOIN divisions d1 ON d1.id = b.division_ids[1]
        LEFT JOIN divisions d2 ON d2.id = b.division_ids[2]
        WHERE b.subtype = 'country' AND b.class = 'land'
      ) TO '{OVERTURE}/lines.parquet'""")
    # a country's area is a big feature in a file of small ones: find it by
    # the small columns first, then read its geometry by its box, which
    # spares the rest of the 3.5 GB
    wanted = con.execute(
        f"""
      SELECT id, country, class, bbox FROM read_parquet('{base}/type=division_area/*')
      WHERE subtype IN ('country', 'dependency') AND country IN ({', '.join('?' * len(lit))})""",
        lit,
    ).fetchall()
    # the territorial sea's where there's one, else the land's
    best = {}
    for id_, country, cls, box in wanted:
        if country not in best or cls == "maritime":
            best[country] = (id_, box)
    missing = sorted(set(lit) - set(best))
    if missing:
        sys.exit(f'no area in Overture for {" ".join(missing)}')
    parts = []
    for country, (id_, b) in sorted(best.items()):
        parts.append(f"""
          SELECT '{country}' AS iso, ST_AsWKB(geometry) AS wkb FROM read_parquet('{base}/type=division_area/*')
          WHERE id = '{id_}' AND bbox.xmin = {b['xmin']!r} AND bbox.ymin = {b['ymin']!r}
            AND bbox.xmax = {b['xmax']!r} AND bbox.ymax = {b['ymax']!r}""")
    con.execute(f"COPY ({' UNION ALL '.join(parts)}) TO '{OVERTURE}/areas.parquet'")
    states = fetch_states(con, base, [c for c in BY_STATE if c in lit])
    (OVERTURE / "release.txt").write_text(f"{release}\n")
    n = con.execute(f"SELECT count(*) FROM '{OVERTURE}/lines.parquet'").fetchone()[0]
    log(f"{n} borders on land, {len(best)} countries, {states} states")


def fetch_states(con, base, countries):
    """The states of the countries given, into states.parquet: found and read
    as the countries' areas are, their waters where they have them. Gives
    how many."""
    rows = []
    if countries:
        rows = con.execute(
            f"""
          SELECT region, class, id, bbox, names FROM read_parquet('{base}/type=division_area/*')
          WHERE subtype = 'region' AND country IN ({', '.join('?' * len(countries))})""",
            countries,
        ).fetchall()
    best = {}
    for region, cls, id_, box, names in rows:
        if not region or not re.fullmatch(r"[A-Z]{2}-[A-Z0-9]{1,3}", region):
            continue
        if region not in best or cls == "maritime":
            best[region] = (id_, box, names)
    if not best:
        # none lit state by state: an empty file, for build
        con.execute(
            f"COPY (SELECT ''::VARCHAR AS iso, ''::VARCHAR AS name, ''::BLOB AS wkb LIMIT 0)"
            f" TO '{OVERTURE}/states.parquet'"
        )
        return 0
    # a state's Chinese name, as OpenStreetMap has it, or else its own
    named = []
    for region, (_, _, names) in sorted(best.items()):
        common = (names or {}).get("common") or {}
        name = (
            common.get("zh-Hans")
            or common.get("zh-CN")
            or common.get("zh")
            or (names or {}).get("primary")
            or region
        )
        named += [region, name]
    parts = [
        f"""
          SELECT '{region}' AS iso, ST_AsWKB(geometry) AS wkb FROM read_parquet('{base}/type=division_area/*')
          WHERE id = '{id_}' AND bbox.xmin = {b['xmin']!r} AND bbox.ymin = {b['ymin']!r}
            AND bbox.xmax = {b['xmax']!r} AND bbox.ymax = {b['ymax']!r}"""
        for region, (id_, b, _) in sorted(best.items())
    ]
    values = ", ".join("(?, ?)" for _ in best)
    con.execute(
        f"""
      COPY (
        WITH zh(iso, name) AS (VALUES {values})
        SELECT iso, name, wkb FROM ({' UNION ALL '.join(parts)}) JOIN zh USING (iso)
        ORDER BY iso
      ) TO '{OVERTURE}/states.parquet'""",
        named,
    )
    return len(best)


def km(line):
    """A line's length on the ground, in km."""
    total = 0.0
    for (x1, y1), (x2, y2) in zip(line.coords, line.coords[1:]):
        p1, p2 = math.radians(y1), math.radians(y2)
        a = (
            math.sin((p2 - p1) / 2) ** 2
            + math.cos(p1) * math.cos(p2) * math.sin(math.radians(x2 - x1) / 2) ** 2
        )
        total += 2 * 6371.0088 * math.asin(math.sqrt(min(1.0, a)))
    return total


def lines_of(geom):
    if geom.is_empty:
        return []
    if isinstance(geom, LineString):
        return [geom]
    if isinstance(geom, MultiLineString):
        return list(geom.geoms)
    return [g for part in getattr(geom, "geoms", []) for g in lines_of(part)]


def china_shape():
    with open(OUT / "regions.geojsonseq") as f:
        for row in f:
            row = row.strip().lstrip("\x1e")
            if not row:
                continue
            feature = json.loads(row)
            if feature["properties"].get("level") == 2:
                return shape(feature["geometry"])
    sys.exit("no China in regions.geojsonseq: run build.mjs first")


def build():
    release = (OVERTURE / "release.txt").read_text().strip()
    china = china_shape()
    border = china.boundary
    shapely.prepare(border)
    # where a neighbour's line gives way: China and a band along its border
    band = china.buffer(ALONG)
    shapely.prepare(band)
    near = china.envelope.buffer(0.5)
    con = duckdb.connect()
    rows = con.execute(
        f"SELECT a, z, disputed, wkb FROM '{OVERTURE}/lines.parquet'"
    ).fetchall()
    out, report = [], {"lines": 0, "km": 0.0, "cut": 0, "met": 0, "claims": 0}
    for a, z, disputed, wkb in rows:
        if a in CHINA or z in CHINA:
            continue
        geom = shapely.from_wkb(bytes(wkb))
        # the disputed places on China's border with India are areas of their
        # own (XC, XL, XQ, XX): their lines trace China's claim, which
        # build.mjs draws as China's own line
        if (str(a).startswith("X") or str(z).startswith("X")) and geom.intersects(band):
            report["claims"] += 1
            continue
        if geom.intersects(near) and geom.intersects(band):
            report["cut"] += 1
            pieces = []
            for piece in lines_of(geom.difference(band)):
                coords = list(piece.coords)
                # carried on to China's line, where it was cut short there
                for end in (0, -1):
                    p = shapely.Point(coords[end])
                    if border.distance(p) <= MEET:
                        q = nearest_points(border, p)[0]
                        coords.insert(0 if end == 0 else len(coords), (q.x, q.y))
                        report["met"] += 1
                pieces.append(LineString(coords))
        else:
            pieces = lines_of(geom)
        for piece in pieces:
            report["lines"] += 1
            report["km"] += km(piece)
            props = {"level": 2, "sides": f'{a or "?"} {z or "?"}'}
            if disputed:
                props["disputed"] = True
            out.append(
                {"type": "Feature", "properties": props, "geometry": mapping(piece)}
            )
    with open(OUT / "world-lines.geojsonseq", "w") as f:
        for feature in out:
            f.write(json.dumps(feature, separators=(",", ":")) + "\n")

    names = {
        f["properties"]["iso_a2"]: f["properties"]["name"]
        for f in json.loads(
            (ROOT / "node_modules/@surbowl/world-geo-json-zh/world.zh.json").read_text()
        )["features"]
    }
    countries = {}
    with open(OUT / "countries.geojsonseq", "w") as f:
        for iso, wkb in con.execute(
            f"SELECT iso, wkb FROM '{OVERTURE}/areas.parquet' ORDER BY iso"
        ).fetchall():
            geom = shapely.from_wkb(bytes(wkb))
            if geom.intersects(china):
                geom = geom.difference(china)
            countries[iso] = names.get(iso, iso)
            props = {"level": 0, "iso": iso, "name": countries[iso]}
            f.write(
                json.dumps(
                    {"type": "Feature", "properties": props, "geometry": mapping(geom)},
                    separators=(",", ":"),
                )
                + "\n"
            )

    (OUT / "countries.json").write_text(
        json.dumps(countries, ensure_ascii=False, indent=2) + "\n"
    )

    # the states, in the tiles and, simplified, for the site's build
    states, shapes = {}, []
    rows = []
    if (OVERTURE / "states.parquet").exists():
        rows = con.execute(
            f"SELECT iso, name, wkb FROM '{OVERTURE}/states.parquet' ORDER BY iso"
        ).fetchall()
    with open(OUT / "states.geojsonseq", "w") as f:
        for iso, name, wkb in rows:
            geom = shapely.from_wkb(bytes(wkb))
            states[iso] = {"name": name, "km2": round(km2(geom))}
            props = {"level": 1, "iso": iso, "name": name}
            f.write(
                json.dumps(
                    {"type": "Feature", "properties": props, "geometry": mapping(geom)},
                    separators=(",", ":"),
                )
                + "\n"
            )
            simple = shapely.simplify(geom, SIMPLIFY, preserve_topology=True)
            shapes.append([iso, encoded(simple)])
    (OUT / "states.json").write_text(
        json.dumps(
            {
                "overture": release,
                "names": {iso: s["name"] for iso, s in states.items()},
                "shapes": shapes,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        )
        + "\n"
    )

    report_path = OUT / "report.json"
    full = json.loads(report_path.read_text())
    full["world"] = {
        "overture": release,
        "lines": report["lines"],
        "km": round(report["km"]),
        "countries": sorted(countries),
        "states": states,
    }
    report_path.write_text(json.dumps(full, ensure_ascii=False, indent=1) + "\n")
    log(
        f"{report['lines']} lines, {round(report['km'])} km; {report['cut']} cut at China, "
        f"{report['met']} ends carried on to its line, {report['claims']} of disputed places left out; "
        f"countries {' '.join(sorted(countries))}; {len(states)} states"
    )


def km2(geom):
    """A polygon's area on the ground, in km²."""

    def ring(coords):
        total = 0.0
        for (x1, y1), (x2, y2) in zip(coords, coords[1:]):
            total += math.radians(x2 - x1) * (
                2 + math.sin(math.radians(y1)) + math.sin(math.radians(y2))
            )
        return abs(total) * 6371.0088**2 / 2

    return sum(
        ring(p.exterior.coords) - sum(ring(h.coords) for h in p.interiors)
        for p in polygons_of(geom)
    )


def polygons_of(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    return [p for part in getattr(geom, "geoms", []) for p in polygons_of(part)]


def encoded(geom):
    """A shape as units.json writes one: its polygons, each its rings as
    encoded polylines ([lat, lon], 5 places)."""

    def ring(coords):
        out, last = [], (0, 0)
        for x, y in coords:
            point = (round(y * 1e5), round(x * 1e5))
            for v in (point[0] - last[0], point[1] - last[1]):
                v = ~(v << 1) if v < 0 else v << 1
                while v >= 0x20:
                    out.append(chr((0x20 | (v & 0x1F)) + 63))
                    v >>= 5
                out.append(chr(v + 63))
            last = point
        return "".join(out)

    return [
        [ring(p.exterior.coords)] + [ring(h.coords) for h in p.interiors]
        for p in polygons_of(geom)
        if len(p.exterior.coords) >= 4
    ]


if __name__ == "__main__":
    OVERTURE.mkdir(parents=True, exist_ok=True)
    {"fetch": fetch, "build": build}[sys.argv[1] if len(sys.argv) > 1 else "build"]()

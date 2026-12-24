# /// script
# requires-python = ">=3.12"
# dependencies = ["mapbox-vector-tile==2.2.0", "numpy==2.5.5", "pmtiles==3.8.1", "shapely==2.1.2"]
# ///
"""Scans a build of the boundary tiles, point by point, before it goes on
line (publish.sh runs it first), and stops it (exit 1) where a lit edge and
its border part. No "accept" lets a failed scan through.

- The build: China's border (build.mjs) is one line, from the 鸭绿江's mouth
  to the 北仑河's, and rings round whole holes of China (a neighbour's
  islands in the 图们江). No hole has a border round part of it, and the
  outline has no spike (a stretch running out and back the same way), which
  the border would show as a tick.
- The tiles, at every zoom (0–12): along China's border and the borders of
  the countries lit abroad (world.py), every point of the line lies within
  3 pixels of the lit edge (China's, its provinces' and its cities'; the
  country's), and every point of the lit edge on the border within 3 pixels
  of the line. tippecanoe simplifies a tile's shapes and lines apart, on its
  grid (half a pixel below zoom 12), which parts them by a pixel or two at a
  sharp bend; a build whose lines don't come from its shapes parts them by
  tens. Not looked at: shapes and lines under 2 pixels across; strips
  narrower than 2 pixels, which a tile's shape drops and its line keeps, as
  a tick; the ends of lines, where a lit edge goes on along the coast.

  uv run --script scripts/boundaries/scan.py [file.pmtiles]
"""

import gzip
import json
import math
import os
import sys
from collections import defaultdict
from pathlib import Path

import mapbox_vector_tile
import numpy as np
import shapely
from pmtiles.reader import MmapSource, Reader
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[2]
WORK = Path(os.environ.get("BOUNDARIES_WORK", ROOT / ".boundaries"))
OUT = WORK / "out"
ZOOMS = range(13)
PX = 512  # a vector tile on the maps is 512 pixels across
APART = 3.0  # px: how far a line and its lit edge may be apart
ON = 1.0  # px: a lit edge this near the build's border runs along it
TINY = 2.0  # px: a shape or line smaller than this across isn't looked at
STRIP = 2.0  # px: a line running out and back nearer than this: a strip
SHOWN = 12  # the places shown, the worst first


def log(*args):
    print("[scan]", *args, flush=True)


def features(path):
    with open(path) as f:
        for row in f:
            row = row.strip().lstrip("\x1e")
            if row:
                yield json.loads(row)


def parts(geometry):
    if geometry["type"] in ("LineString", "Polygon"):
        return [geometry["coordinates"]]
    return geometry["coordinates"]


def mercator(coords):
    """Lon/lat to the world's square in web Mercator, 0–1, y down."""
    a = np.asarray(coords, dtype=float)
    s = np.sin(np.radians(np.clip(a[:, 1], -85.05112878, 85.05112878)))
    return np.column_stack(
        ((a[:, 0] + 180) / 360, 0.5 - np.log((1 + s) / (1 - s)) / (4 * math.pi))
    )


def lonlat(u, v):
    return u * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * v))))


# ---------- the build ----------
def sharp_turns(coords):
    """The points of a ring where it turns back sharper than 1°: spikes."""
    c = np.asarray(coords[:-1], dtype=float)
    k = np.cos(np.radians(c[:, 1]))[:, None]
    a = (np.roll(c, 1, axis=0) - c) * np.column_stack((k, np.ones_like(k)))
    b = (np.roll(c, -1, axis=0) - c) * np.column_stack((k, np.ones_like(k)))
    dot = (a * b).sum(axis=1)
    cross = np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0])
    return c[(dot > 0) & (np.arctan2(cross, dot) < math.radians(1))]


def scan_build():
    problems = []
    china = next(
        shape(f["geometry"])
        for f in features(OUT / "regions.geojsonseq")
        if f["properties"]["level"] == 2
    )
    runs = [
        c
        for f in features(OUT / "lines.geojsonseq")
        if f["properties"]["level"] == 2
        for c in parts(f["geometry"])
    ]
    points = lambda coords: frozenset(map(tuple, coords))  # noqa: E731
    open_runs = [r for r in runs if r[0] != r[-1]]
    closed = {points(r) for r in runs if r[0] == r[-1]}
    on_border = set().union(*map(points, runs))
    if len(open_runs) != 1:
        ends = "; ".join(
            f"{r[0][0]:.3f},{r[0][1]:.3f} to {r[-1][0]:.3f},{r[-1][1]:.3f}"
            for r in open_runs
        )
        problems.append(f"China's border is {len(open_runs)} lines, not one: {ends}")
    polys = list(getattr(china, "geoms", [china]))
    rings = [p.exterior.coords for p in polys] + [
        h.coords for p in polys for h in p.interiors
    ]
    for ring in closed - {points(r) for r in rings}:
        x, y = next(iter(ring))
        problems.append(
            f"a ring of border round no hole or part of China, at {x:.4f},{y:.4f}"
        )
    holes = [h.coords for p in polys for h in p.interiors]
    unringed = 0
    for hole in holes:
        shared = len(points(hole) & on_border)
        if shared and points(hole) not in closed:
            problems.append(
                f"a hole in China with a border round part of it, at {hole[0][0]:.4f},{hole[0][1]:.4f}"
            )
        unringed += not shared
    for ring in rings:
        for x, y in sharp_turns(ring):
            problems.append(f"a spike in China's outline, at {x:.4f},{y:.4f}")
    if open_runs:
        r = open_runs[0]
        log(
            f"China's border: from {r[0][0]:.3f},{r[0][1]:.3f} to {r[-1][0]:.3f},{r[-1][1]:.3f}, and "
            f"{len(closed)} rings round its holes; {unringed} holes off the border (at sea)"
        )
    return problems


# ---------- the tiles ----------
def segments(lines):
    """Lines (lists of points) as their segments, for an index."""
    pieces = [
        np.stack([c[:-1], c[1:]], axis=1)
        for c in (np.asarray(c, dtype=float) for c in lines)
        if len(c) > 1
    ]
    return shapely.linestrings(np.concatenate(pieces)) if pieces else None


def distance(pts, segs):
    """Each point's distance to the nearest of some segments."""
    out = np.full(len(pts), np.inf)
    if segs is None or not len(pts):
        return out
    (at, _), d = shapely.STRtree(segs).query_nearest(
        shapely.points(pts), return_distance=True, all_matches=False
    )
    out[at] = d
    return out


def along(lines, step):
    """Points along lines, a step apart at most, their vertices too; and
    each one's line and distance along it."""
    out, arcs, ids = [], [], []
    for i, c in enumerate(lines):
        c = np.asarray(c, dtype=float)
        if len(c) < 2:
            continue
        a, b = c[:-1], c[1:]
        seg = np.hypot(*(b - a).T)
        k = np.maximum(1, np.ceil(seg / step)).astype(int)
        at = np.repeat(np.arange(len(a)), k)
        t = (np.arange(k.sum()) - np.repeat(np.cumsum(k) - k, k)) / np.repeat(k, k)
        start = np.concatenate([[0], np.cumsum(seg)])
        out += [a[at] + (b - a)[at] * t[:, None], c[-1:]]
        arcs += [start[at] + seg[at] * t, start[-1:]]
        ids += [np.full(k.sum() + 1, i)]
    if not out:
        return np.empty((0, 2)), np.empty(0), np.empty(0, dtype=int)
    return np.concatenate(out), np.concatenate(arcs), np.concatenate(ids)


def strips(lines, pts, arc, ids, r):
    """The points of lines (along them) where they run out and back within r
    of themselves, and of rings narrower than r: strips of land or water a
    tile's shape is too coarse to hold, which its lines keep, as ticks."""
    i, j = shapely.STRtree(shapely.points(pts)).query(
        shapely.points(pts), predicate="dwithin", distance=r
    )
    far = (ids[i] == ids[j]) & (np.abs(arc[i] - arc[j]) > 4 * r)
    narrow = np.zeros(len(pts), dtype=bool)
    narrow[i[far]] = True
    for k, c in enumerate(lines):
        c = np.asarray(c, dtype=float)
        if len(c) > 2 and (c[0] == c[-1]).all():
            area = abs(np.dot(c[:-1, 0], c[1:, 1]) - np.dot(c[1:, 0], c[:-1, 1])) / 2
            if 2 * area / np.hypot(*np.diff(c, axis=0).T).sum() < r:
                narrow[ids == k] = True
    return pts[narrow]


class Borders:
    """The build's borders of the lit lands, China's and the lit countries'
    (by their ISO codes), in the world's square, indexed."""

    def __init__(self):
        self.lines = []  # (land, points)
        for f in features(OUT / "lines.geojsonseq"):
            if f["properties"]["level"] == 2:
                self.lines += [("CN", mercator(c)) for c in parts(f["geometry"])]
        lit = set(json.loads((OUT / "countries.json").read_text()))
        self.lit = sorted(lit)
        for f in features(OUT / "world-lines.geojsonseq"):
            for side in set(f["properties"]["sides"].split()) & lit:
                self.lines += [(side, mercator(c)) for c in parts(f["geometry"])]
        # their segments, each with its land and line
        self.segments = segments(pts for _, pts in self.lines)
        self.ends = np.concatenate(
            [np.stack([pts[:-1], pts[1:]], axis=1) for _, pts in self.lines]
        )
        self.land = np.concatenate(
            [[land] * (len(pts) - 1) for land, pts in self.lines]
        )
        self.line = np.concatenate(
            [[i] * (len(pts) - 1) for i, (_, pts) in enumerate(self.lines)]
        )
        self.length = np.array(
            [np.hypot(*np.diff(pts, axis=0).T).sum() for _, pts in self.lines]
        )
        self.tree = shapely.STRtree(self.segments)

    def tiles(self, z):
        """The tiles the borders run through at zoom z."""
        n = 1 << z
        found = set()
        for _, pts in self.lines:
            cells = np.floor(along([pts], 1 / n / 4)[0] * n).astype(np.int64)
            found.update(map(tuple, np.unique(np.clip(cells, 0, n - 1), axis=0)))
        return found

    def through(self, z, x, y):
        """How far each land's borders run through a tile, in pixels."""
        n = 1 << z
        box = shapely.box(x / n, y / n, (x + 1) / n, (y + 1) / n)
        hits = self.tree.query(box)
        out = defaultdict(float)
        for land, piece in zip(
            self.land[hits], shapely.intersection(self.segments[hits], box)
        ):
            out[land] += shapely.length(piece) * n * PX
        return out

    def near(self, z, x, y, extent, land, margin):
        """A land's borders by a tile, in the tile's units, but those smaller
        than TINY pixels; and their ends."""
        n = 1 << z
        m = margin / extent / n
        hits = self.tree.query(
            shapely.box(x / n - m, y / n - m, (x + 1) / n + m, (y + 1) / n + m)
        )
        hits = hits[
            (self.land[hits] == land) & (self.length[self.line[hits]] >= TINY / PX / n)
        ]
        if not len(hits):
            return None, np.empty((0, 2))
        local = lambda u: (u * n - (x, y)) * extent  # noqa: E731
        ends = [
            pts[[0, -1]]
            for _, pts in (self.lines[i] for i in np.unique(self.line[hits]))
            if (pts[0] != pts[-1]).any()
        ]
        ends = local(np.concatenate(ends)) if ends else np.empty((0, 2))
        return shapely.linestrings(local(self.ends[hits]).reshape(-1, 2, 2)), ends


def decoded(reader, z, x, y):
    data = reader.get(z, x, y)
    if not data:
        return {}
    if data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
    return mapbox_vector_tile.decode(data, default_options={"y_coord_down": True})


def rings(geometries):
    return [
        r
        for g in geometries
        for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"])
        for r in poly
    ]


def lines_of(geometries):
    return [
        c
        for g in geometries
        for c in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"])
    ]


def big(lines, size):
    """Lines or rings bigger than size across."""
    out = []
    for c in lines:
        c = np.asarray(c, dtype=float)
        if len(c) > 1 and np.hypot(*(c.max(axis=0) - c.min(axis=0))) >= size:
            out.append(c)
    return out


def inside_mask(pts, extent):
    return (
        (pts[:, 0] >= 0)
        & (pts[:, 0] <= extent)
        & (pts[:, 1] >= 0)
        & (pts[:, 1] <= extent)
    )


def scan_tiles(path):
    reader = Reader(MmapSource(open(path, "rb")))
    borders = Borders()
    worst = []  # (px, check, z, lon, lat)
    missing = []  # (z, x, y, land, px)
    for z in ZOOMS:
        n = 1 << z
        apart = defaultdict(float)
        looked = 0
        tiles = sorted(borders.tiles(z))
        for x, y in tiles:
            tile = decoded(reader, z, x, y)
            lands = {
                f["properties"].get("sides", "CN")
                for f in tile.get("lines", {}).get("features", [])
                if f["properties"]["level"] == 2
            }
            lands = {side for sides in lands for side in sides.split()}
            # a tile a border runs through holds its line
            for land, length in borders.through(z, x, y).items():
                if length > TINY and land not in lands:
                    missing.append((z, x, y, land, length))
            if "lines" not in tile:
                continue
            extent = tile["lines"]["extent"]
            px = extent / PX
            shapes = defaultdict(list)
            for f in tile.get("regions", {}).get("features", []):
                p = f["properties"]
                # the US's states: their lines are the basemap's
                if p["level"] == 1:
                    continue
                shapes[p.get("iso") if p["level"] == 0 else ("CN", p["level"])].append(
                    f["geometry"]
                )
            drawn = defaultdict(list)
            for f in tile["lines"]["features"]:
                p = f["properties"]
                if p["level"] == 2:
                    for side in p["sides"].split() if "sides" in p else ["CN"]:
                        drawn[side].append(f["geometry"])

            def note(check, d, pts, spare=None):
                nonlocal looked
                # not counted: within a few pixels of a strip's tick, or of a
                # line's end
                far = d > px
                if spare is not None and len(spare) and far.any():
                    near = distance(pts[far], shapely.points(spare)) <= 3 * STRIP * px
                    d = d.copy()
                    d[np.flatnonzero(far)[near]] = 0
                over = d > APART * px
                apart[check] = max(apart[check], float(d.max(initial=0)) / px)
                looked += len(d)
                for (u, v), e in zip(pts[over], d[over]):
                    worst.append(
                        (
                            e / px,
                            check,
                            z,
                            *lonlat((x + u / extent) / n, (y + v / extent) / n),
                        )
                    )

            for land in ["CN", *borders.lit]:
                lit = (
                    [
                        ("China", ("CN", 2)),
                        ("provinces", ("CN", 4)),
                        ("cities", ("CN", 5)),
                    ]
                    if land == "CN"
                    else [(land, land)]
                )
                mine = big(lines_of(drawn[land]), TINY * px)
                # the line, along each lit edge
                pts, arc, ids = along(mine, px)
                ticks = strips(mine, pts, arc, ids, STRIP * px) if len(pts) else None
                keep = inside_mask(pts, extent)
                for name, key in lit:
                    note(
                        f"line off {name}",
                        distance(pts[keep], segments(rings(shapes[key]))),
                        pts[keep],
                        ticks,
                    )
                # the lit edge, where it runs along the build's border, along the line
                name, key = lit[0]
                build, ends = borders.near(z, x, y, extent, land, ON * px)
                edge = big(rings(shapes[key]), TINY * px)
                if build is None or not edge:
                    continue
                edge = np.concatenate(edge)
                edge = edge[inside_mask(edge, extent)]
                on = edge[distance(edge, build) <= ON * px]
                note(
                    f"{name} edge off its line",
                    distance(on, segments(lines_of(drawn[land]))),
                    on,
                    ends,
                )
        log(
            f"zoom {z:2d}: {len(tiles):5d} tiles, {looked} points, apart at most {max(apart.values(), default=0):.1f} px"
            + "".join(
                f"; {k} {v:.1f} px" for k, v in sorted(apart.items()) if v > APART
            )
        )
        if not looked:
            missing.append((z, None, None, "any", 0))
    return worst, missing


def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT / "china.pmtiles"
    problems = scan_build()
    worst, missing = scan_tiles(path)
    if missing:
        shown = [
            (
                f"zoom {z}, nothing looked at"
                if x is None
                else f"zoom {z}, tile {x}/{y}: {land}, {length:.0f} px of border"
            )
            for z, x, y, land, length in missing[:SHOWN]
        ]
        problems.append(
            f"{len(missing)} tiles without the line of a border running through them:\n  "
            + "\n  ".join(shown)
        )
    if worst:
        worst.sort(reverse=True)
        shown, places = [], []
        for d, check, z, lon, lat in worst:
            if any(abs(lon - a) < 0.2 and abs(lat - b) < 0.2 for a, b in places):
                continue
            places.append((lon, lat))
            shown.append(f"{check}: {d:.1f} px at zoom {z}, {lon:.4f},{lat:.4f}")
            if len(shown) == SHOWN:
                break
        problems.append(
            f"{len(worst)} points of the tiles more than {APART:g} px from their line or lit edge; the worst places:\n  "
            + "\n  ".join(shown)
        )
    if problems:
        print(
            f"[scan] {len(problems)} problems, not to go on line:\n"
            + "\n".join(f"- {p}" for p in problems)
        )
        sys.exit(1)
    log("every lit edge on its line")


if __name__ == "__main__":
    main()

"""Recording gaps in a route: where the watch was paused (on a bus, say) or
lost GPS, and the route joins the points either side with a straight line.
The site draws a route broken at its gaps.

data.db keeps an activity's gaps as the two points each straight line joins,
JSON [[lat, lng, lat, lng], ...] rounded like the polyline; activities.json
gets them as the indices of the polyline points the route breaks after
(gap_indices). An activity with none keeps NULL and gets no key.

The sync doesn't look for gaps. Run this by hand to find them in the stored
routes and their thinned streams files; it sets every activity's gaps anew
and writes activities.json again from data.db, as the sync does. The site
draws the gaps once both files are committed and pushed:

    uv run python sync/route_gaps.py --backfill [--dry-run]
"""

import argparse
import json
import os

import polyline
from haversine import Unit, haversine

EXCEPTIONS_FILE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.realpath(__file__))),
    "src",
    "static",
    "exceptions.json",
)

FOOT = {"Hike", "Run", "Trail Run", "Walk"}
# faster than the sport could go (m/s)
GAP_SPEED = {"foot": 3.5, "other": 25.0}


def _kind(activity_type):
    return "foot" if activity_type in FOOT else "other"


def _pair(a, b):
    return [round(a[0], 5), round(a[1], 5), round(b[0], 5), round(b[1], 5)]


# In a stored route (a simplified polyline) and its thinned streams: a long
# segment that lies within one stream step that is gap-like (a pause of two
# minutes or more, or too fast) and covers most of the segment. A long
# segment the streams cover with ordinary steps is a straight road.
SEGMENT_MIN = {"foot": 300.0, "other": 1000.0}
STEP_GAP_SECONDS = 120
# Drawn whole all the same, by activity id: the site's own list, with why,
# under "keepJoined" in src/static/exceptions.json (e.g. a walk with few GPS
# points whose long steps were walked along a road).
try:
    with open(EXCEPTIONS_FILE, encoding="utf-8") as _file:
        KEEP_JOINED = {int(key) for key in json.load(_file).get("keepJoined", {})}
except FileNotFoundError:
    KEEP_JOINED = set()


def gaps_in_route(summary_polyline, streams, activity_type):
    kind = _kind(activity_type)
    pts = polyline.decode(summary_polyline)
    if len(pts) < 3:
        return []
    seg = [haversine(pts[i - 1], pts[i], unit=Unit.METERS) for i in range(1, len(pts))]
    if max(seg) < SEGMENT_MIN[kind]:
        return []
    t, d = streams.get("time") or [], streams.get("distance") or []
    if len(t) < 2 or len(d) != len(t) or d[-1] <= d[0]:
        return []
    cum = [0.0]
    for x in seg:
        cum.append(cum[-1] + x)
    total, d0, span = cum[-1], d[0], d[-1] - d[0]
    gaps = []
    for j, x in enumerate(seg):
        if x < SEGMENT_MIN[kind]:
            continue
        a, b = cum[j] / total, cum[j + 1] / total
        for i in range(1, len(t)):
            dd, dt = d[i] - d[i - 1], t[i] - t[i - 1]
            if dd < 0.8 * x:
                continue
            overlap = min(b, (d[i] - d0) / span) - max(a, (d[i - 1] - d0) / span)
            gap_like = dt >= STEP_GAP_SECONDS or (dt > 0 and dd / dt >= GAP_SPEED[kind])
            if overlap > 0 and gap_like:
                gaps.append(_pair(pts[j], pts[j + 1]))
                break
    return gaps


def gap_indices(summary_polyline, gaps_json):
    """The indices of the points of the route the gaps start at: the route
    breaks between each and the next. Gaps no longer in the route (cut off
    since) are left out."""
    if not summary_polyline or not gaps_json:
        return []
    pairs = {tuple(p) for p in json.loads(gaps_json)}
    pts = polyline.decode(summary_polyline)
    return [i for i in range(len(pts) - 1) if tuple(_pair(pts[i], pts[i + 1])) in pairs]


def backfill(dry_run=False):
    from config import JSON_FILE, SQL_FILE, STREAMS_DIR
    from generator import Generator
    from generator.db import Activity, init_db

    session = init_db(SQL_FILE)
    found = changed = 0
    for activity in session.query(Activity).filter(Activity.summary_polyline != ""):
        path = os.path.join(STREAMS_DIR, f"{activity.activity_id}.json")
        if not activity.summary_polyline or not os.path.exists(path):
            continue
        with open(path) as f:
            streams = json.load(f)
        gaps = (
            []
            if activity.activity_id in KEEP_JOINED
            else gaps_in_route(activity.summary_polyline, streams, activity.type)
        )
        value = json.dumps(gaps, separators=(",", ":")) if gaps else None
        found += bool(gaps)
        if value != activity.gaps:
            changed += 1
            if gaps:
                print(
                    f"{activity.activity_id} {activity.type} "
                    f"{activity.start_date_local[:10]} {activity.name!r}: {len(gaps)} gap(s)"
                )
            if not dry_run:
                activity.gaps = value
    if not dry_run:
        session.commit()
    print(
        f"{found} activities with gaps; {changed} rows {'to change' if dry_run else 'changed'}"
    )
    if not dry_run:
        # the site reads the gaps from activities.json
        activities_list = Generator(SQL_FILE).loadForMapping()
        with open(JSON_FILE, "w", encoding="utf-8") as f:
            json.dump(activities_list, f, indent=0, ensure_ascii=False)
        print(f"wrote {len(activities_list)} activities to {JSON_FILE}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--backfill", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    options = parser.parse_args()
    if options.backfill:
        backfill(options.dry_run)

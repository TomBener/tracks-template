# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.3.5", "polyline==2.0.4"]
# ///
"""Writes the demo data: four years of a made-up person's activities and
journeys (plan.py), in the files the site reads, as the sync and a person
would have written them.

    uv run --script scripts/demo/generate.py <folder>

writes, under <folder> (the repo's root in the template; demo/ where the
template is made from):

    src/static/activities.json       every activity, as the sync writes them
    public/streams/<id>.json         its samples along the way
    src/static/travel/*.csv          the journeys, their places and names
    src/static/bikes.ts              the bikes

It reads nothing but plan.py and scripts/demo/cache/ (fetch.py), and makes
the same files each time: every number comes from one seeded generator.
"""

import datetime as dt
import json
import math
import shutil
import sys
from pathlib import Path

import numpy as np
import polyline

sys.path.insert(0, str(Path(__file__).parent))
import plan  # noqa: E402

CACHE = Path(__file__).parent / "cache"
SEED = 20230101
FIRST, LAST = dt.date(2023, 1, 1), dt.date(2026, 12, 20)
STREAM_POINTS = 1000  # as the sync keeps (sync/strava_web_sync.py)
EARTH = 6371008.8

# what the heart does: bpm at rest on the move, and flat out
HR_LOW, HR_TOP = 62, 189


def metres(a, b):
    """Between two arrays of [lat, lon] in degrees."""
    lat1, lon1, lat2, lon2 = map(np.radians, (a[:, 0], a[:, 1], b[:, 0], b[:, 1]))
    h = (
        np.sin((lat2 - lat1) / 2) ** 2
        + np.cos(lat1) * np.cos(lat2) * np.sin((lon2 - lon1) / 2) ** 2
    )
    return 2 * EARTH * np.arcsin(np.sqrt(h))


def smooth(values, width):
    """A running mean over `width` samples, the ends held."""
    if width < 2 or len(values) < 3:
        return np.asarray(values, float)
    width = min(width, len(values) // 2 * 2 - 1) or 1
    pad = width // 2
    padded = np.concatenate([np.full(pad, values[0]), values, np.full(pad, values[-1])])
    return np.convolve(padded, np.ones(width) / width, mode="valid")


def wander(rng, n, scale, keep=0.97):
    """Noise that drifts: each step keeps most of the one before."""
    steps = rng.normal(0, scale * math.sqrt(1 - keep**2), n)
    out = np.empty(n)
    value = rng.normal(0, scale)
    for i in range(n):
        value = keep * value + steps[i]
        out[i] = value
    return out


def simplify(points, tolerance):
    """Douglas-Peucker on [lat, lon], tolerance in metres: the indices kept."""
    if len(points) < 3:
        return list(range(len(points)))
    lat0 = math.radians(points[0][0])
    xy = np.column_stack(
        [
            np.radians(points[:, 1]) * math.cos(lat0) * EARTH,
            np.radians(points[:, 0]) * EARTH,
        ]
    )
    keep = np.zeros(len(xy), bool)
    keep[[0, -1]] = True
    stack = [(0, len(xy) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        seg = xy[b] - xy[a]
        length = np.hypot(*seg)
        rel = xy[a + 1 : b] - xy[a]
        if length == 0:
            dist = np.hypot(rel[:, 0], rel[:, 1])
        else:
            dist = np.abs(rel[:, 0] * seg[1] - rel[:, 1] * seg[0]) / length
        i = int(np.argmax(dist))
        if dist[i] > tolerance:
            keep[a + 1 + i] = True
            stack += [(a, a + 1 + i), (a + 1 + i, b)]
    return list(np.flatnonzero(keep))


class Track:
    """A route of the plan as fetch.py kept it: points, distance, height."""

    def __init__(self, key):
        spec = plan.ROUTES[key]
        raw = np.array(
            json.loads((CACHE / "routes" / f"{key}.json").read_text())["points"]
        )
        if spec["back"]:
            raw = np.concatenate([raw, raw[-2::-1]])
        cut = spec.get("metres")
        step = np.concatenate([[0], metres(raw[:-1], raw[1:])])
        along = np.cumsum(step)
        if cut and along[-1] > cut:
            raw, along = raw[along <= cut], along[along <= cut]
        self.key, self.spec = key, spec
        self.points, self.along = raw[:, :2], along
        # the heights are a coarse grid's, and in town the roofs': evened
        # out, over less in the hills, where they are the ground's
        every = max(along[-1] / len(along), 1)
        over = {"Hike": 150, "Ride": 400}.get(spec["sport"], 800)
        self.height = smooth(raw[:, 2], int(over / every) | 1)
        self.sport = spec["sport"]


# how each sport moves: the speed on the flat (m/s) of a fit day, how much
# a day differs, and what a slope does to it
def pace(sport, profile, slope, rng):
    if sport == "Ride":
        flat = 7.6 if profile == plan.ROAD else 6.0
        up = np.exp(-11.5 * np.clip(slope, 0, None))
        down = 1 + 5.5 * np.clip(-slope, 0, 0.06) - 9 * np.clip(-slope - 0.07, 0, None)
        return flat, up * np.clip(down, 0.8, 1.6)
    if sport == "Run":
        return 3.05, np.exp(-6.5 * np.clip(slope, 0, None)) * (
            1 + 1.8 * np.clip(-slope, 0, 0.05)
        )
    if sport == "Hike":
        # Tobler's hiking function, slower than he walked
        return 1.25, np.exp(-3.5 * np.abs(slope + 0.05)) / math.exp(-3.5 * 0.05)
    return 1.3, np.exp(-4 * np.abs(slope))  # a walk


def effort(sport, slope, factor):
    """How hard the heart works, 0 to 1, by the slope and the speed kept."""
    if sport == "Ride":
        return 0.56 + 3.6 * np.clip(slope, -0.03, 0.08) + 0.25 * (factor - 1)
    if sport == "Run":
        return 0.73 + 1.5 * np.clip(slope, -0.04, 0.08) + 0.5 * (factor - 1)
    if sport == "Hike":
        return 0.42 + 2.0 * np.clip(slope, -0.05, 0.2)
    return 0.3 + 1.2 * np.clip(slope, -0.05, 0.15)


def stops(sport, profile, track, rng):
    """Where one stops along the way, and for how long: [(metres, seconds)]."""
    total = track.along[-1]
    out = []
    if sport == "Ride":
        # lights in town, at both ends of a ride from home, and a break or two
        at = rng.uniform(300, 900)
        while at < total:
            town = (
                at < 12000 or total - at < 12000 if profile == plan.ROAD else at < 2000
            )
            if town:
                if rng.random() < 0.55:
                    out.append((at, rng.uniform(15, 75)))
                at += rng.uniform(600, 1800)
            else:
                at += rng.uniform(2000, 6000)
        for share in ([0.5] if total > 45000 else []) + (
            [0.27, 0.76] if total > 95000 else []
        ):
            out.append(
                (total * (share + rng.uniform(-0.04, 0.04)), rng.uniform(400, 1500))
            )
    elif sport == "Run":
        if total > 30000:  # a marathon's drinks
            out += [(at, rng.uniform(8, 25)) for at in np.arange(5000, total, 5000)]
        elif rng.random() < 0.4:
            out.append((rng.uniform(0.3, 0.8) * total, rng.uniform(20, 90)))
    elif sport == "Hike":
        at = rng.uniform(1200, 2200)
        while at < total:
            out.append((at, rng.uniform(90, 480)))
            at += rng.uniform(1300, 2600)
    else:
        at = rng.uniform(300, 700)
        while at < total:
            out.append((at, rng.uniform(25, 240)))
            at += rng.uniform(350, 1100)
    return sorted(out)


def clock(seconds):
    seconds = int(round(seconds))
    return f"{seconds // 3600}:{seconds % 3600 // 60:02d}:{seconds % 60:02d}"


def climb(height, step):
    """The metres climbed, counting a rise or a fall once it passes `step`."""
    gain, ref = 0.0, height[0]
    for h in height[1:]:
        if h - ref > step:
            gain += h - ref
            ref = h
        elif ref - h > step:
            ref = h
    return gain


def outdoors(track, rng, form, backwards=False):
    """One go at a route: its line as recorded, its numbers, its samples."""
    sport, profile = track.sport, track.spec["profile"]
    points, along, height = track.points, track.along, track.height
    if backwards:
        points, height = points[::-1], height[::-1]
        along = along[-1] - along[::-1]
    n = len(points)
    # the watch's line: a few metres off the road, drifting
    lat = points[:, 0] + wander(rng, n, 2.2 / 111320)
    lon = points[:, 1] + wander(
        rng, n, 2.2 / (111320 * math.cos(math.radians(points[0, 0])))
    )
    line = np.column_stack([lat, lon])

    seg = np.diff(along)
    seg[seg <= 0] = 0.01
    every = max(along[-1] / n, 1)
    slope = smooth(np.diff(height) / seg, int(120 / every) | 1)
    flat, by_slope = pace(sport, profile, slope, rng)
    # the day's form, a fade over the last third, and the moment's
    tired = 1 - 0.07 * np.clip((along[1:] / along[-1] - 0.6) / 0.4, 0, 1)
    factor = form * tired * (1 + wander(rng, n - 1, 0.05))
    speed = np.clip(flat * by_slope * factor, 0.3, 17.5)
    moving = np.concatenate([[0], np.cumsum(seg / speed)])  # seconds on the move

    # the stops, as (seconds on the move, seconds stood)
    held = [
        (float(np.interp(at, along, moving)), wait)
        for at, wait in stops(sport, profile, track, rng)
    ]
    total_moving = moving[-1]
    elapsed_total = total_moving + sum(wait for _, wait in held)

    # the samples: evenly through the recording, as the sync thins them
    count = int(min(STREAM_POINTS, max(elapsed_total // 1, 2)))
    time = np.linspace(0, elapsed_total, count)
    on_move = np.empty(count)  # each sample's seconds on the move
    stood = np.zeros(count, bool)
    edges = [(m + sum(w for mm, w in held if mm < m), w) for m, w in held]
    for i, t in enumerate(time):
        gone = 0.0
        still = False
        for start, wait in edges:
            if t >= start + wait:
                gone += wait
            elif t > start:
                gone += t - start
                still = True
        on_move[i], stood[i] = t - gone, still
    distance = np.interp(on_move, moving, along)
    altitude = np.interp(distance, along, height)
    step_d, step_t = np.gradient(distance), np.gradient(time)
    velocity = smooth(np.where(stood, 0, step_d / np.maximum(step_t, 1e-6)), 3)
    velocity[stood] = 0

    # the heart follows the effort, slowly, and creeps up over the hours
    want = np.clip(
        effort(
            sport,
            np.interp(distance, along[1:], slope),
            np.interp(distance, along[1:], factor),
        ),
        0.2,
        0.97,
    )
    want[stood] = 0.3
    want = (
        want
        + 0.05 * time / max(elapsed_total, 1)
        + (0.03 if elapsed_total > 3 * 3600 else 0)
    )
    heart = np.empty(count)
    level = 0.28
    gap = elapsed_total / count
    for i in range(count):
        tau = 35 if want[i] > level else 70
        level += (want[i] - level) * (1 - math.exp(-gap / tau))
        heart[i] = level
    heart = (
        HR_LOW + np.clip(heart, 0, 1) * (HR_TOP - HR_LOW) + wander(rng, count, 1.6, 0.8)
    )

    kept = simplify(line, 7.0)
    if len(kept) > 900:
        kept = simplify(line, 14.0)
    dist_total = float(along[-1])
    activity = {
        "distance": round(dist_total, 1),
        "moving_time": clock(total_moving),
        "summary_polyline": polyline.encode([tuple(p) for p in line[kept]], 5),
        "average_heartrate": round(float(np.mean(heart)), 1),
        "average_speed": round(dist_total / total_moving, 3),
        "elevation_gain": round(climb(altitude, 3.0 if sport == "Ride" else 2.0), 1),
    }
    streams = {
        "time": [int(round(t)) for t in time],
        "distance": [int(round(d)) for d in distance],
        "altitude": [round(float(a), 1) for a in altitude],
        "velocity_smooth": [round(float(v), 2) for v in velocity],
        "heartrate": [int(round(h)) for h in heart],
        "moving": [0 if s else 1 for s in stood],
    }
    return activity, streams, elapsed_total


def indoors(sport, rng, form):
    """A session with no route: a game of badminton, the trainer, the treadmill."""
    minutes = {
        "Badminton": rng.uniform(55, 110),
        "Indoor Ride": rng.uniform(40, 75),
        "Treadmill Run": rng.uniform(28, 50),
    }[sport]
    seconds = minutes * 60
    count = int(min(STREAM_POINTS, seconds))
    time = np.linspace(0, seconds, count)
    if sport == "Badminton":
        # rallies and the waits between them
        want = (
            0.5
            + 0.22 * np.sign(np.sin(time / rng.uniform(140, 220) + rng.uniform(0, 6)))
            + wander(rng, count, 0.06)
        )
    else:
        want = (
            (0.62 if sport == "Indoor Ride" else 0.74)
            + 0.06 * np.sin(time / 400)
            + wander(rng, count, 0.03)
        )
    heart = np.empty(count)
    level = 0.3
    for i in range(count):
        level += (np.clip(want[i], 0.25, 0.95) - level) * (
            1 - math.exp(-(seconds / count) / 45)
        )
        heart[i] = level
    heart = HR_LOW + heart * (HR_TOP - HR_LOW) + wander(rng, count, 1.5, 0.8)
    streams = {
        "time": [int(round(t)) for t in time],
        "velocity_smooth": [0.0] * count,
        "heartrate": [int(round(h)) for h in heart],
        "moving": [1] * count,
    }
    distance = 0.0
    if sport == "Treadmill Run":
        speed = 2.9 * form
        distance = speed * seconds
        streams = {
            "time": streams["time"],
            "distance": [int(round(speed * t)) for t in time],
            "velocity_smooth": [
                round(speed + float(x), 2) for x in wander(rng, count, 0.05, 0.9)
            ],
            "heartrate": streams["heartrate"],
            "moving": streams["moving"],
        }
    activity = {
        "distance": round(distance, 1),
        "moving_time": clock(seconds),
        "summary_polyline": "",
        "average_heartrate": round(float(np.mean(heart)), 1),
        "average_speed": round(distance / seconds, 3),
        "elevation_gain": 0.0,
    }
    return activity, streams, seconds


def journey_days():
    """Each day away: the journey it is in, and where the night is spent."""
    days = {}
    for journey, legs in plan.JOURNEYS.items():
        first = dt.date.fromisoformat(legs[0]["date"])
        last = dt.date.fromisoformat(legs[-1]["arrive_date"])
        day = first
        while day <= last:
            # where the last leg begun by that day arrived
            here = [
                leg["to"] for leg in legs if dt.date.fromisoformat(leg["date"]) <= day
            ]
            days[day] = (journey, here[-1] if here else legs[0]["from"])
            day += dt.timedelta(days=1)
    return days


def home_day(day, rng):
    """What a day at home in 北京 holds: [(route or indoor sport, hour)]."""
    month, weekday = day.month, day.weekday()
    warm = 3 <= month <= 11
    summer = 5 <= month <= 9
    out = []
    if weekday == 5:  # Saturday: the long ride, or the hills
        roll = rng.random()
        if warm and roll < 0.62:
            long = [
                "miaofeng",
                "shisanling",
                "tanzhe",
                "chaobai",
                "tongzhou",
                "xiangshan",
                "wenyuhe",
            ]
            weights = np.array([0.2, 0.18, 0.12, 0.12, 0.13, 0.15, 0.1])
            out.append((rng.choice(long, p=weights), rng.uniform(6.3, 8.2)))
        elif roll < 0.74:
            out.append(
                (
                    rng.choice(
                        ["xiangshan_hike", "baiwang", "yangtai", "mutianyu"],
                        p=[0.35, 0.3, 0.2, 0.15],
                    ),
                    rng.uniform(7.5, 9.5),
                )
            )
        elif not warm and roll < 0.9:
            out.append(
                (
                    rng.choice(["Indoor Ride", "aosen10", "wenyuhe"]),
                    rng.uniform(8.5, 10.5),
                )
            )
    elif weekday == 6:  # Sunday: a long run, or an easy spin
        roll = rng.random()
        if roll < 0.30:
            out.append(("aosen10", rng.uniform(7.0, 9.0)))
        elif warm and roll < 0.56:
            out.append(
                (rng.choice(["wenyuhe", "xiangshan", "changan"]), rng.uniform(7.0, 9.5))
            )
        elif roll < 0.64:
            out.append(
                (rng.choice(["xiangshan_hike", "baiwang"]), rng.uniform(8.0, 10.0))
            )
    else:
        roll = rng.random()
        if roll < 0.25:
            runs = ["aosen5", "tucheng", "chaoyang", "houhai", "aosen10"]
            hour = (
                rng.uniform(6.2, 7.3)
                if rng.random() < 0.55
                else rng.uniform(19.0, 20.6)
            )
            out.append((rng.choice(runs, p=[0.38, 0.3, 0.12, 0.1, 0.1]), hour))
        elif summer and roll < 0.40:
            out.append((rng.choice(["aoti", "changan"]), rng.uniform(19.3, 20.8)))
        elif not warm and roll < 0.38:
            out.append(
                (rng.choice(["Treadmill Run", "Indoor Ride"]), rng.uniform(19.0, 21.0))
            )
        if weekday == 2 and rng.random() < 0.5:  # badminton on Wednesdays
            out.append(("Badminton", rng.uniform(19.4, 20.2)))
    return out


def qingdao_day(day, rng):
    roll = rng.random()
    if roll < 0.3:
        return [("badaguan", rng.uniform(7.0, 9.0))]
    if roll < 0.38:
        return [("laoshan_ride", rng.uniform(8.0, 9.5))]
    if roll < 0.43:
        return [("laoshan", rng.uniform(8.0, 9.0))]
    return []


def build():
    rng = np.random.default_rng(SEED)
    geo = json.loads((CACHE / "geocode.json").read_text())
    tracks = {key: Track(key) for key in plan.ROUTES}
    away = journey_days()
    planned = {}
    for day, route, hour in plan.AWAY:
        planned.setdefault(dt.date.fromisoformat(day), []).append((route, hour))
    # a week or two off, a few times a year: a cold, the rain, work
    off = set()
    for year in range(FIRST.year, LAST.year + 1):
        for _ in range(3):
            start = dt.date(year, 1, 1) + dt.timedelta(days=int(rng.integers(0, 350)))
            off |= {
                start + dt.timedelta(days=i) for i in range(int(rng.integers(6, 15)))
            }

    def address(lat, lon):
        return geo.get(f"r:{lat:.4f},{lon:.4f}", "")

    activities, streams_of = [], {}
    ids = set()
    day = FIRST
    while day <= LAST:
        if day in planned:
            todo = planned[day]
        elif day in away:
            todo = (
                qingdao_day(day, rng)
                if away[day][1] == "青岛"
                and day > dt.date.fromisoformat(plan.JOURNEYS[away[day][0]][0]["date"])
                else []
            )
        elif day in off:
            todo = []
        else:
            todo = home_day(day, rng)
        # fitter each year, and fittest in the autumn
        season = 0.03 * math.sin((day.timetuple().tm_yday - 110) / 365 * 2 * math.pi)
        base = 0.93 + 0.022 * (day - FIRST).days / 365 + season
        for what, hour in todo:
            what = str(what)
            form = base * (1 + rng.normal(0, 0.035))
            if what in tracks:
                track = tracks[what]
                # a loop from home is sometimes ridden the other way round
                loop = not track.spec["back"] and np.allclose(
                    track.points[0], track.points[-1], atol=2e-3
                )
                backwards = bool(loop and day not in planned and rng.random() < 0.3)
                activity, streams, elapsed = outdoors(track, rng, form, backwards)
                start = track.points[0]
                where = address(start[0], start[1])
                country = plan.ROUTE_COUNTRY.get(what, "CN")
                sport, name = track.sport, track.spec["name"]
            else:
                activity, streams, elapsed = indoors(what, rng, form)
                # no route, so no address
                where, country, sport = None, "CN", what
                name = {
                    "Badminton": "羽毛球",
                    "Indoor Ride": "骑行台",
                    "Treadmill Run": "跑步机",
                }[what]
            local = dt.datetime.combine(day, dt.time()) + dt.timedelta(
                hours=float(hour), seconds=int(rng.integers(0, 60))
            )
            utc = local - dt.timedelta(hours=plan.UTC_OFFSET[country])
            # ids climb with the days, as Strava's do
            number = (
                8_300_000_000
                + (day - FIRST).days * 9_000_000
                + int(local.hour * 3600 + local.minute * 60) * 100
                + int(rng.integers(0, 100))
            )
            while number in ids:
                number += 1
            ids.add(number)
            entry = {
                "activity_id": number,
                "name": name,
                "distance": activity["distance"],
                "moving_time": activity["moving_time"],
                "type": sport,
                "start_date": utc.strftime("%Y-%m-%d %H:%M:%S+00:00"),
                "start_date_local": local.strftime("%Y-%m-%d %H:%M:%S"),
                "location_country": where,
                "summary_polyline": activity["summary_polyline"],
                "average_heartrate": activity["average_heartrate"],
                "average_speed": activity["average_speed"],
                "elevation_gain": activity["elevation_gain"],
                "source": "strava",
            }
            # the road bike is picked on Strava for its rides at home and
            # on the tour of 海南; a ride abroad, at their parents' or on a
            # hired bike has none
            own = country == "CN" and what not in ("yulong", "laoshan_ride")
            if sport == "Ride" and own and day.isoformat() >= plan.ROAD_BIKE_FROM:
                entry["bike_id"] = next(b["id"] for b in plan.BIKES if b["id"])
            activities.append(entry)
            streams_of[number] = streams
        day += dt.timedelta(days=1)
    return activities, streams_of, tracks


def write_csv(path, columns, rows):
    def cell(value):
        value = str(value)
        return (
            f'"{value.replace(chr(34), chr(34) * 2)}"'
            if any(c in value for c in ',"\n')
            else value
        )

    lines = [",".join(columns)] + [
        ",".join(cell(row.get(c, "")) for c in columns) for row in rows
    ]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def travel(out, tracks, activities):
    """legs.csv, places.csv and names.csv, from the plan."""
    folder = out / "src/static/travel"
    folder.mkdir(parents=True, exist_ok=True)
    # a ride's or walk's places sit where its record starts and ends
    lines = {}
    for day, route, _ in plan.AWAY:
        entry = next(
            a
            for a in activities
            if a["start_date_local"].startswith(day)
            and a["name"] == plan.ROUTES[route]["name"]
        )
        lines[route] = polyline.decode(entry["summary_polyline"])
    places = []
    for place, (label, english, country, where) in plan.PLACES.items():
        if isinstance(where, str):
            _, route, end = where.split(":")
            lat, lon = lines[route][0 if end == "start" else -1]
        else:
            lat, lon = where
        places.append(
            {
                "id": place,
                "label": label,
                "name_en": english,
                "country": country,
                "lat": f"{lat:.5f}",
                "lon": f"{lon:.5f}",
            }
        )
    write_csv(
        folder / "places.csv",
        ["id", "label", "name_en", "country", "lat", "lon"],
        places,
    )
    legs = [
        {**leg, "journey": journey, "title": ""}
        for journey, rows in plan.JOURNEYS.items()
        for leg in rows
    ]
    legs.sort(key=lambda leg: leg["date"])
    columns = [
        "date",
        "from",
        "to",
        "mode",
        "time",
        "arrive_date",
        "arrive_time",
        "number",
        "carrier",
        "from_station",
        "to_station",
        "journey",
        "title",
    ]
    write_csv(folder / "legs.csv", columns, legs)
    write_csv(
        folder / "names.csv",
        ["name", "name_en"],
        [
            {"name": k, "name_en": v}
            for k, v in {**plan.NAMES, **plan.CITY_NAMES}.items()
        ],
    )


BIKES_TS = """import type {{ Bike }} from '@/utils/bikes';
import type {{ Activity }} from '@/utils/utils';

// This site's bikes (src/utils/bikes.ts counts the rides of each): which
// they are, which is which on Strava, and which one a ride with no bike
// picked there was on.

// the bike still ridden first, then the others by when they were last
// ridden
export const OWN_BIKES: Bike[] = [
{bikes}
];

// the bikes on Strava by gear id (the number in the address of the bike's
// page there, strava.com/bikes/<id>)
export const ON_STRAVA: Record<number, string> = {{
{strava}
}};

/** The bike of a ride with none picked on Strava: one of OWN_BIKES' keys,
 * or "other" (a shared, borrowed or rented bike). Here the rides in 北京
 * before the road bike came were on the hybrid; any other was on a hired
 * or borrowed bike. */
export const inferBike = (activity: Activity): string =>
  activity.start_date_local < '{since}' &&
  activity.location_country?.includes('北京市')
    ? '{old}'
    : 'other';
"""


def write(out):
    activities, streams_of, tracks = build()
    static = out / "src/static"
    static.mkdir(parents=True, exist_ok=True)
    with open(static / "activities.json", "w", encoding="utf-8") as f:
        json.dump(activities, f, indent=0, ensure_ascii=False)
    streams = out / "public/streams"
    shutil.rmtree(streams, ignore_errors=True)
    streams.mkdir(parents=True)
    for number, data in streams_of.items():
        (streams / f"{number}.json").write_text(json.dumps(data, separators=(",", ":")))
    travel(out, tracks, activities)
    road, old = plan.BIKES
    (static / "bikes.ts").write_text(
        BIKES_TS.format(
            bikes="\n".join(
                f"  {{ key: '{b['key']}', name: '{b['name']}'{', current: true' if b.get('current') else ''} }},"
                for b in plan.BIKES
            ),
            strava=f"  {road['id']}: '{road['key']}',",
            since=plan.ROAD_BIKE_FROM,
            old=old["key"],
        ),
        encoding="utf-8",
    )
    by_sport = {}
    for a in activities:
        by_sport[a["type"]] = by_sport.get(a["type"], 0) + 1
    print(len(activities), "activities:", by_sport)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    write(Path(sys.argv[1]))

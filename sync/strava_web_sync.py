"""Sync strava activities through the website instead of the REST API.

Since 2026-06-30 the strava API needs a paid subscription; without one every
call returns 403 "Application ... Inactive". The website still serves the
activity list and each activity's streams to a logged-in browser, so this
logs in with the `_strava4_session` cookie and reads those (until about
2026-12-24 with `strava_remember_token`, a JWT strava no longer gives out).
Activity ids are the same as the API's, so rows already in data.db are
updated, not duplicated.

    python sync/strava_web_sync.py <_strava4_session> [--full]
    python sync/strava_web_sync.py <_strava4_session> --bikes | --walks

Don't run --full on this repo's data.db. It walks the whole activity list,
not just the last week: every stored activity's name, type, distance and
times go back to strava's, and activities deleted from data.db come back.
That undoes the edits made only in data.db: rides retyped as e-bike rides,
rides cropped to part of them, activities merged here. Routes and heart rate
stay as stored.

A walk and a hike are two types, and strava says which a stored one is:
--walks reads that again for every stored walk and hike (see sync_walks).
Activities taken straight from Apple Health or Joyrun (ids starting 9 and 8,
their source in data.db) are not on strava; their type is edited in data.db.

A thinned copy of each new activity's streams goes to public/streams/<id>.json
for the site's charts. Activities stored before that have none;
--backfill-streams fetches theirs (a one-off run, see backfill_streams).
"""

import argparse
import base64
import bisect
import datetime
import itertools
import json
import math
import os
import sys
import time
import uuid

import arrow
import polyline
from config import JSON_FILE, SQL_FILE, STREAMS_DIR, activity_map, start_point
from generator import IGNORE_BEFORE_SAVING, Generator
from generator.db import Activity, type_of, update_or_create_activity
from polyline_processor import IGNORE_START_END_RANGE, filter_out
from sqlalchemy import func
from stravaweblib import WebClient

BASE_URL = "https://www.strava.com"
LIST_URL = (
    BASE_URL + "/athlete/training_activities?keywords=&sport_type=&tags="
    "&commute=&private_activities=&trainer=&gear=&search_session_id={sid}"
    "&new_activity_only=false&page={page}"
)
STREAMS_URL = BASE_URL + "/activities/{id}/streams"
# the list only answers with JSON to an XHR asking for javascript
LIST_HEADERS = {
    "accept": "text/javascript, application/javascript, application/ecmascript",
    "x-requested-with": "XMLHttpRequest",
}
# the streams endpoint returns 403 without the csrf token and a browser agent
STREAM_HEADERS = {
    "x-requested-with": "XMLHttpRequest",
    "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
}
TIMEOUT = 30
REQUEST_INTERVAL = 1
RATE_LIMIT_WAITS = (120,)
# Douglas-Peucker tolerance in degrees; 1e-5 (about 1 m) keeps every turn of
# the recorded track, and its GPS jitter. The API's summary polyline was the
# same for short activities but thinned long ones to 280-360 points
SIMPLIFY_TOLERANCE = 1e-5
# the streams kept for the site, when the activity has them; no latlng, the
# route is already in activities.json
STREAM_KEYS = (
    "time",
    "distance",
    "altitude",
    "velocity_smooth",
    "heartrate",
    "cadence",
    "watts",
    "temp",
    "moving",
)
# decimals per stream; the others are whole numbers (moving becomes 0/1)
STREAM_DIGITS = {"altitude": 1, "velocity_smooth": 2}
# samples per file: more than the chart is wide, ~25 KB for a whole activity.
# On 21 full recordings with heart rate, 500 missed the top by up to 6 bpm,
# 1000 by up to 3, and swapping the top sample in (with_top_heartrate) by
# none. Not the altitude's: a barometer can jump 40 m for a single second
STREAM_POINTS = 1000
# the two types --walks tells apart again
ON_FOOT = ("Walk", "Hike")
# after ~400 quick requests the streams endpoint answers 429 for 40-80
# minutes; the backfill waits in steps of this until it lets requests through
BACKFILL_WAIT = 40 * 60


class SessionWebClient(WebClient):
    """A WebClient that also logs in with the _strava4_session cookie.

    Since about 2026-12-24 strava no longer sets strava_remember_token when
    logging in with Remember me, and rejects the tokens it gave out before;
    the session cookie is what a login leaves."""

    def _login_with_jwt(self, cookie):
        if cookie.startswith("eyJ"):
            return super()._login_with_jwt(cookie)
        self._session.cookies.set(
            "_strava4_session", cookie, domain=".strava.com", secure=True
        )
        resp = self._session.get(f"{BASE_URL}/me", allow_redirects=False)
        if not resp.is_redirect or "/athletes/" not in resp.headers["location"]:
            raise ValueError("strava didn't accept the session cookie")


def login(jwt):
    try:
        client = SessionWebClient(jwt=jwt)
    except Exception as e:
        print(
            f"::error::strava login failed ({e}). Log in to strava.com with "
            "email and copy a fresh _strava4_session cookie into the "
            "STRAVA_JWT secret."
        )
        sys.exit(1)
    print("Web login ok")
    return client


def date_of(timestamp):
    if timestamp is None:
        return "end of session"
    return datetime.datetime.fromtimestamp(timestamp, datetime.UTC).date()


def jwt_expiry(token):
    try:
        payload = token.split(".")[1]
        payload += "=" * (-len(payload) % 4)
        return date_of(json.loads(base64.urlsafe_b64decode(payload))["exp"])
    except Exception:
        return "unknown"


def report_cookies(client, jwt):
    """Print each strava cookie's expiry and whether strava sent a new
    strava_remember_token, which would let the sync renew STRAVA_JWT itself.
    Never the values: a token strava sends back is a secret GitHub doesn't
    mask."""
    for cookie in client._session.cookies:
        line = (
            f"cookie {cookie.name} ({cookie.domain}) expires {date_of(cookie.expires)}"
        )
        if cookie.name == "strava_remember_token":
            renewed = (
                "same as" if cookie.value == jwt else "renewed by strava, differs from"
            )
            line += f"; {renewed} STRAVA_JWT; token expires {jwt_expiry(cookie.value)}"
        print(line)


def get_json(client, url, headers):
    # strava answers 429 (without Retry-After) after a few dozen quick requests;
    # retry once, a longer wait would rather be tomorrow's run
    for wait in (*RATE_LIMIT_WAITS, None):
        resp = client._session.get(url, headers=headers, timeout=TIMEOUT)
        if resp.status_code != 429 or wait is None:
            break
        print(f"\nrate limited by strava, retrying in {wait}s")
        time.sleep(wait)
    resp.raise_for_status()
    return resp.json()


def bike_of(raw):
    """The bike picked for an activity on strava, or None."""
    return int(raw["bike_id"]) if raw.get("bike_id") else None


def write_activities_json(generator):
    activities_list = generator.loadForMapping()
    # names and places written as Chinese, not \u escapes, so the file can be searched
    with open(JSON_FILE, "w", encoding="utf-8") as f:
        json.dump(activities_list, f, indent=0, ensure_ascii=False)


def iter_activities(client):
    """Yield raw rows of the activity list, newest first."""
    sid = uuid.uuid4()
    for page in itertools.count(1):
        data = get_json(client, LIST_URL.format(sid=sid, page=page), LIST_HEADERS)
        models = data.get("models") or []
        yield from models
        if not models or page * data.get("perPage", 20) >= data.get("total", 0):
            return
        time.sleep(REQUEST_INTERVAL)


def fetch_streams(client, activity_id):
    headers = dict(STREAM_HEADERS, referer=f"{BASE_URL}/activities/{activity_id}")
    headers["x-csrf-token"] = next(iter(client.csrf.values()))
    return get_json(client, STREAMS_URL.format(id=activity_id), headers)


def simplify(points, tolerance=SIMPLIFY_TOLERANCE):
    """Douglas-Peucker on [(lat, lng), ...]."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        (y1, x1), (y2, x2) = points[first], points[last]
        dx, dy = x2 - x1, y2 - y1
        length = math.hypot(dx, dy)
        farthest, index = 0.0, None
        for i in range(first + 1, last):
            y, x = points[i]
            if length:
                d = abs(dy * (x - x1) - dx * (y - y1)) / length
            else:
                d = math.hypot(x - x1, y - y1)
            if d > farthest:
                farthest, index = d, i
        if index is not None and farthest > tolerance:
            keep[index] = True
            stack += [(first, index), (index, last)]
    return [p for p, k in zip(points, keep) if k]


def streams_file(activity_id):
    return os.path.join(STREAMS_DIR, f"{activity_id}.json")


def with_top_heartrate(picked, kept, heartrate):
    """The evenly spaced samples `picked` from `kept`, with the highest heart
    rate swapped in for the nearest of them, so the chart's max is the
    activity's: a peak lasts a few seconds and falls between two picked
    samples as often as not. The first and last samples stay."""
    if not heartrate:
        return picked
    beats = [i for i in kept if heartrate[i] is not None]
    if not beats:
        return picked
    top = max(beats, key=lambda i: heartrate[i])
    if any(heartrate[i] == heartrate[top] for i in picked):
        return picked
    # top lies between picked[at - 1] and picked[at]; the nearer of the two
    # makes way, keeping the order
    at = bisect.bisect_left(picked, top)
    near = [n for n in (at - 1, at) if 0 < n < len(picked) - 1]
    picked[min(near, key=lambda n: abs(picked[n] - top))] = top
    return picked


def write_streams(activity_id, streams):
    """Save up to STREAM_POINTS evenly spaced samples of the STREAM_KEYS
    streams, the highest heart rate always among them. Like the route, they
    leave out what strava hides in privacy zones and the ends
    IGNORE_START_END_RANGE trims off, so the charts line up with the route on
    the map. An activity without samples (a manual entry, or too short once
    trimmed) gets no file."""
    hidden = streams.get("privacy") or itertools.repeat(0)
    kept = [i for i, h in zip(range(len(streams.get("time") or [])), hidden) if not h]
    distance = streams.get("distance")
    if IGNORE_START_END_RANGE > 0 and distance and kept:
        # the range is in km, like polyline_processor keeps it
        first = distance[kept[0]] + IGNORE_START_END_RANGE * 1000
        last = distance[kept[-1]] - IGNORE_START_END_RANGE * 1000
        kept = [i for i in kept if first < distance[i] < last]
    if len(kept) < 2:
        return
    if len(kept) > STREAM_POINTS:
        step = (len(kept) - 1) / (STREAM_POINTS - 1)
        picked = [kept[round(n * step)] for n in range(STREAM_POINTS)]
        kept = with_top_heartrate(picked, kept, streams.get("heartrate"))

    data = {}
    for key in STREAM_KEYS:
        values = streams.get(key) or []
        if not any(v is not None for v in values):
            continue
        digits = STREAM_DIGITS.get(key)
        data[key] = [
            None if values[i] is None else round(values[i], digits) for i in kept
        ]
    os.makedirs(STREAMS_DIR, exist_ok=True)
    with open(streams_file(activity_id), "w") as f:
        json.dump(data, f, separators=(",", ":"))


def http_status(error):
    return getattr(getattr(error, "response", None), "status_code", None)


class WebActivity:
    """What update_or_create_activity reads from an API activity, built from
    one row of the activity list; the route and heart rate come from the
    activity's streams (add_streams) or from the stored row (keep)."""

    def __init__(self, raw):
        self.id = int(raw["id"])
        self.name = raw.get("name") or ""
        # the list has no legacy `type`; db.py maps sport_type (type_of)
        self.type = self.sport_type = raw.get("sport_type") or "Workout"
        self.trainer = bool(raw.get("trainer"))
        self.source = "strava"
        self.bike_id = bike_of(raw)

        # rounded like the API's values, so stored rows don't churn
        self.distance = round(float(raw.get("distance_raw") or 0), 1)
        moving = int(raw.get("moving_time_raw") or 0)
        elapsed = int(raw.get("elapsed_time_raw") or 0) or moving
        self.moving_time = datetime.timedelta(seconds=moving)
        self.elapsed_time = datetime.timedelta(seconds=elapsed)
        self.average_speed = round(self.distance / moving, 3) if moving else 0.0
        self.elevation_gain = float(raw.get("elevation_gain_raw") or 0)

        self.start_date = arrow.get(raw["start_time"]).format("YYYY-MM-DD HH:mm:ssZZ")
        # start_date_local_raw is the local wall-clock time written as if it
        # were UTC, so read it back as UTC instead of converting a timezone
        self.start_date_local = datetime.datetime.fromtimestamp(
            raw["start_date_local_raw"], datetime.UTC
        ).strftime("%Y-%m-%d %H:%M:%S")

        self.average_heartrate = None
        self.map = activity_map("")
        self.start_latlng = None
        # None like the API's, so an activity without GPS stores NULL, not ""
        self.location_country = None

    def add_streams(self, streams):
        # like the API's average_heartrate, count moving samples only
        heartrate = streams.get("heartrate") or []
        moving_flags = streams.get("moving") or itertools.repeat(True)
        samples = [h for h, m in zip(heartrate, moving_flags) if h and m]
        samples = samples or [h for h in heartrate if h]
        self.average_heartrate = (
            round(sum(samples) / len(samples), 1) if samples else None
        )

        # leave out what strava hides in privacy zones, then drop the points
        # within SIMPLIFY_TOLERANCE of the line
        hidden = streams.get("privacy") or itertools.repeat(0)
        points = [
            tuple(p) for p, h in zip(streams.get("latlng") or [], hidden) if not h
        ]
        summary_polyline = polyline.encode(simplify(points)) if points else ""
        if IGNORE_BEFORE_SAVING:
            summary_polyline = filter_out(summary_polyline)
        self.map = activity_map(summary_polyline)
        self.start_latlng = start_point(*points[0]) if points else None

    def keep(self, stored):
        self.average_heartrate = stored.average_heartrate
        self.map = activity_map(stored.summary_polyline or "")


def run_strava_web_sync(jwt, full=False):
    client = login(jwt)
    generator = Generator(SQL_FILE)
    session = generator.session

    # same window as the API path: everything since a week before the newest
    # stored activity, so a few missed nights catch up on their own
    last_activity = session.query(func.max(Activity.start_date)).scalar()
    cutoff = None
    if last_activity and not full:
        cutoff = arrow.get(last_activity).shift(days=-7)

    print("Start syncing")
    fetched = 0
    failed = []
    for raw in iter_activities(client):
        if cutoff and arrow.get(raw["start_time"]) < cutoff:
            break
        fetched += 1
        try:
            activity = WebActivity(raw)
            stored = session.get(Activity, activity.id)
            if stored:
                # strava rate-limits the streams endpoint hard (a few dozen
                # calls, then 429 for over half an hour), so only new
                # activities fetch theirs; stored ones keep route and heart rate
                activity.keep(stored)
            else:
                streams = fetch_streams(client, activity.id)
                activity.add_streams(streams)
                write_streams(activity.id, streams)
                time.sleep(REQUEST_INTERVAL)
        except Exception as e:
            # not saved; it is still inside tomorrow's window and retried then
            print(f"\n::warning::failed to fetch activity {raw.get('id')}: {e}")
            failed.append(raw.get("id"))
            continue
        created = update_or_create_activity(session, activity)
        if created is None:
            failed.append(activity.id)
        else:
            sys.stdout.write("+" if created else ".")
            sys.stdout.flush()
    session.commit()
    print()
    report_cookies(client, jwt)

    if failed:
        print(
            f"\n::error::{len(failed)} of {fetched} strava activities failed "
            f"to save: {', '.join(map(str, failed))}"
        )
        if len(failed) == fetched:
            sys.exit(1)

    write_activities_json(generator)


def sync_bikes(jwt):
    """Walk the whole activity list and refresh only the bike of each stored
    activity: a bike picked on strava after the activity left the week the
    nightly sync reads again. Nothing else in data.db changes."""
    client = login(jwt)
    generator = Generator(SQL_FILE)
    session = generator.session
    changed = 0
    for raw in iter_activities(client):
        stored = session.get(Activity, int(raw["id"]))
        bike_id = bike_of(raw)
        if stored and stored.bike_id != bike_id:
            stored.bike_id = bike_id
            changed += 1
    session.commit()
    report_cookies(client, jwt)
    print(f"{changed} activities changed bike")
    write_activities_json(generator)


def sync_walks(jwt):
    """Walk the whole activity list and refresh only which of the two each
    stored walk and hike is: the sport changed on strava after the activity
    left the week the nightly sync reads again. Every other type stays as
    stored, also the rides retyped as e-bike rides in data.db only."""
    client = login(jwt)
    generator = Generator(SQL_FILE)
    session = generator.session
    changed = 0
    for raw in iter_activities(client):
        stored = session.get(Activity, int(raw["id"]))
        type = type_of(WebActivity(raw))
        if stored and stored.type in ON_FOOT and type in ON_FOOT:
            if stored.type != type:
                stored.type = type
                changed += 1
    session.commit()
    report_cookies(client, jwt)
    print(f"{changed} activities changed between walk and hike")
    write_activities_json(generator)


def backfill_streams(jwt):
    """Write the streams file of every stored activity that has none, newest
    first. Only those files change; data.db and activities.json stay as they
    are, so the daily sync's commits don't clash with this one's. Strava
    allows a few dozen streams a time, so this waits out each 429 and goes
    on: for ~600 activities, run it once on a computer left on overnight.
    Stopped halfway, a second run carries on where the first stopped."""
    client = login(jwt)
    session = Generator(SQL_FILE).session
    stored = session.query(Activity.activity_id).order_by(Activity.start_date.desc())
    missing = [
        activity_id
        for (activity_id,) in stored
        if not os.path.exists(streams_file(activity_id))
    ]
    print(f"{len(missing)} activities have no streams file")

    for done, activity_id in enumerate(missing, 1):
        dropped = 0
        while True:
            try:
                streams = fetch_streams(client, activity_id)
                break
            except Exception as e:
                status = http_status(e)
                if status == 404:
                    # deleted on strava since it was stored
                    streams = {}
                    break
                if status == 429:
                    wait = BACKFILL_WAIT
                    resume = arrow.now().shift(seconds=wait).format("HH:mm")
                    print(f"rate limited by strava, carrying on at {resume}")
                # requests' connection errors are OSErrors without a response:
                # a flaky network or proxy, worth half an hour of retries
                elif status is None and isinstance(e, OSError) and dropped < 30:
                    dropped += 1
                    wait = 60
                    print(f"network error ({e}), retrying in a minute")
                # anything else (an expired cookie, ...) would fail every
                # remaining activity too
                else:
                    raise
                time.sleep(wait)
        write_streams(activity_id, streams)
        print(f"{done}/{len(missing)} {activity_id}")
        time.sleep(REQUEST_INTERVAL)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "jwt", help="value of the _strava4_session (or strava_remember_token) cookie"
    )
    parser.add_argument(
        "--full",
        action="store_true",
        help="walk the whole activity list, not just the last week; undoes "
        "the edits made only in data.db (see the top of this file)",
    )
    parser.add_argument(
        "--backfill-streams",
        action="store_true",
        help="only fetch the streams of stored activities without a streams file",
    )
    parser.add_argument(
        "--bikes",
        action="store_true",
        help="only refresh the bike picked on strava for every stored activity",
    )
    parser.add_argument(
        "--walks",
        action="store_true",
        help="only refresh walk or hike, as picked on strava, for every stored "
        "walk and hike",
    )
    options = parser.parse_args()
    if options.backfill_streams:
        backfill_streams(options.jwt)
    elif options.bikes:
        sync_bikes(options.jwt)
    elif options.walks:
        sync_walks(options.jwt)
    else:
        run_strava_web_sync(options.jwt, full=options.full)

# /// script
# requires-python = ">=3.12"
# ///
"""Fetches what the demo data is made from, into scripts/demo/cache/ (kept
in the repo, so generate.py runs without the network):

- routes/<key>.json: each route of plan.py along real roads and paths, from
  BRouter's public server (brouter.de; OpenStreetMap's ways, with heights),
  as [lat, lon, metres] points;
- geocode.json: the coordinates of the names plan.py's routes go through,
  and the address at each route's start, from OpenStreetMap's Nominatim (as
  the sync asks it for each activity's).

    uv run --script scripts/demo/fetch.py [key ...]

Only what the cache lacks is fetched, a request a second; with keys, those
routes again.
"""

import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import plan  # noqa: E402

CACHE = Path(__file__).parent / "cache"
ROUTES = CACHE / "routes"
GEOCODE = CACHE / "geocode.json"
UA = "tracks-demo/1.0"
_last = 0.0


def get(url, timeout=120):
    global _last
    wait = 1.1 - (time.time() - _last)
    if wait > 0:
        time.sleep(wait)
    request = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.read().decode()
    except urllib.error.HTTPError as error:
        raise RuntimeError(
            f"{error.code} {error.read().decode()[:200].strip()}"
        ) from None
    finally:
        _last = time.time()


def load(path, default):
    return json.loads(path.read_text()) if path.exists() else default


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(
            data,
            ensure_ascii=False,
            indent=None if "points" in data else 1,
            separators=(",", ":") if "points" in data else None,
        )
        + "\n"
    )


def forward(geo, name):
    """[lat, lon] of a name, as OpenStreetMap has it."""
    key = f"q:{name}"
    if key not in geo:
        url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
            {"q": name, "format": "jsonv2", "limit": 1, "accept-language": "zh-CN"}
        )
        found = json.loads(get(url))
        if not found:
            raise SystemExit(f"no place called {name}")
        geo[key] = [round(float(found[0]["lat"]), 5), round(float(found[0]["lon"]), 5)]
        save(GEOCODE, geo)
    return geo[key]


def reverse(geo, lat, lon):
    """The address of a point, in Chinese, as the sync stores it."""
    key = f"r:{lat:.4f},{lon:.4f}"
    if key not in geo:
        url = "https://nominatim.openstreetmap.org/reverse?" + urllib.parse.urlencode(
            {"lat": lat, "lon": lon, "format": "jsonv2", "accept-language": "zh-CN"}
        )
        geo[key] = json.loads(get(url)).get("display_name", "")
        save(GEOCODE, geo)
    return geo[key]


def point(geo, at):
    return forward(geo, at) if isinstance(at, str) else list(at)


def route(geo, key, spec):
    points = [point(geo, at) for at in spec["via"]]
    lonlats = "|".join(f"{lon},{lat}" for lat, lon in points)
    url = (
        "https://brouter.de/brouter?"
        f"lonlats={lonlats}&profile={spec['profile']}&alternativeidx=0&format=geojson"
    )
    feature = json.loads(get(url))["features"][0]
    track, height = [], None
    for lon, lat, *rest in feature["geometry"]["coordinates"]:
        # a point the height model lacks (over water) takes the last height
        height = rest[0] if rest else height
        track.append([round(lat, 6), round(lon, 6), height])
    first = next((h for _, _, h in track if h is not None), 0.0)
    track = [[lat, lon, round(first if h is None else h, 1)] for lat, lon, h in track]
    save(ROUTES / f"{key}.json", {"points": track})
    return track


def main():
    geo = load(GEOCODE, {})
    again = set(sys.argv[1:])
    failed = False
    for key, spec in plan.ROUTES.items():
        path = ROUTES / f"{key}.json"
        if path.exists() and key not in again:
            track = load(path, {})["points"]
        else:
            try:
                track = route(geo, key, spec)
            except Exception as error:  # a waypoint off the map, a timeout
                print(f"{key}: {error}")
                failed = True
                continue
        reverse(geo, track[0][0], track[0][1])
    if failed:
        raise SystemExit(1)
    # what the plan no longer asks for goes
    for path in ROUTES.glob("*.json"):
        if path.stem not in plan.ROUTES:
            path.unlink()
    used = {
        f"q:{at}"
        for spec in plan.ROUTES.values()
        for at in spec["via"]
        if isinstance(at, str)
    }
    for key in plan.ROUTES:
        lat, lon, _ = load(ROUTES / f"{key}.json", {})["points"][0]
        used.add(f"r:{lat:.4f},{lon:.4f}")
    save(GEOCODE, {key: value for key, value in geo.items() if key in used})


if __name__ == "__main__":
    main()

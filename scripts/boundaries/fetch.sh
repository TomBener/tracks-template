#!/usr/bin/env bash
# Fetches what build.mjs reads, into $BOUNDARIES_WORK (default .boundaries/
# in the repo; about 3 GB):
# - OpenStreetMap's China and Taiwan, Geofabrik's extracts, cut down with
#   osmium to the administrative boundaries: their outlines (areas), their
#   ways (lines) and the relations' members;
# - the relations whose ways run beyond those extracts, and Arunachal
#   Pradesh (for 藏南's edges with Bhutan and Myanmar), whole, from the
#   OpenStreetMap API (missing.mjs);
# - DataV's China, 西藏 and 新疆, for China's own line on the disputed
#   stretches of the border;
# - the date of the OpenStreetMap data, which starts the tiles' version;
# - the world's borders, and the countries the maps light, from Overture's
#   latest release (world.py fetch; about 5 minutes).
#
#   scripts/boundaries/fetch.sh
#
# Needs curl, node, osmium (brew install osmium-tool) and uv.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
WORK=${BOUNDARIES_WORK:-$ROOT/.boundaries}
OSM=$WORK/osm
DATAV=$WORK/datav
mkdir -p "$OSM" "$DATAV"
UA='tracks-boundaries/1.0'

for src in china taiwan; do
  curl -fsSL --retry 3 -A "$UA" -o "$OSM/$src.osm.pbf" \
    "https://download.geofabrik.de/asia/$src-latest.osm.pbf"
  osmium tags-filter "$OSM/$src.osm.pbf" r/boundary=administrative \
    -o "$OSM/$src-admin.pbf" --overwrite
  osmium tags-filter "$OSM/$src-admin.pbf" r/admin_level=2,3,4,5 \
    -o "$OSM/$src-26.pbf" --overwrite
  osmium export "$OSM/$src-26.pbf" -a type,id --geometry-types=polygon \
    -f geojsonseq -o "$OSM/$src-areas.geojsonseq" --overwrite
  osmium export "$OSM/$src-26.pbf" -n -a type,id --geometry-types=linestring \
    -f geojsonseq -o "$OSM/$src-ways.geojsonseq" --overwrite
  osmium cat "$OSM/$src-26.pbf" -t relation -f opl \
    -o "$OSM/$src-rels.opl" --overwrite
done
osmium fileinfo -g header.option.osmosis_replication_timestamp \
  "$OSM/china.osm.pbf" | cut -c1-10 > "$OSM/date.txt"

node "$ROOT/scripts/boundaries/missing.mjs" > "$OSM/missing.txt"
rm -rf "$OSM/missing" && mkdir "$OSM/missing"
while read -r id; do
  curl -fsSL --retry 3 -A "$UA" -o "$OSM/missing/$id.osm" \
    "https://api.openstreetmap.org/api/0.6/relation/$id/full"
  osmium sort "$OSM/missing/$id.osm" -o "$OSM/missing/$id.pbf" --overwrite
  sleep 1
done < "$OSM/missing.txt"
osmium merge "$OSM"/missing/*.pbf -o "$OSM/missing.pbf" --overwrite
osmium export "$OSM/missing.pbf" -a type,id --geometry-types=polygon \
  -f geojsonseq -o "$OSM/missing-areas.geojsonseq" --overwrite
osmium export "$OSM/missing.pbf" -n -a type,id --geometry-types=linestring \
  -f geojsonseq -o "$OSM/missing-ways.geojsonseq" --overwrite
osmium cat "$OSM/missing.pbf" -t relation -f opl \
  -o "$OSM/missing-rels.opl" --overwrite

for code in 100000 540000 650000; do
  curl -fsSL --retry 3 -A "$UA" -o "$DATAV/${code}_full.json" \
    "https://geo.datav.aliyun.com/areas_v3/bound/${code}_full.json"
done
echo "OpenStreetMap of $(cat "$OSM/date.txt"); $(wc -l < "$OSM/missing.txt" | tr -d ' ') relations fetched whole"

mkdir -p "$WORK/overture"
node "$ROOT/scripts/boundaries/countries.mjs" >"$WORK/overture/countries.txt"
uv run --script "$ROOT/scripts/boundaries/world.py" fetch

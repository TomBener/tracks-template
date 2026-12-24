#!/usr/bin/env bash
# Cuts build.mjs's regions and lines, and world.py's countries, states and
# borders (in the same two layers), into vector tiles, one PMTiles file:
# zooms 0–12 (closer in, the maps enlarge zoom 12's); neighbours' shared
# edges simplified alike, so lit shapes meet without gaps; no small shape
# dropped (islands); coarser tiles far out.
#
#   scripts/boundaries/tiles.sh    # → $BOUNDARIES_WORK/out/china.pmtiles
#
# Needs tippecanoe (brew install tippecanoe).
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT=${BOUNDARIES_WORK:-$ROOT/.boundaries}/out
tippecanoe -q -P -o "$OUT/china.pmtiles" --force -Z0 -z12 \
  --detect-shared-borders --no-tiny-polygon-reduction --low-detail=10 \
  -L "regions:$OUT/regions.geojsonseq" -L "lines:$OUT/lines.geojsonseq" \
  -L "regions:$OUT/countries.geojsonseq" -L "regions:$OUT/states.geojsonseq" \
  -L "lines:$OUT/world-lines.geojsonseq"
ls -l "$OUT/china.pmtiles"

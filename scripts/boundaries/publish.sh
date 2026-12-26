#!/usr/bin/env bash
# Puts a build of the boundary tiles on line and the site onto it:
#
# 0. scans it (scan.py): where a lit edge and its border part, it stops
#    before anything is uploaded;
# 1. uploads $BOUNDARIES_WORK/out/china.pmtiles to R2 (the bucket
#    tracks-boundaries) as china/<version>.pmtiles, version being the
#    OpenStreetMap data's date and the start of the file's SHA-256, so that
#    every build has addresses of its own (a version's tiles are cached for
#    a year);
# 2. asks the Worker (workers/boundaries) for a tile of it, and unzips it;
# 3. only then copies what the site reads into the repo, all together:
#    src/static/boundaries/units.json, zone.json, countries.json,
#    states.json and tiles.json (the version), and report.json, which
#    the next build is checked against (check.mjs);
# 4. deletes the other builds from R2 but one: the one the site was on
#    (tiles.json before this run), which serves it until the new site is
#    deployed, or the latest other when this build is that one again.
#    The build the site on GitHub is on stays too (origin/main's
#    tiles.json, fetched first: a run elsewhere may have moved it on). Off
#    main, or without that, nothing is deleted; a failed delete only warns.
#
#   scripts/boundaries/publish.sh
#
# Uploads with the AWS CLI when R2_ENDPOINT is set (the GitHub workflow,
# with AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY an R2 token's), else with
# rclone's remote r2:.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
WORK=${BOUNDARIES_WORK:-$ROOT/.boundaries}
OUT=$WORK/out
BUCKET=tracks-boundaries
# the address of the tiles' Worker (workers/boundaries/cloudflare.config.ts
# names its domain): the one the site's tiles.json has now
HOST=$(sed -n 's|.*"tiles": "\(https://[^/"]*\)/.*|\1|p' "$ROOT/src/static/boundaries/tiles.json")
if [ -z "$HOST" ]; then
  echo "no address of the tiles' Worker in src/static/boundaries/tiles.json (\"tiles\": \"https://<its domain>/...\")" >&2
  exit 1
fi

uv run --script "$ROOT/scripts/boundaries/scan.py"

DATE=$(cat "$WORK/osm/date.txt")
HASH=$(shasum -a 256 "$OUT/china.pmtiles" | cut -c1-8)
VERSION=$DATE-$HASH
KEY=china/$VERSION.pmtiles

if [ -n "${R2_ENDPOINT:-}" ]; then
  aws s3 cp "$OUT/china.pmtiles" "s3://$BUCKET/$KEY" --endpoint-url "$R2_ENDPOINT" --only-show-errors
else
  rclone copyto "$OUT/china.pmtiles" "r2:$BUCKET/$KEY"
fi

# a tile over China at zoom 4, unzipped as a browser does: the first time
# the Worker serves it, as every tile of a new version, not from its cache
if ! status=$(curl -s --compressed -o /dev/null -w '%{http_code}' "$HOST/$VERSION/4/12/6.pbf") ||
  [ "$status" != 200 ]; then
  echo "the Worker's tile of $VERSION doesn't come through (${status:-no answer}): the site stays on its tiles" >&2
  exit 1
fi

# the version in tiles.json: the site's before this run
version_in() { sed -n 's/.*"version": "\(.*\)".*/\1/p'; }
BEFORE=$(version_in <"$ROOT/src/static/boundaries/tiles.json" 2>/dev/null) || BEFORE=

cp "$OUT/units.json" "$OUT/zone.json" "$OUT/countries.json" "$OUT/states.json" \
  "$ROOT/src/static/boundaries/"
cp "$OUT/report.json" "$ROOT/src/static/boundaries/report.json"
cat >"$ROOT/src/static/boundaries/tiles.json" <<EOF
{
  "version": "$VERSION",
  "tiles": "$HOST/$VERSION/{z}/{x}/{y}.pbf",
  "maxzoom": 12
}
EOF
echo "published $VERSION"

# step 4: the builds in R2, by upload time
builds() {
  if [ -n "${R2_ENDPOINT:-}" ]; then
    aws s3api list-objects-v2 --bucket "$BUCKET" --prefix china/ \
      --endpoint-url "$R2_ENDPOINT" --query 'Contents[].[LastModified, Key]' \
      --output text
  else
    rclone lsf --use-server-modtime --format tp --separator $'\t' "r2:$BUCKET/china/"
  fi | versions
}
# upload times and keys, tab-separated, to the versions, oldest first
versions() {
  sort | awk -F '\t' '{ sub(/^china\//, "", $2) }
    $2 ~ /^[^\/]+\.pmtiles$/ { sub(/\.pmtiles$/, "", $2); print $2 }'
}
# of those, the ones to delete: all but the ones to keep ($1), or but two
# if that's fewer, the latest
stale() {
  awk -v keep="$1" '
    BEGIN { n = split(keep, k, " "); for (i = 1; i <= n; i++) kept[k[i]] = 1 }
    { all[NR] = $0; if ($0 in kept) count++ }
    END {
      for (i = NR; i >= 1; i--)
        if (!(all[i] in kept) && count++ >= 2) print all[i]
    }'
}
remove() {
  if [ -n "${R2_ENDPOINT:-}" ]; then
    aws s3 rm "s3://$BUCKET/china/$1.pmtiles" --endpoint-url "$R2_ENDPOINT" --only-show-errors
  else
    rclone deletefile "r2:$BUCKET/china/$1.pmtiles"
  fi
}

branch=$(git -C "$ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null) || branch=
github=
if [ "$branch" = main ] && git -C "$ROOT" fetch -q origin main 2>/dev/null; then
  github=$(git -C "$ROOT" show origin/main:src/static/boundaries/tiles.json 2>/dev/null | version_in) || github=
fi
if [ -z "$github" ]; then
  echo "not on main, or no build of the site on GitHub to keep: none deleted" >&2
elif listing=$(builds); then
  for old in $(printf '%s\n' "$listing" | stale "$VERSION $BEFORE $github"); do
    if remove "$old"; then echo "deleted $old"; else echo "could not delete $old" >&2; fi
  done
else
  echo "could not list the builds in R2: none deleted" >&2
fi

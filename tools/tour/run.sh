#!/bin/sh
# Takes the pictures and the recordings of the tour (frontend/tour/, served
# at /tour/), from the site itself: it runs a backend on a database of its
# own with a demo account (demo.py), the website's and the mobile app's dev
# servers, drives them in a headless Chromium (shoot.mjs, record.mjs) and
# puts the results, as WebP and MP4, in frontend/public/tour/.
#
#   tools/tour/run.sh                  everything
#   tools/tour/run.sh editor focus     only these jobs (of either script)
#
# Run it again when the site's look changes. Needs the backend's virtualenv
# (backend/.venv), the two apps' node_modules, Chromium (CHROMIUM, default
# /usr/bin/chromium), ffmpeg and ImageMagick. It asks nothing of Lichess:
# the Explorer's figures in the pictures are those the backend ships
# (backend/app/data/explorer-seed.json), and Stockfish runs in the browser.
#
# Its ports (8011, 5183, 5184) and its files (TOUR_STATE, default
# $TMPDIR/lirep-tour) are its own: a site being worked on is left alone.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
here=$root/tools/tour
state=${TOUR_STATE:-${TMPDIR:-/tmp}/lirep-tour}
dest=$root/frontend/public/tour
api=http://127.0.0.1:8011
export TOUR_SITE=http://127.0.0.1:5183 TOUR_APP=http://127.0.0.1:5184 TOUR_OUT="$state/out"
mkdir -p "$TOUR_OUT" "$dest"

# The demo account, made afresh: the pictures start from the same figures.
export LIREP_DB_PATH="$state/tour.db" SESSION_SECRET=tour SESSION_HTTPS_ONLY=0
rm -f "${LIREP_DB_PATH:?}" "${LIREP_DB_PATH:?}-wal" "${LIREP_DB_PATH:?}-shm"
cd "$root/backend"
TOUR_COOKIE=$(.venv/bin/python "$here/demo.py")
export TOUR_COOKIE

# The three servers, each started again should something stop it.
keep() {  # $1: its log; the rest: the command
  log=$1
  shift
  (
    trap 'kill $child 2>/dev/null; exit' TERM
    while :; do
      "$@" >> "$log" 2>&1 &
      child=$!
      wait $child || true
      sleep 0.3
    done
  ) &
}
keep "$state/backend.log" .venv/bin/python -m uvicorn app.main:app --port 8011
backend=$!
cd "$root/frontend"
LIREP_BACKEND=$api keep "$state/website.log" node node_modules/vite/bin/vite.js --port 5183 --strictPort
website=$!
cd "$root/mobile"
LIREP_BACKEND=$api LIREP_WEBSITE=$TOUR_SITE keep "$state/app.log" node node_modules/vite/bin/vite.js --port 5184 --strictPort
app=$!
trap 'kill $backend $website $app 2>/dev/null' EXIT
for _ in $(seq 80); do
  if curl -s -o /dev/null "$TOUR_SITE/about.html" && curl -s -o /dev/null "$api/api/me" && curl -s -o /dev/null "$TOUR_APP/m/"; then
    break
  fi
  sleep 0.25
done

cd "$here"
find "$TOUR_OUT" -maxdepth 1 -type f \( -name '*.png' -o -name '*.mp4' \) -delete
failed=0
node shoot.mjs "$@" || failed=1
node record.mjs "$@" || failed=1

# Into the site: each picture as WebP, no wider than it is shown at twice
# over (a phone's screen, a background's page, a recording's first frame
# are shown smaller); each recording as it is.
for picture in "$TOUR_OUT"/*.png; do
  [ -e "$picture" ] || continue
  name=$(basename "$picture" .png)
  case $name in
    m-*) width=600 ;;
    bg-*|*-poster|focus-practice|focus-bullet) width=1280 ;;
    *) width=1920 ;;
  esac
  magick "$picture" -resize "${width}x>" -quality 82 -define webp:method=6 "$dest/$name.webp"
done
for recording in "$TOUR_OUT"/*.mp4; do
  [ -e "$recording" ] || continue
  cp "$recording" "$dest/"
done
du -sh "$dest"
exit $failed

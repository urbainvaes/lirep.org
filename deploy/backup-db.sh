#!/usr/bin/env sh
# Copy the database to a dated, compressed file, safely while the app runs,
# and drop the oldest copies:
#   <state-dir>/backups/lirep-YYYY-MM-DD.db.gz   (a second run the same day
#   replaces that day's copy)
#
# The database is in write-ahead mode (see backend/app/store/schema.py): its
# pages are spread over lirep.db and lirep.db-wal, so a plain cp can miss the
# latest writes or catch a half-written state. SQLite's own backup can't.
#
# Usage: deploy/backup-db.sh [state-dir]
#   LIREP_DB_PATH       the database, if not <state-dir>/lirep.db
#   LIREP_BACKUP_DIR    where the copies go, if not <state-dir>/backups
#   LIREP_BACKUP_KEEP   how many copies to keep (default 14)
# Meant for cron on the server, e.g. every night at 4:15:
#   15 4 * * * $HOME/lirep/deploy/backup-db.sh >> $HOME/.local/share/lirep/logs/backup.log 2>&1
# The copies are on the same disk as the database: fetch them elsewhere now
# and then (rsync, from another machine) to survive losing the server.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
config="$root/deploy/deploy.env"
if [ -r "$config" ]; then
  . "$config"
fi
state=${1:-${LIREP_STATE_DIR:-${LIREP_DEPLOY_STATE_DIR:-}}}
if [ -z "$state" ]; then
  echo "Set LIREP_STATE_DIR or pass a state directory as the first argument." >&2
  exit 2
fi
case "$state" in
  /*) ;;
  *) state="$HOME/$state" ;;
esac
db=${LIREP_DB_PATH:-$state/lirep.db}
dest=${LIREP_BACKUP_DIR:-$state/backups}
keep=${LIREP_BACKUP_KEEP:-14}
if [ ! -f "$db" ]; then
  echo "No database at $db" >&2
  exit 1
fi

# sqlite3 from the PATH, else from Guix, as the rest of the deployment.
if command -v sqlite3 >/dev/null 2>&1; then
  sqlite() { sqlite3 "$@"; }
else
  sqlite() { guix shell sqlite -- sqlite3 "$@"; }
fi

mkdir -p "$dest"
copy="$dest/lirep-$(date +%F).db"
rm -f "$copy"
sqlite "$db" ".timeout 10000" ".backup '$copy'"
check=$(sqlite "$copy" "PRAGMA integrity_check")
if [ "$check" != ok ]; then
  echo "The copy $copy fails SQLite's integrity check: $check" >&2
  exit 1
fi
gzip -f "$copy"

# The newest $keep stay (their names sort by date).
ls -1 "$dest"/lirep-*.db.gz | sort -r | tail -n +$((keep + 1)) | while read -r old; do
  rm -f "$old"
done
echo "$(date '+%F %T') backed up $db to $copy.gz ($(du -h "$copy.gz" | cut -f1))"

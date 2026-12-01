#!/bin/sh
# Nightly logical backup of the RD-Sun database (run by the `backup` service in docker-compose).
# Produces compressed, timestamped dumps in ./backups and prunes old ones.
# Copy ./backups off-server (S3/R2/Drive) — a backup on the same disk is not a backup.
set -eu
STAMP=$(date +%Y%m%d-%H%M%S)
FILE="/backups/rdsun-${STAMP}.dump"
echo "[backup] dumping ${PGDATABASE} → ${FILE}"
pg_dump --format=custom --compress=9 --no-owner --file="${FILE}.partial"
mv "${FILE}.partial" "${FILE}"
# Verify the archive is readable before pruning anything.
pg_restore --list "${FILE}" > /dev/null
find /backups -name 'rdsun-*.dump' -mtime +"${BACKUP_KEEP_DAYS:-14}" -delete
echo "[backup] ok ($(du -h "${FILE}" | cut -f1))"

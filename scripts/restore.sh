#!/bin/sh
# Restore a backup into the running postgres container.
#   ./scripts/restore.sh backups/rdsun-20261130-030000.dump
# DANGER: replaces the current database contents. Stop the api service first:
#   docker compose stop api web
set -eu
[ $# -eq 1 ] || { echo "usage: $0 <dump-file>"; exit 1; }
echo "This will REPLACE the database with $1. Type 'restore' to continue:"
read -r answer
[ "$answer" = "restore" ] || { echo "aborted"; exit 1; }
docker compose cp "$1" postgres:/tmp/restore.dump
docker compose exec -T postgres sh -c 'pg_restore --clean --if-exists --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB" /tmp/restore.dump && rm /tmp/restore.dump'
echo "Restored. Start the apps again: docker compose start api web"

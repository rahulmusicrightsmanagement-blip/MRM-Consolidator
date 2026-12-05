#!/bin/sh
# Prepare the data volume, then start the server.
set -e
# The version this image was built from – the first line of "docker compose logs"
echo "MRM-Consolidator v$(cat /app/VERSION 2>/dev/null || echo '?') starting"
mkdir -p "$MRM_DATA_DIR/media"
# ./backend/media is bind-mounted here; if Docker created it, it belongs to root and every upload fails with HTTP 500.
if [ ! -w "$MRM_DATA_DIR/media" ]; then
  echo "WARNING: $MRM_DATA_DIR/media is not writable by uid $(id -u) - uploads will fail (HTTP 500)." >&2
  echo "  Fix: docker compose exec -u root mrm chown mrm:mrm $MRM_DATA_DIR/media" >&2
fi

# No secret key given? Create one once and keep it in the data volume so logins survive restarts.
if [ -z "$MRM_SECRET_KEY" ]; then
  key_file="$MRM_DATA_DIR/.secret_key"
  [ -s "$key_file" ] || python -c "import secrets; print(secrets.token_urlsafe(50))" > "$key_file"
  MRM_SECRET_KEY="$(cat "$key_file")"
  export MRM_SECRET_KEY
fi

# v2.5.8: a database that does not answer within MRM_DB_CONNECT_TIMEOUT (busy server) no longer stops the start at
# once – try again for up to MRM_DB_WAIT seconds (default 300) before giving up.
waited=0
until python manage.py migrate --noinput -v 0; do
  if [ "$waited" -ge "${MRM_DB_WAIT:-300}" ]; then
    echo "The database did not answer for ${waited}s – giving up (check MRM_DATABASE_URL and the database server)." >&2
    exit 1
  fi
  echo "migrate failed – trying again in 15 s (waited ${waited}s of ${MRM_DB_WAIT:-300}s)" >&2
  sleep 15
  waited=$((waited + 15))
done
# Creates the super admin from MRM_SUPER_ADMIN_PASSWORD the first time (no-op afterwards).
python manage.py superadmin --no-input
# Uploads that did not reach Google Drive last time (if Drive is set up); never blocks the start.
python manage.py drive_setup --sync || echo "Google Drive sync failed – it is retried on the next start."
exec "$@"

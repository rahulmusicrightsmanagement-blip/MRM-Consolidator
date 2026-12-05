#!/usr/bin/env bash
# Update the Docker app on the server to the latest code and prove the new version is the one running.
#   scripts/deploy.sh             git pull, rebuild, restart, check
#   scripts/deploy.sh --no-pull   the code on disk as it is (copied by hand, or already pulled)
# A failed pull or build, or an app that does not come up, ends with an error and the logs – the old version is no
# longer left running unnoticed.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "${1:-}" != "--no-pull" ]; then
  git pull --ff-only   # stops when the server's copy has local edits or has gone its own way
fi
want="$(cat VERSION)"
echo "Building and starting MRM-Consolidator v$want …"
docker compose up -d --build
id="$(docker compose ps -q mrm)"
# migrate and the Google Drive sync run before the server starts: wait for the health check (up to 5 minutes)
state=starting
for _ in $(seq 1 60); do
  state="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo missing)"
  case "$state" in healthy|unhealthy|exited|dead|missing) break ;; esac
  sleep 5
done
got="$(docker exec "$id" cat /app/VERSION 2>/dev/null || echo '?')"
if [ "$state" = healthy ] && [ "$got" = "$want" ]; then
  echo "OK: MRM-Consolidator v$got is running (reload the page with Ctrl+Shift+R to see it)."
  exit 0
fi
echo "Deploy FAILED: the code is v$want, the app running is v$got (container: $state). Last log lines:" >&2
docker compose logs --tail 40 mrm >&2 || true
exit 1

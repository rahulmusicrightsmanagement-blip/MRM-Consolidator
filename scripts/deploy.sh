#!/usr/bin/env bash
# Update the Docker app on the server to the latest code and prove the new version is the one running.
#   scripts/deploy.sh             git pull, rebuild, restart, check
#   scripts/deploy.sh --no-pull   the code on disk as it is (copied by hand, or already pulled)
# A failed pull or build, or an app that does not come up, ends with an error and the logs – the old version is no
# longer left running unnoticed.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "${1:-}" != "--no-pull" ]; then
  # v2.5.8: say which branch of which repository is pulled – a copy on another branch or fork never gets main's updates
  branch="$(git rev-parse --abbrev-ref HEAD)"
  upstream="$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null || echo 'none')"
  echo "Pulling: branch $branch, tracking $upstream ($(git remote get-url "${upstream%%/*}" 2>/dev/null || echo 'no remote'))"
  [ "$branch" = main ] || echo "WARNING: this copy is on branch '$branch', not main – the merged pull requests are on main." >&2
  if [ "$upstream" = none ]; then
    echo "Deploy FAILED: branch $branch follows no remote branch. Fix once: git branch -u origin/main" >&2
    exit 1
  fi
  # fetch + fast-forward (not "git pull": a pull.rebase setting refuses any copy with an edited file)
  git fetch --prune "${upstream%%/*}"
  if ! git merge --ff-only "$upstream"; then
    echo "Deploy FAILED: this copy cannot move to $upstream – local edits in the files below, or commits of its own:" >&2
    git status --short --untracked-files=no >&2
    git log --oneline "$upstream..HEAD" >&2
    echo "  Throw the edits away: git checkout -- <file>   (or keep them: git stash), then run this script again." >&2
    exit 1
  fi
  git log -1 --format='Now at %h %s (%cr)'
fi
want="$(cat VERSION)"
echo "Building and starting MRM-Consolidator v$want …"
if ! docker compose up -d --build; then
  # v2.5.8: a failed build leaves the running container as it was – the site stays on the old version
  echo "Deploy FAILED: the build of v$want did not finish, so the old version is still the one running." >&2
  echo "  Out of memory? The build needs about 1 GB free (npm ci, tsc, vite, pip). Free now:" >&2
  free -m >&2 || true
  exit 1
fi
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

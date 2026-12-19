#!/bin/sh
# Updates Pier Server from its GitHub releases. Run it on the server, from the Pier Server folder.
#
#   scripts/self-update.sh                  install the newest version on your channel
#   scripts/self-update.sh --auto           for cron: install only when Pier says so (see README)
#   scripts/self-update.sh --channel beta   use this channel this time (public or beta)
#   scripts/self-update.sh --version 1.2.3  install exactly this version (also to go back to one)
#   scripts/self-update.sh --rollback       put back the copy from before the last update
#   scripts/self-update.sh --dry-run        say what would happen and change nothing
#   scripts/self-update.sh --force          also run in a git checkout (it overwrites changed files)
#
# The channel, "install by itself" and the Install button live in Pier, on the Pier Server page.
# Your data, .env and docker-compose.override.yml are never touched. The folder from before is kept
# next to this one as <folder>.previous, and the Docker image as harbor-server:previous.
set -eu

REPO=dynnx/pier-server
SERVICE=harbor
IMAGE=${HARBOR_IMAGE:-harbor-server}

# Run from a copy, because this file is replaced halfway through.
if [ -z "${HARBOR_UPDATE_COPY:-}" ]; then
  here=$(cd "$(dirname "$0")/.." && pwd)
  copy=$(mktemp "${TMPDIR:-/tmp}/harbor-update.XXXXXX")
  cp "$0" "$copy"
  HARBOR_UPDATE_COPY=$copy HARBOR_UPDATE_DIR=$here exec sh "$copy" "$@"
fi
dir=$HARBOR_UPDATE_DIR
prev="$dir.previous"
lock="$dir/.update-lock"
work=""
locked=""

auto="" dry="" force="" rollback="" channel="" version=""
while [ $# -gt 0 ]; do
  case $1 in
    --auto) auto=1 ;;
    --dry-run) dry=1 ;;
    --force) force=1 ;;
    --rollback) rollback=1 ;;
    --channel) channel=${2:-}; shift ;;
    --version) version=${2:-}; shift ;;
    -h|--help) sed -n '2,14p' "$HARBOR_UPDATE_COPY" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1 (try --help)" >&2; exit 2 ;;
  esac
  shift
done
case $channel in ""|public|beta) ;; *) echo "The channel is public or beta." >&2; exit 2 ;; esac
if [ -n "$version" ] && ! printf '%s\n' "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-beta\.[0-9]+)?$'; then
  echo "\"$version\" is not a version like 1.2.3 or 1.2.3-beta.4." >&2
  exit 2
fi

if [ -n "$auto" ] && [ -z "$dry" ]; then
  log="$dir/update.log"
  # Keeps the log small.
  if [ -f "$log" ] && [ "$(wc -c <"$log")" -gt 1000000 ]; then tail -n 2000 "$log" >"$log.tmp" && mv "$log.tmp" "$log"; fi
  exec >>"$log" 2>&1
  echo "--- $(date '+%Y-%m-%d %H:%M:%S')"
fi

say() { printf '%s\n' "$*"; }
die() { say "$*" >&2; exit 1; }
cleanup() {
  [ -n "$work" ] && rm -rf "$work"
  [ -n "$locked" ] && rmdir "$lock" 2>/dev/null
  rm -f "$HARBOR_UPDATE_COPY"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
run() {
  if [ -n "$dry" ]; then say "  would run: $*"; else "$@"; fi
}

cd "$dir"
[ -f package.json ] && [ -f src/update-cli.js ] || die "Run this from the Pier Server folder (scripts/self-update.sh)."
version_of() { sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$1/package.json" | head -n 1; }
current=$(version_of "$dir")

# The token can come from the environment or from .env, like Docker reads it. It is never printed.
token=${HARBOR_UPDATE_TOKEN:-}
if [ -z "$token" ] && [ -f .env ]; then
  token=$(sed -n 's/^HARBOR_UPDATE_TOKEN=//p' .env | tail -n 1 | tr -d '\r' | sed 's/^"\(.*\)"$/\1/; s/^'"'"'\(.*\)'"'"'$/\1/')
fi

docker=""
if [ "${HARBOR_UPDATE_DOCKER:-}" != 0 ] && [ -f docker-compose.yml ] && command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  docker=1
fi

# Puts the folder (and image) from before the last update back.
restore() {
  [ -d "$prev" ] || die "There is no earlier copy to go back to ($prev)."
  say "Going back to $(cat "$prev/.harbor-previous-version" 2>/dev/null || echo 'the earlier copy')."
  if [ -n "${1:-}" ]; then
    # Files the failed release added that the old one did not have.
    for entry in "$1"/* "$1"/.[!.]*; do
      [ -e "$entry" ] || continue
      name=$(basename "$entry")
      keep "$name" && continue
      [ -e "$prev/$name" ] || run rm -rf "$dir/$name"
    done
  fi
  for entry in "$prev"/* "$prev"/.[!.]*; do
    [ -e "$entry" ] || continue
    name=$(basename "$entry")
    keep "$name" && continue
    [ "$name" = .harbor-previous-version ] && continue
    run rm -rf "$dir/$name"
    run cp -R "$entry" "$dir/$name"
  done
  if [ -n "$docker" ]; then
    if docker image inspect "$IMAGE:previous" >/dev/null 2>&1; then
      run docker tag "$IMAGE:previous" "$IMAGE:latest"
      run docker compose up -d --no-build
    else
      run docker compose up -d --build
    fi
  else
    say "Start Pier Server again (start.sh or start.cmd)."
  fi
}

# Never copied over: your data, settings and Docker changes.
keep() {
  case $1 in .env|data|node_modules|docker-compose.override.yml|.git|.update-lock|update.log|.harbor-previous-version) return 0 ;; esac
  return 1
}

take_lock() {
  [ -n "$dry" ] && return 0
  if [ -d "$lock" ] && [ -n "$(find "$lock" -maxdepth 0 -mmin +60 2>/dev/null)" ]; then rmdir "$lock" 2>/dev/null || true; fi
  mkdir "$lock" 2>/dev/null || die "Another update is running. If not, delete $lock."
  locked=1
}

if [ -n "$rollback" ]; then
  take_lock
  restore ""
  exit 0
fi

# Ask Pier what to install: inside the container with Docker, so it sees the saved channel.
set -- status
[ -n "$channel" ] && set -- "$@" --channel "$channel"
[ -n "$version" ] && set -- "$@" --version "$version"
if [ -n "$docker" ] && [ -n "$(docker compose ps -q "$SERVICE" 2>/dev/null)" ]; then
  answer=$(docker compose exec -T "$SERVICE" node src/update-cli.js "$@" 2>&1 || true)
elif [ -n "$docker" ]; then
  answer=$(docker compose run --rm --no-deps -T "$SERVICE" node src/update-cli.js "$@" 2>&1 || true)
elif command -v node >/dev/null 2>&1; then
  answer=$(HARBOR_UPDATE_TOKEN=$token node src/update-cli.js "$@" 2>&1 || true)
else
  die "Neither Docker nor Node.js was found, so Pier can't be asked about updates."
fi
field() { printf '%s\n' "$answer" | sed -n "s/^HARBOR_$1=//p" | head -n 1; }
error=$(field ERROR)
[ -z "$error" ] || die "No update: $error"
[ -n "$(field CURRENT)" ] || die "Pier did not answer: $answer"
tag=$(field TAG)
latest=$(field LATEST)
if [ -n "$auto" ]; then go=$(field INSTALL); else go=$(field AVAILABLE); fi
if [ "$go" != 1 ]; then
  if [ "$(field AVAILABLE)" = 1 ]; then
    say "$latest is out ($(field CHANNEL)), but installing by itself is off. Press Install on the Pier Server page, or run this without --auto."
  else
    say "Pier Server $current is up to date ($(field CHANNEL))."
  fi
  exit 0
fi
printf '%s\n' "$tag" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+(-beta\.[0-9]+)?$' || die "Pier named a release that does not look right: $tag"

if [ -d .git ] && [ -z "$force" ]; then
  die "This folder is a git checkout. Use git pull instead, or add --force to overwrite it."
fi

say "Updating Pier Server $current to $latest."
take_lock
command -v curl >/dev/null 2>&1 || die "curl is missing. Install it and try again."
command -v tar >/dev/null 2>&1 || die "tar is missing. Install it and try again."
work=$(mktemp -d "${TMPDIR:-/tmp}/harbor-update.XXXXXX")
mkdir "$work/new"

if [ -n "$dry" ]; then
  say "  would download https://api.github.com/repos/$REPO/tarball/$tag$( [ -n "$token" ] && echo ' (with HARBOR_UPDATE_TOKEN)')"
  new="$work/new/release"
else
  # The token goes to curl on its input, so it is not in the list of running programs.
  {
    printf 'url = "https://api.github.com/repos/%s/tarball/%s"\n' "$REPO" "$tag"
    printf 'header = "Accept: application/vnd.github+json"\n'
    printf 'header = "User-Agent: Harbor"\n'
    [ -n "$token" ] && printf 'header = "Authorization: Bearer %s"\n' "$token"
  } | curl -fsSL --retry 2 --max-time 600 -o "$work/release.tar.gz" -K - ||
    die "The download failed.$( [ -z "$token" ] && echo ' While the repository is private, set HARBOR_UPDATE_TOKEN in .env.')"
  tar -xzf "$work/release.tar.gz" -C "$work/new" || die "The download is damaged."
  new=$(find "$work/new" -mindepth 1 -maxdepth 1 -type d | head -n 1)
  [ -n "$new" ] && [ -f "$new/package.json" ] && [ -d "$new/src" ] || die "The download is not Pier Server."
  got=$(version_of "$new")
  [ "$got" = "$latest" ] || die "The download is version $got, not $latest. Nothing was changed."
fi

say "Keeping a copy of $current in $prev."
run rm -rf "$prev"
run mkdir -p "$prev"
if [ -n "$dry" ]; then
  say "  would copy this folder (without data and node_modules) into it"
else
  tar -C "$dir" --exclude=./node_modules --exclude=./data --exclude=./.update-lock --exclude=./update.log -cf - . | tar -C "$prev" -xf -
  printf '%s\n' "$current" >"$prev/.harbor-previous-version"
fi
if [ -n "$docker" ] && docker image inspect "$IMAGE:latest" >/dev/null 2>&1; then
  run docker tag "$IMAGE:latest" "$IMAGE:previous"
fi

say "Copying $latest in."
if [ -z "$dry" ]; then
  for entry in "$new"/* "$new"/.[!.]*; do
    [ -e "$entry" ] || continue
    name=$(basename "$entry")
    keep "$name" && continue
    if [ "$name" = docker-compose.yml ] && [ -f docker-compose.yml ] && ! cmp -s "$entry" docker-compose.yml; then
      cp docker-compose.yml docker-compose.yml.before-update
      say "docker-compose.yml changed. Yours is kept as docker-compose.yml.before-update; put your own changes in docker-compose.override.yml or .env."
    fi
    rm -rf "${dir:?}/$name"
    cp -R "$entry" "$dir/$name"
  done
fi

if [ -n "$docker" ]; then
  say "Building and starting it."
  if ! run docker compose up -d --build; then
    say "The build failed."
    restore "$new"
    exit 1
  fi
  [ -n "$dry" ] && exit 0
  # Wait until the container says it is healthy (its check runs every 30 seconds).
  state=starting
  i=0
  while [ $i -lt 60 ]; do
    cid=$(docker compose ps -q "$SERVICE" 2>/dev/null || true)
    state=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || echo gone)
    case $state in healthy|unhealthy|exited|dead|gone) break ;; esac
    sleep 3
    i=$((i + 1))
  done
  if [ "$state" != healthy ]; then
    say "$latest did not start ($state)."
    restore "$new"
    exit 1
  fi
else
  run npm ci --omit=dev --omit=optional --ignore-scripts --no-fund --no-audit
  say "Stop Pier Server and start it again (start.sh or start.cmd) to use $latest."
fi
say "Pier Server is now $latest."

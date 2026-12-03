#!/usr/bin/env bash
# Pull-based Ludex update agent.
#
# Downloads the release artifact for the configured channel, compares its
# SHA-256 with the installed binary, and only then stops/restarts ludex.service.
# The games, data and media directories are never touched.
#
# Usage:
#   ludex-update             # apply an update if one is available
#   ludex-update --check     # dry-run: 0 = up to date, 10 = update available
#   ludex-update --channel beta
#   ludex-update --tag v0.5.4-edge.42
#
# Channels resolve from the GitHub release list (newest by created_at):
#   stable  newest non-prerelease release (`vX.Y.Z`)
#   beta    newest `vX.Y.Z-beta.N` or `vX.Y.Z-rc.N` prerelease
#   edge    newest `vX.Y.Z-edge.N` prerelease (one release per main build)
#
# Environment:
#   LUDEX_UPDATE_CHANNEL     edge (default), beta or stable
#   LUDEX_UPDATE_TAG         exact release tag; overrides the channel lookup
#   LUDEX_UPDATE_BASE_URL    default https://github.com/cleeryy/ludex/releases/download
#   LUDEX_UPDATE_API_BASE    default https://api.github.com/repos/cleeryy/ludex
#   LUDEX_UPDATE_INSTALL_DIR default /srv/ludex
#   LUDEX_UPDATE_SERVICE     default ludex.service
#   LUDEX_UPDATE_HEALTH_URL  default http://127.0.0.1:8080/api/health
#   LUDEX_UPDATE_LOCK        default /run/ludex-update.lock
set -euo pipefail

CHANNEL="${LUDEX_UPDATE_CHANNEL:-edge}"
BASE_URL="${LUDEX_UPDATE_BASE_URL:-https://github.com/cleeryy/ludex/releases/download}"
BASE_URL="${BASE_URL%/}"
API_BASE="${LUDEX_UPDATE_API_BASE:-https://api.github.com/repos/cleeryy/ludex}"
API_BASE="${API_BASE%/}"
RELEASES_API="$API_BASE/releases?per_page=30"
INSTALL_DIR="${LUDEX_UPDATE_INSTALL_DIR:-/srv/ludex}"
SERVICE="${LUDEX_UPDATE_SERVICE:-ludex.service}"
HEALTH_URL="${LUDEX_UPDATE_HEALTH_URL:-http://127.0.0.1:8080/api/health}"
LOCK_FILE="${LUDEX_UPDATE_LOCK:-/run/ludex-update.lock}"
TAG="${LUDEX_UPDATE_TAG:-}"

CHECK=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --check)
      CHECK=1
      shift
      ;;
    --channel)
      [ "$#" -ge 2 ] || {
        echo "ludex-update: --channel needs stable, beta or edge" >&2
        exit 2
      }
      CHANNEL="$2"
      shift 2
      ;;
    --channel=*)
      CHANNEL="${1#*=}"
      shift
      ;;
    --tag)
      [ "$#" -ge 2 ] || {
        echo "ludex-update: --tag needs a release tag" >&2
        exit 2
      }
      TAG="$2"
      shift 2
      ;;
    --tag=*)
      TAG="${1#*=}"
      shift
      ;;
    --help | -h)
      sed -n '2,27p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown argument: $1 (use --check, --channel, --tag or --help)" >&2
      exit 2
      ;;
  esac
done

fail() {
  echo "ludex-update: $*" >&2
  exit 1
}

log() {
  echo "ludex-update: $*"
}

command -v curl >/dev/null 2>&1 || fail "curl is required"
command -v sha256sum >/dev/null 2>&1 || fail "sha256sum is required"
command -v tar >/dev/null 2>&1 || fail "tar is required"
command -v mktemp >/dev/null 2>&1 || fail "mktemp is required"
command -v awk >/dev/null 2>&1 || fail "awk is required"

case "$CHANNEL" in
  stable | beta | edge) ;;
  *) fail "LUDEX_UPDATE_CHANNEL must be 'stable', 'beta' or 'edge' (got '$CHANNEL')" ;;
esac

channel_tag() {
  # $1 channel, $2 GitHub `/releases` JSON array. Prints the newest matching
  # tag, newest by created_at (ISO-8601 UTC sorts lexicographically).
  awk -v channel="$1" '
  function text(record, key,    marker, start) {
    marker = "\"" key "\":\""
    start = index(record, marker)
    if (start == 0) return ""
    record = substr(record, start + length(marker))
    return substr(record, 1, index(record, "\"") - 1)
  }
  function flag(record, key,    marker, start) {
    marker = "\"" key "\":"
    start = index(record, marker)
    if (start == 0) return ""
    record = substr(record, start + length(marker))
    return (substr(record, 1, 4) == "true") ? "true" : "false"
  }
  {
    gsub(/\{"url":"https:\/\/api\.github\.com\/repos\/[^"]*\/releases\/[0-9]+",/, "\n&")
    n = split($0, records, "\n")
    for (i = 1; i <= n; i++) {
      if (records[i] == "") continue
      tag = text(records[i], "tag_name")
      if (tag == "") continue
      if (flag(records[i], "draft") != "false") continue
      pre = flag(records[i], "prerelease")
      if (channel == "stable") {
        if (pre != "false") continue
      } else {
        if (pre != "true") continue
        if (channel == "beta" && tag !~ /-(beta|rc)\.[0-9]+$/) continue
        if (channel == "edge" && tag !~ /-edge\.[0-9]+$/) continue
      }
      created = text(records[i], "created_at")
      if (created == "") created = "0000"
      if (created > best) { best = created; best_tag = tag }
    }
  }
  END { print best_tag }' "$2"
}

if [[ -z "$TAG" ]]; then
  TMP_RELEASES="$(mktemp "${TMPDIR:-/tmp}/ludex-releases.XXXXXX")"
  trap 'rm -f "$TMP_RELEASES"' EXIT
  if curl -fsSL --retry 3 --connect-timeout 10 --max-time 60 \
    -H "Accept: application/vnd.github+json" \
    "$RELEASES_API" -o "$TMP_RELEASES"; then
    TAG="$(channel_tag "$CHANNEL" "$TMP_RELEASES")"
  fi
  rm -f "$TMP_RELEASES"
  trap - EXIT
  [[ -n "$TAG" ]] ||
    fail "no published $CHANNEL release found (queried $RELEASES_API); set LUDEX_UPDATE_TAG or pass --tag to pin one"
fi

ASSET="ludex-server-${TAG}-x86_64-unknown-linux-gnu.tar.gz"
REMOTE_SHA_URL="${BASE_URL}/${TAG}/${ASSET}.sha256"
REMOTE_TAR_URL="${BASE_URL}/${TAG}/${ASSET}"
LOCAL_BIN="${INSTALL_DIR}/ludex-server"
LOCAL_SHA_FILE="${INSTALL_DIR}/ludex-server.sha256"
BACKUP_BIN="${INSTALL_DIR}/ludex-server.previous"
BACKUP_SHA_FILE="${INSTALL_DIR}/ludex-server.previous.sha256"

if [[ "$CHECK" -eq 0 ]]; then
  command -v systemctl >/dev/null 2>&1 || fail "systemctl is required to apply updates"
  command -v flock >/dev/null 2>&1 || fail "flock is required to apply updates"
  exec 9>"$LOCK_FILE"
  if ! flock -n 9; then
    log "another update is already running; skipping"
    exit 0
  fi
fi

TMP="$(mktemp -d "${TMPDIR:-/tmp}/ludex-update.XXXXXX")"
cleanup() {
  rm -rf "$TMP"
}
trap cleanup EXIT

log "channel=$CHANNEL tag=$TAG install=$INSTALL_DIR"

if ! curl -fsSL --retry 3 --connect-timeout 10 --max-time 60 \
  "$REMOTE_SHA_URL" -o "$TMP/remote.sha256"; then
  fail "could not download $REMOTE_SHA_URL"
fi

REMOTE_SHA="$(awk 'NR == 1 { print $1 }' "$TMP/remote.sha256")"
[[ "$REMOTE_SHA" =~ ^[0-9a-fA-F]{64}$ ]] || fail "remote checksum file is malformed"

LOCAL_SHA=""
if [[ -f "$LOCAL_SHA_FILE" ]]; then
  LOCAL_SHA="$(awk 'NR == 1 { print $1 }' "$LOCAL_SHA_FILE")"
elif [[ -x "$LOCAL_BIN" ]]; then
  LOCAL_SHA="$(sha256sum "$LOCAL_BIN" | awk '{ print $1 }')"
fi

if [[ "${LOCAL_SHA,,}" == "${REMOTE_SHA,,}" ]]; then
  log "up to date ($REMOTE_SHA)"
  exit 0
fi

if [[ "$CHECK" -eq 1 ]]; then
  log "update available: local=${LOCAL_SHA:-none} remote=$REMOTE_SHA"
  exit 10
fi

log "downloading $REMOTE_TAR_URL"
if ! curl -fsSL --retry 3 --connect-timeout 10 --max-time 600 \
  "$REMOTE_TAR_URL" -o "$TMP/$ASSET"; then
  fail "could not download $REMOTE_TAR_URL"
fi

if ! (cd "$TMP" && printf '%s  %s\n' "$REMOTE_SHA" "$ASSET" | sha256sum -c - >/dev/null); then
  fail "checksum mismatch for $ASSET"
fi

mkdir -p "$TMP/extract"
tar -xzf "$TMP/$ASSET" -C "$TMP/extract"
NEW_BIN="$TMP/extract/ludex-server"
[[ -x "$NEW_BIN" ]] || fail "archive does not contain an executable ludex-server"

if [[ ! -d "$INSTALL_DIR" ]]; then
  fail "install directory does not exist: $INSTALL_DIR"
fi

install -m 0755 "$NEW_BIN" "${LOCAL_BIN}.new"

# Keep the previous binary and checksum for automatic/manual rollback.
if [[ -f "$LOCAL_BIN" ]]; then
  cp -a "$LOCAL_BIN" "$BACKUP_BIN"
fi
if [[ -f "$LOCAL_SHA_FILE" ]]; then
  cp -a "$LOCAL_SHA_FILE" "$BACKUP_SHA_FILE"
fi

rollback() {
  log "rolling back to the previous binary"
  systemctl stop "$SERVICE" 2>/dev/null || true
  if [[ -f "$BACKUP_BIN" ]]; then
    install -m 0755 "$BACKUP_BIN" "$LOCAL_BIN"
  else
    log "no previous binary to restore"
  fi
  if [[ -f "$BACKUP_SHA_FILE" ]]; then
    cp -a "$BACKUP_SHA_FILE" "$LOCAL_SHA_FILE"
  else
    rm -f "$LOCAL_SHA_FILE"
  fi
  systemctl start "$SERVICE" 2>/dev/null || true
  fail "update failed; previous binary restored"
}

log "stopping $SERVICE"
systemctl stop "$SERVICE"
mv -f "${LOCAL_BIN}.new" "$LOCAL_BIN"
chmod 0755 "$LOCAL_BIN"
printf '%s  %s\n' "$REMOTE_SHA" "ludex-server" >"$LOCAL_SHA_FILE"

log "starting $SERVICE"
if ! systemctl start "$SERVICE"; then
  log "systemctl start failed"
  rollback
fi

HEALTHY=0
for _ in $(seq 1 30); do
  if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then
    HEALTHY=1
    break
  fi
  sleep 1
done

if [[ "$HEALTHY" -ne 1 ]]; then
  log "health check failed: $HEALTH_URL"
  rollback
fi

log "updated to $REMOTE_SHA"

#!/usr/bin/env bash
# Offline fixture test for install-server.sh.
#
# A local `python3 -m http.server` serves a fake server release signed with a
# throwaway minisign key; nothing is downloaded from GitHub. The copy under test
# has exactly one line patched (the pinned pubkey) so the throwaway key is the
# trust anchor, and the real script's pin is compared with
# apps/desktop/src-tauri/tauri.conf.json first so the patch cannot hide drift.
#
# Cases: --help, unknown flag, unsupported architecture, interactive defaults
# (piped stdin), non-interactive flags, config-file precedence, --print-config
# masking, --status, --from-binary, a written user unit, tampered artifact,
# tampered SHA256SUMS (signature), --uninstall.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
INSTALLER="$ROOT/install-server.sh"
VERSION="0.5.3"
TAG="v$VERSION"
ASSET="ludex-server-${TAG}-x86_64-unknown-linux-gnu.tar.gz"

CASE="setup"
OUT=""
RC=0
SERVER_PID=""
ARCH_OVERRIDE=""

for tool in python3 curl sha256sum base64 tar; do
	if ! command -v "$tool" >/dev/null 2>&1; then
		printf 'SKIP: %s is not installed; the fixture test needs python3, curl, sha256sum, base64 and tar.\n' "$tool" >&2
		exit 0
	fi
done

WORK=$(mktemp -d "${TMPDIR:-/tmp}/ludex-server-install-test.XXXXXX")
cleanup() {
	if [ -n "$SERVER_PID" ]; then
		kill "$SERVER_PID" 2>/dev/null || true
		wait "$SERVER_PID" 2>/dev/null || true
	fi
	rm -rf "$WORK"
}
trap cleanup EXIT

fail() {
	printf 'FAIL [%s]: %s\n' "$CASE" "$*" >&2
	exit 1
}
ok() { printf 'ok - %s\n' "$*"; }
assert_eq() { [ "$1" = "$2" ] || fail "$3 (expected '$2', got '$1')"; }
assert_file() { [ -f "$1" ] || fail "$2 (missing file: $1)"; }
assert_no_file() { [ ! -e "$1" ] || fail "$2 (unexpected file: $1)"; }
assert_contains() {
	case $1 in
		*"$2"*) ;;
		*) fail "$3 (missing '$2' in output):
$1" ;;
	esac
}
assert_not_contains() {
	case $1 in
		*"$2"*) fail "$3 (unexpected '$2' in output)" ;;
	esac
}
env_value() { sed -n "s/^$1=//p" "$2" | head -n 1; }

# --- static checks ---------------------------------------------------------

CASE="static"
if grep -Eq '(^|[^[:alnum:]_])eval([^[:alnum:]_]|$)' "$INSTALLER"; then
	fail "install-server.sh must not use eval"
fi
if grep -Ev '^[[:space:]]*#' "$INSTALLER" | grep -Eq 'curl[^|]*\|[[:space:]]*(ba)?sh'; then
	fail "install-server.sh must not pipe curl into a shell"
fi
if grep -Eq '^[[:space:]]*sudo[[:space:]]' "$INSTALLER"; then
	fail "install-server.sh must never invoke sudo (it prints the command instead)"
fi
python3 - "$INSTALLER" "$ROOT/apps/desktop/src-tauri/tauri.conf.json" <<'PY'
import json, re, sys

source = open(sys.argv[1], encoding="utf-8").read()
match = re.search(r"^PUBKEY_B64='([A-Za-z0-9+/=]+)'$", source, re.M)
assert match, "install-server.sh has no PUBKEY_B64 line"
config = json.load(open(sys.argv[2], encoding="utf-8"))
assert match.group(1) == config["plugins"]["updater"]["pubkey"], \
    "install-server.sh pubkey does not match tauri.conf.json plugins.updater.pubkey"
PY
ok "no eval, no curl|sh, no sudo call, pinned updater key"

# --- fixture release -------------------------------------------------------

REL="$WORK/serve/releases/download/$TAG"
LATEST="$WORK/serve/releases/latest/download"
mkdir -p "$REL" "$LATEST" "$WORK/pkg"
cat >"$WORK/pkg/ludex-server" <<'SH'
#!/bin/sh
case ${1:-} in
  --version) echo "ludex-server 0.5.3"; exit 0 ;;
esac
echo "fixture ludex-server $*"
SH
printf '#!/bin/sh\necho fixture ludex-backup\n' >"$WORK/pkg/ludex-backup"
chmod +x "$WORK/pkg/ludex-server" "$WORK/pkg/ludex-backup"
tar -czf "$REL/$ASSET" -C "$WORK/pkg" .
(cd "$REL" && sha256sum "$ASSET" >SHA256SUMS)
printf '{"version": "%s", "platforms": {}}\n' "$VERSION" >"$LATEST/latest.json"

INSTALLER_TEST="$WORK/install-server-test.sh"
if command -v minisign >/dev/null 2>&1; then
	mkdir -p "$WORK/keys"
	minisign -G -p "$WORK/keys/fixture.pub" -s "$WORK/keys/fixture.key" -W >/dev/null
	minisign -S -s "$WORK/keys/fixture.key" -m "$REL/SHA256SUMS" -x "$REL/SHA256SUMS.minisig" >/dev/null
	base64 <"$REL/SHA256SUMS.minisig" | tr -d '\n' >"$REL/SHA256SUMS.sig"
	FIXTURE_PUB_B64=$(base64 <"$WORK/keys/fixture.pub" | tr -d '\n')
	sed "s|^PUBKEY_B64=.*|PUBKEY_B64='$FIXTURE_PUB_B64'|" "$INSTALLER" >"$INSTALLER_TEST"
else
	cp "$INSTALLER" "$INSTALLER_TEST"
fi
cp "$REL/SHA256SUMS" "$WORK/sums.orig"
cp "$REL/$ASSET" "$WORK/asset.orig"

PORT=$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$WORK/serve" >"$WORK/server.log" 2>&1 &
SERVER_PID=$!
BASE="http://127.0.0.1:$PORT"
for _ in $(seq 1 100); do
	curl -fsS -o /dev/null "$BASE/releases/latest/download/latest.json" 2>/dev/null && break
	sleep 0.1
done
curl -fsS -o /dev/null "$BASE/releases/latest/download/latest.json" || fail "the fixture http.server did not start"

run_installer() { # $1 home dir, remaining args
	local home=$1 pipe=${PIPE_INPUT-}
	shift
	set +e
	if [ -n "$pipe" ]; then
		OUT=$(printf '%s' "$pipe" | HOME="$home" LC_ALL=C LUDEX_BASE_URL="$BASE" \
			LUDEX_ARCH_OVERRIDE="$ARCH_OVERRIDE" LUDEX_ASSUME_TTY="${ASSUME_TTY:-0}" \
			sh "$INSTALLER_TEST" "$@" 2>&1)
	else
		OUT=$(HOME="$home" LC_ALL=C LUDEX_BASE_URL="$BASE" LUDEX_ARCH_OVERRIDE="$ARCH_OVERRIDE" \
			sh "$INSTALLER_TEST" "$@" 2>&1)
	fi
	RC=$?
	set -e
}

# --- 1. --help and flags ---------------------------------------------------

CASE="--help"
OUT=$(sh "$INSTALLER" --help 2>&1) && RC=0 || RC=$?
assert_eq "$RC" 0 "--help must exit 0"
assert_contains "$OUT" "--print-config" "--help must list the flags"
assert_contains "$OUT" "--data-dir" "--help must list the directory flags"

CASE="unknown flag"
OUT=$(sh "$INSTALLER" --bogus 2>&1) && RC=0 || RC=$?
assert_eq "$RC" 2 "an unknown flag must exit 2"
assert_contains "$OUT" "usage:" "an unknown flag must print the usage"
ok "--help exits 0 and an unknown flag prints the usage and exits 2"

# --- 2. unsupported architecture ------------------------------------------

CASE="unsupported architecture"
HOME_A="$WORK/home-a"
mkdir -p "$HOME_A"
ARCH_OVERRIDE="aarch64"
run_installer "$HOME_A" --user --no-service
ARCH_OVERRIDE=""
assert_eq "$RC" 2 "a non-x86_64 host must exit 2"
assert_contains "$OUT" "unsupported architecture: aarch64" "the refusal must name the architecture"
assert_no_file "$HOME_A/.local/bin/ludex-server" "an unsupported host must not install anything"
ok "a non-x86_64 host is refused with exit 2"

# --- 3. interactive defaults with piped stdin -----------------------------

CASE="interactive defaults"
HOME_B="$WORK/home-b"
mkdir -p "$HOME_B"
PIPE_INPUT=$'\n\n\n\n\n\nn\n'
ASSUME_TTY=1
run_installer "$HOME_B" --user
ASSUME_TTY=0
PIPE_INPUT=""
assert_eq "$RC" 0 "the interactive defaults must install:
$OUT"
assert_file "$HOME_B/.local/bin/ludex-server" "the server binary must be installed"
ENVF="$HOME_B/.local/share/ludex/ludex.env"
assert_file "$ENVF" "the env file must be written"
assert_eq "$(env_value LUDEX_BIND "$ENVF")" "0.0.0.0:8080" "Enter must keep the default port"
assert_eq "$(env_value LUDEX_DATA_DIR "$ENVF")" "$HOME_B/.local/share/ludex/data" "Enter must keep the default data dir"
assert_no_file "$HOME_B/.config/systemd/user/ludex.service" "answering n must skip the unit"
ok "interactive mode takes the defaults from Enter and skips the unit on n"

# --- 4. non-interactive flags and --print-config --------------------------

CASE="non-interactive flags"
HOME_C="$WORK/home-c"
DATA_C="$HOME_C/custom-data"
GAMES_C="$HOME_C/custom-games"
MEDIA_C="$HOME_C/custom-media"
mkdir -p "$HOME_C"
run_installer "$HOME_C" --user --no-service --port 8091 --data-dir "$DATA_C" \
	--games-dir "$GAMES_C" --media-dir "$MEDIA_C" --public-url "https://ludex.test/"
assert_eq "$RC" 0 "the flag-driven install must succeed:
$OUT"
ENVF="$HOME_C/.local/share/ludex/ludex.env"
assert_eq "$(env_value LUDEX_BIND "$ENVF")" "0.0.0.0:8091" "--port must reach the env file"
assert_eq "$(env_value LUDEX_DATA_DIR "$ENVF")" "$DATA_C" "--data-dir must reach the env file"
assert_eq "$(env_value LUDEX_PUBLIC_URL "$ENVF")" "https://ludex.test" "the trailing slash must be stripped"

CASE="--print-config"
run_installer "$HOME_C" --print-config --user
assert_eq "$RC" 0 "--print-config must exit 0"
assert_contains "$OUT" "public url:  https://ludex.test" "--print-config must show the public URL"
assert_contains "$OUT" "data:        $DATA_C" "--print-config must show the resolved data dir"
assert_contains "$OUT" "masked (LUDEX_JWT_SECRET)" "--print-config must mask secrets"
SECRET=$(env_value LUDEX_JWT_SECRET "$ENVF")
[ -n "$SECRET" ] || fail "the install must generate a JWT secret"
assert_not_contains "$OUT" "$SECRET" "the JWT secret must never be printed"
ok "flags configure the install, --print-config resolves and masks"

# --- 5. config-file precedence -------------------------------------------

CASE="config file"
HOME_D="$WORK/home-d"
mkdir -p "$HOME_D"
CFG="$WORK/ludex.env"
printf 'LUDEX_BIND=0.0.0.0:9001\nLUDEX_DATA_DIR=%s\nLUDEX_GAMES_DIR=%s\n' \
	"$HOME_D/from-config-data" "$HOME_D/from-config-games" >"$CFG"
run_installer "$HOME_D" --user --no-service --config "$CFG"
assert_eq "$RC" 0 "--config must install:
$OUT"
ENVF="$HOME_D/.local/share/ludex/ludex.env"
assert_eq "$(env_value LUDEX_BIND "$ENVF")" "0.0.0.0:9001" "the config file must set the bind address"
assert_eq "$(env_value LUDEX_DATA_DIR "$ENVF")" "$HOME_D/from-config-data" "the config file must set the data dir"

CASE="flags override the config file"
run_installer "$HOME_D" --user --no-service --config "$CFG" --port 9002
assert_eq "$RC" 0 "the override run must succeed:
$OUT"
assert_eq "$(env_value LUDEX_BIND "$ENVF")" "0.0.0.0:9002" "--port must win over the config file"
assert_eq "$(env_value LUDEX_DATA_DIR "$ENVF")" "$HOME_D/from-config-data" "the config data dir must survive"
ok "--config is read and flags win over it"

# --- 5b. --upgrade keeps the configuration --------------------------------

CASE="--upgrade"
ENVF="$HOME_C/.local/share/ludex/ludex.env"
run_installer "$HOME_C" --upgrade --user
assert_eq "$RC" 0 "--upgrade must succeed:
$OUT"
assert_eq "$(env_value LUDEX_BIND "$ENVF")" "0.0.0.0:8091" "--upgrade must keep the installed port"
assert_eq "$(env_value LUDEX_DATA_DIR "$ENVF")" "$DATA_C" "--upgrade must keep the custom data dir"
assert_eq "$(env_value LUDEX_JWT_SECRET "$ENVF")" "$SECRET" "--upgrade must keep the JWT secret"
ok "--upgrade reinstalls over the recorded configuration"

# --- 6. unit written for a service install --------------------------------

CASE="user unit"
HOME_E="$WORK/home-e"
mkdir -p "$HOME_E"
run_installer "$HOME_E" --user --service --port 8092
assert_eq "$RC" 0 "a --service install must succeed even without a user manager:
$OUT"
UNIT="$HOME_E/.config/systemd/user/ludex.service"
assert_file "$UNIT" "the user unit must be written"
assert_contains "$(cat "$UNIT")" "ExecStart=\"$HOME_E/.local/bin/ludex-server\"" "the unit must exec the binary"
assert_contains "$(cat "$UNIT")" "EnvironmentFile=\"$HOME_E/.local/share/ludex/ludex.env\"" "the unit must load the env file"
ok "a user unit is written with the resolved paths"

# --- 7. --status and --from-binary ---------------------------------------

CASE="--status"
run_installer "$HOME_E" --status --user
assert_eq "$RC" 0 "--status must exit 0 for an installed server:
$OUT"
assert_contains "$OUT" "ludex-server $VERSION installed" "--status must report the version"

CASE="--from-binary"
HOME_F="$WORK/home-f"
mkdir -p "$HOME_F"
run_installer "$HOME_F" --user --no-service --from-binary "$WORK/pkg/ludex-server"
assert_eq "$RC" 0 "an install from a local binary must succeed:
$OUT"
assert_file "$HOME_F/.local/bin/ludex-server" "the local binary must be installed"
assert_contains "$OUT" "version $VERSION" "the binary must report its own version"
ok "--status reports the install and --from-binary installs without a download"

# --- 8. tampered inputs ---------------------------------------------------

CASE="tampered artifact"
HOME_G="$WORK/home-g"
mkdir -p "$HOME_G"
printf 'tampered' >>"$REL/$ASSET"
run_installer "$HOME_G" --user --no-service
assert_eq "$RC" 1 "a tampered artifact must fail"
assert_contains "$OUT" "checksum mismatch for $ASSET" "the failure must be a checksum error"
assert_no_file "$HOME_G/.local/bin/ludex-server" "a tampered artifact must not be installed"
cp "$WORK/asset.orig" "$REL/$ASSET"
ok "a tampered tarball fails the checksum and stays uninstalled"

if command -v minisign >/dev/null 2>&1; then
	CASE="tampered SHA256SUMS"
	HOME_H="$WORK/home-h"
	mkdir -p "$HOME_H"
	printf '0000000000000000000000000000000000000000000000000000000000000000  extra-file\n' >>"$REL/SHA256SUMS"
	run_installer "$HOME_H" --user --no-service
	assert_eq "$RC" 1 "a tampered SHA256SUMS must fail"
	assert_contains "$OUT" "signature verification failed for SHA256SUMS" "the failure must be a signature error"
	assert_no_file "$HOME_H/.local/bin/ludex-server" "a tampered SHA256SUMS must not install anything"
	cp "$WORK/sums.orig" "$REL/SHA256SUMS"
	ok "a tampered SHA256SUMS fails signature verification"
fi

# --- 9. --uninstall keeps the data ---------------------------------------

CASE="--uninstall"
printf '{"keep": true}\n' >"$HOME_E/.local/share/ludex/user-data.json"
run_installer "$HOME_E" --uninstall --user
assert_eq "$RC" 0 "--uninstall must succeed:
$OUT"
assert_no_file "$HOME_E/.local/bin/ludex-server" "--uninstall must remove the binary"
assert_no_file "$UNIT" "--uninstall must remove the unit"
assert_no_file "$HOME_E/.local/share/ludex/install.json" "--uninstall must remove the record"
assert_file "$HOME_E/.local/share/ludex/user-data.json" "--uninstall must keep user data"
assert_file "$HOME_E/.local/share/ludex/ludex.env" "--uninstall must keep the env file"
assert_contains "$OUT" "kept your data" "--uninstall must say the data was kept"
ok "--uninstall removes the binaries and the unit, and keeps the data"

printf '\nall install-server.sh fixture cases passed\n'

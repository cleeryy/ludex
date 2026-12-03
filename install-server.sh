#!/bin/sh
# Ludex server installer and configuration CLI — minisign-verified tarball,
# systemd unit, and the same flags as `ludex-server install`.
#
#   curl -fsSL https://github.com/cleeryy/ludex/releases/latest/download/install-server.sh | sh
#   sh install-server.sh --user --port 8080
#   sudo sh install-server.sh --version 0.5.3 --bind 127.0.0.1 --port 9000
#   sudo sh install-server.sh --status
#   sudo sh install-server.sh --uninstall
#
# Interactive when stdin and stdout are a terminal and no configuration flag is
# given: every prompt has a flag equivalent. --yes / --non-interactive, a pipe,
# or any config flag skips the prompts.
#
# Anything downloaded is checked against the SHA256SUMS attached to the release;
# when minisign is installed, the list's minisign signature is verified first
# with the key pinned below (the updater key from
# apps/desktop/src-tauri/tauri.conf.json). A mismatch refuses before anything is
# written outside the temporary directory.
#
# Exit codes: 0 ok, 1 verification/dependency/install failure,
# 2 usage error, unsupported architecture or missing root.
set -eu

REPO="cleeryy/ludex"
BASE_URL="${LUDEX_BASE_URL:-https://github.com/$REPO}"
API_URL="${LUDEX_API_URL:-https://api.github.com/repos/$REPO/releases/latest}"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"

# Public key pinned from apps/desktop/src-tauri/tauri.conf.json
# (plugins.updater.pubkey: base64 of the two-line minisign .pub file). The same
# key signs SHA256SUMS.sig, so one verification covers the checksum list.
PUBKEY_B64='dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDY3REYxRjdENkY4NDI1RDgKUldUWUpZUnZmUi9mWjdndnFKc3dvVkJSak9HeWdIYlJDZ0NreVVFRjVwUUZMWXBpRW53RHRoc0MK'

DEFAULT_BIND="0.0.0.0"
DEFAULT_PORT="8080"

# Flags
WANT_VERSION="latest"
VERSION_GIVEN=0
PREFIX=""
PREFIX_GIVEN=0
FLAG_BIND=""
FLAG_BIND_PORT=""
FLAG_PORT=""
PORT_GIVEN=0
FLAG_DATA=""
DATA_GIVEN=0
FLAG_GAMES=""
GAMES_GIVEN=0
FLAG_MEDIA=""
MEDIA_GIVEN=0
FLAG_PUBLIC=""
PUBLIC_GIVEN=0
USER_MODE=0
SERVICE=""
SERVICE_GIVEN=0
YES=0
ACTION="install"
CONFIG_FILE=""
CONFIG_GIVEN=0
FROM_BINARY=""
ANY_CONFIG=0
ORIGIN="$0"
REPLAY_ARGS=""

# Resolved configuration
MODE="root"
ROOT=""
ENV_FILE=""
UNIT=""
BIN=""
BACKUP_BIN=""
RECORD=""
BIND_HOST=""
PORT=""
DATA_DIR=""
GAMES_DIR=""
MEDIA_DIR=""
PUBLIC_URL=""
INSTALLED_VERSION=""
HOSTNAME=""

# Config-file values (lower precedence than flags, higher than the installed
# env file and the built-in defaults).
CFG_BIND_HOST=""
CFG_PORT=""
CFG_DATA=""
CFG_GAMES=""
CFG_MEDIA=""
CFG_PUBLIC=""
CFG_SERVICE=""

TMP=""
TAG=""
VERSION=""
ASSET=""
SERVICE_NOTE=""

usage() {
	cat <<'EOF'
Ludex server installer

usage: install-server.sh [options]

  --version <x.y.z>   install an exact release (0.5.3 or v0.5.3; default: latest)
  --prefix <dir>      where the binaries go (default: /usr/local, or ~/.local)
  --bind <address>    listen address, optionally host:port (default: 0.0.0.0)
  --port <n>          listen port (default: 8080)
  --data-dir <dir>    database and JWT secret (default: /var/lib/ludex/data)
  --games-dir <dir>   library volume (default: /var/lib/ludex/games)
  --media-dir <dir>   artwork cache (default: /var/lib/ludex/media)
  --public-url <url>  advertised base URL for links behind a proxy (http/https)
  --config <file>     read LUDEX_* values from this env file; flags win
  --user              install under the current user (~/.local, no root, no sudo)
  --service           install and enable the systemd unit (default)
  --no-service        install the binaries and directories only
  --yes               never prompt (also: --non-interactive)
  --status            print what is installed and exit
  --upgrade           reinstall the latest (or --version) over the install,
                      keeping the data, the configuration and the unit
  --uninstall         remove the binaries, unit and record; keep your data
  --print-config      print the resolved configuration (secrets masked) and exit
  --help              print this text

Exit codes: 0 ok, 1 verification/dependency/install failure,
2 usage error, unsupported architecture or missing root.

No telemetry, no password on the command line, no sudo calls: a root install
must be started with sudo explicitly. The first admin account is created in the
web UI at /setup, only while no users exist.

Layout (root):   binaries /usr/local/bin, data /var/lib/ludex/data,
                 games /var/lib/ludex/games, media /var/lib/ludex/media,
                 env /etc/ludex/ludex.env, unit /etc/systemd/system/ludex.service
Layout (--user): binaries ~/.local/bin, data ~/.local/share/ludex/data,
                 games/media next to it, env ~/.local/share/ludex/ludex.env,
                 unit ~/.config/systemd/user/ludex.service

The audited path, if you would rather not pipe this script into a shell:
  1. download the server tarball, SHA256SUMS and SHA256SUMS.sig from
     https://github.com/cleeryy/ludex/releases
  2. base64 -d SHA256SUMS.sig > SHA256SUMS.minisig
     minisign -Vm SHA256SUMS -x SHA256SUMS.minisig -P '<pinned key>'
  3. sha256sum -c --ignore-missing SHA256SUMS
  4. tar -xzf ludex-server-*.tar.gz && install -m 0755 ludex-server /usr/local/bin
EOF
}

step() {
	printf 'ludex: %s\n' "$*"
}

die() {
	_code=$1
	shift
	printf 'ludex: %s\n' "$*" >&2
	exit "$_code"
}

need() {
	command -v "$1" >/dev/null 2>&1 || die 1 "missing required command: $1"
}

json_value() {
	_value=$(sed -n "s/^[[:space:]]*\"$2\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p" "$1" | head -n 1)
	if [ -z "$_value" ]; then
		_value=$(tr -d '\n' <"$1" | sed -n "s/.*\"$2\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p")
	fi
	printf '%s' "$_value"
}

fetch() {
	curl -fsSL --retry 2 --retry-delay 2 -o "$2" "$1" 2>/dev/null
}

download() {
	step "downloading $3"
	curl -fsSL --retry 3 --retry-delay 2 -o "$2" "$1" || die 1 "download failed: $1"
}

normalize_version() {
	case $1 in
		latest | "") printf 'latest' ;;
		v*) printf '%s' "${1#v}" ;;
		*) printf '%s' "$1" ;;
	esac
}

decode_signature() {
	if head -n 1 "$1" | grep -q '^untrusted comment:'; then
		cp "$1" "$2"
	elif base64 -d <"$1" >"$2" 2>/dev/null && head -n 1 "$2" | grep -q '^untrusted comment:'; then
		:
	else
		die 1 "not a minisign signature: $1"
	fi
}

verify_minisign() {
	if ! minisign -Vm "$1" -p "$TMP/ludex.pub" -x "$2" >"$TMP/minisign.log" 2>&1; then
		cat "$TMP/minisign.log" >&2
		die 1 "signature verification failed for $3"
	fi
	step "signature verified ($3)"
}

expected_sha() {
	awk -v want="$2" '{ name = $2; sub(/^\*/, "", name); if (name == want) { print $1; exit } }' "$1"
}

verify_asset_sha() {
	[ -f "$TMP/SHA256SUMS" ] || die 1 "SHA256SUMS was not downloaded"
	_want=$(expected_sha "$TMP/SHA256SUMS" "$2")
	[ -n "$_want" ] || die 1 "$2 is not listed in SHA256SUMS"
	_got=$(sha256sum "$1" | awk '{ print $1 }')
	[ "$_got" = "$_want" ] || die 1 "checksum mismatch for $2 (expected $_want, got $_got)"
	step "sha256 verified ($2)"
}

json_escape() {
	printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

record_field() {
	[ -f "$1" ] || return 0
	sed -n "s/^[[:space:]]*\"$2\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p" "$1" | head -n 1
}

record_files() {
	sed -n '/"files"[[:space:]]*:[[:space:]]*\[/,/\]/p' "$1" |
		sed -n 's/^[[:space:]]*"\(.*\)"[,]\{0,1\}[[:space:]]*$/\1/p'
}

# --- configuration ---------------------------------------------------------

layout() {
	# Sets MODE, ROOT, ENV_FILE, UNIT, BIN, RECORD from --user and --prefix.
	if [ "$USER_MODE" = 1 ]; then
		MODE="user"
		[ -n "$PREFIX" ] || PREFIX="$HOME/.local"
		ROOT="$DATA_HOME/ludex"
		ENV_FILE="$ROOT/ludex.env"
		UNIT="$HOME/.config/systemd/user/ludex.service"
	else
		MODE="root"
		[ -n "$PREFIX" ] || PREFIX="/usr/local"
		ROOT="/var/lib/ludex"
		ENV_FILE="/etc/ludex/ludex.env"
		UNIT="/etc/systemd/system/ludex.service"
	fi
	BIN="$PREFIX/bin/ludex-server"
	BACKUP_BIN="$PREFIX/bin/ludex-backup"
	RECORD="$ROOT/install.json"
}

parse_bind_value() {
	# $1 host[:port] -> _b_host, _b_port (empty when absent)
	_b_host=""
	_b_port=""
	case $1 in
		\[*\]:*)
			_b_host=${1%:*}
			_b_host=${_b_host#\[}
			_b_host=${_b_host%\]}
			_b_port=${1##*:}
			;;
		*:*:*)
			# Bare IPv6 address, no port.
			_b_host=$1
			;;
		*:*)
			_b_host=${1%:*}
			_b_port=${1##*:}
			;;
		*) _b_host=$1 ;;
	esac
}

unquote() {
	case $1 in
		\"*\") _u=${1#\"}; printf '%s' "${_u%\"}" ;;
		\'*\') _u=${1#\'}; printf '%s' "${_u%\'}" ;;
		*) printf '%s' "$1" ;;
	esac
}

read_env_file() {
	# Loads LUDEX_* values from an env file into the CFG_* slots.
	[ -f "$1" ] || return 0
	[ -r "$1" ] || return 0
	tr -d '\r' <"$1" >"$TMP/env.parse"
	while IFS= read -r _line || [ -n "$_line" ]; do
		case $_line in
			'' | '#'*) continue ;;
		esac
		case $_line in
			*=*) ;;
			*) continue ;;
		esac
		_key=${_line%%=*}
		_value=$(unquote "${_line#*=}")
		case $_key in
			LUDEX_BIND)
				parse_bind_value "$_value"
				CFG_BIND_HOST=$_b_host
				[ -z "$_b_port" ] || CFG_PORT=$_b_port
				;;
			LUDEX_DATA_DIR) CFG_DATA=$_value ;;
			LUDEX_GAMES_DIR) CFG_GAMES=$_value ;;
			LUDEX_MEDIA_DIR) CFG_MEDIA=$_value ;;
			LUDEX_PUBLIC_URL) CFG_PUBLIC=$_value ;;
		esac
	done <"$TMP/env.parse"
}

merge_config() {
	if [ -n "$FLAG_BIND" ]; then
		parse_bind_value "$FLAG_BIND"
		FLAG_BIND=$_b_host
		if [ -z "$FLAG_PORT" ] && [ -n "$_b_port" ]; then
			FLAG_PORT=$_b_port
		fi
	fi
	BIND_HOST=${FLAG_BIND:-${CFG_BIND_HOST:-$DEFAULT_BIND}}
	case $BIND_HOST in
		\[*\]) BIND_HOST=${BIND_HOST#\[}; BIND_HOST=${BIND_HOST%\]} ;;
	esac
	PORT=${FLAG_PORT:-${FLAG_BIND_PORT:-${CFG_PORT:-$DEFAULT_PORT}}}
	DATA_DIR=${FLAG_DATA:-${CFG_DATA:-$ROOT/data}}
	GAMES_DIR=${FLAG_GAMES:-${CFG_GAMES:-$ROOT/games}}
	MEDIA_DIR=${FLAG_MEDIA:-${CFG_MEDIA:-$ROOT/media}}
	PUBLIC_URL=${FLAG_PUBLIC:-${CFG_PUBLIC:-}}
	if [ "$SERVICE_GIVEN" = 1 ]; then
		:
	elif [ -n "$CFG_SERVICE" ]; then
		SERVICE=$CFG_SERVICE
	elif [ -z "$SERVICE" ]; then
		SERVICE=1
	fi
}

validate_host() {
	case $BIND_HOST in
		'') die 2 "usage error: --bind cannot be empty" ;;
		*[[:space:]]* | *\"* | *\'* | *\\*) die 2 "usage error: --bind contains an invalid character" ;;
	esac
	case $BIND_HOST in
		*[!A-Za-z0-9.:_\[\]-]*) die 2 "usage error: --bind is not an address: $BIND_HOST" ;;
	esac
}

validate_port() {
	case $PORT in
		'' | *[!0-9]*) die 2 "usage error: --port must be a number between 1 and 65535" ;;
	esac
	if [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
		die 2 "usage error: --port must be a number between 1 and 65535"
	fi
}

validate_dir() {
	# $1 flag name, $2 value.
	case $2 in
		/*) ;;
		*) die 2 "usage error: $1 must be an absolute path" ;;
	esac
	case $2 in
		*\"* | *\'* | *\\*) die 2 "usage error: $1 cannot contain quotes or backslashes" ;;
	esac
	_probe=$2
	while [ ! -e "$_probe" ]; do
		_parent=$(dirname "$_probe")
		[ "$_parent" = "$_probe" ] && break
		_probe=$_parent
	done
	[ -d "$_probe" ] || die 2 "usage error: $1 is not a directory: $_probe"
	[ -w "$_probe" ] || die 2 "usage error: $1 is not writable: $_probe (needed for $2)"
}

validate_public_url() {
	[ -n "$PUBLIC_URL" ] || return 0
	case $PUBLIC_URL in
		http://* | https://*) ;;
		*) die 2 "usage error: --public-url must start with http:// or https://" ;;
	esac
	case $PUBLIC_URL in
		*[[:space:]]*) die 2 "usage error: --public-url cannot contain spaces" ;;
	esac
	while [ "${PUBLIC_URL%/}" != "$PUBLIC_URL" ]; do
		PUBLIC_URL=${PUBLIC_URL%/}
	done
	case $PUBLIC_URL in
		http:// | https://) die 2 "usage error: --public-url needs a host" ;;
	esac
}

validate_config() {
	validate_host
	validate_port
	validate_dir "--data-dir" "$DATA_DIR"
	validate_dir "--games-dir" "$GAMES_DIR"
	validate_dir "--media-dir" "$MEDIA_DIR"
	validate_public_url
}

bind_address() {
	# LUDEX_BIND wants [v6]:port.
	case $BIND_HOST in
		*:*) printf '[%s]:%s' "$BIND_HOST" "$PORT" ;;
		*) printf '%s:%s' "$BIND_HOST" "$PORT" ;;
	esac
}

url_for_display() {
	if [ -n "$PUBLIC_URL" ]; then
		printf '%s' "$PUBLIC_URL"
	elif [ "$BIND_HOST" = "0.0.0.0" ] || [ "$BIND_HOST" = "::" ]; then
		printf 'http://%s:%s' "$HOSTNAME" "$PORT"
	else
		case $BIND_HOST in
			*:*) printf 'http://[%s]:%s' "$BIND_HOST" "$PORT" ;;
			*) printf 'http://%s:%s' "$BIND_HOST" "$PORT" ;;
		esac
	fi
}

print_config() {
	printf 'ludex-server configuration (mode: %s)\n' "$MODE"
	printf '  bind:        %s\n' "$(bind_address)"
	printf '  url:         %s\n' "$(url_for_display)"
	printf '  public url:  %s\n' "${PUBLIC_URL:-none}"
	printf '  data:        %s\n' "$DATA_DIR"
	printf '  games:       %s\n' "$GAMES_DIR"
	printf '  media:       %s\n' "$MEDIA_DIR"
	printf '  prefix:      %s\n' "$PREFIX"
	printf '  env file:    %s\n' "$ENV_FILE"
	if [ "$SERVICE" = 1 ]; then
		printf '  service:     yes (%s)\n' "$UNIT"
	else
		printf '  service:     no\n'
	fi
	if [ -f "$ENV_FILE" ]; then
		_hidden=$(grep -E '^[A-Za-z_][A-Za-z0-9_]*=' "$ENV_FILE" |
			sed 's/=.*//' |
			grep -E 'SECRET|PASSWORD|TOKEN|_KEY$' | tr '\n' ' ' || true)
		if [ -n "$_hidden" ]; then
			printf '  secrets:     masked (%s)\n' "${_hidden% }"
		fi
	fi
}

ask() {
	# $1 prompt, $2 default -> REPLY
	printf '%s [%s]: ' "$1" "$2"
	if ! IFS= read -r REPLY; then
		printf '\n'
		die 130 "cancelled"
	fi
	[ -n "$REPLY" ] || REPLY=$2
}

ask_yes() {
	# $1 prompt, $2 default (y or n); returns 0 for yes.
	printf '%s [%s]: ' "$1" "$2"
	if ! IFS= read -r _answer; then
		printf '\n'
		die 130 "cancelled"
	fi
	[ -n "$_answer" ] || _answer=$2
	case $_answer in
		y | Y | yes | YES) return 0 ;;
		n | N | no | NO) return 1 ;;
		*) die 2 "usage error: answer y or n" ;;
	esac
}

interactive() {
	# Every prompt has a flag equivalent; Enter keeps the value in brackets.
	step "interactive setup: Enter keeps the default, Ctrl-C cancels"
	ask "Listen address" "$BIND_HOST"
	BIND_HOST=$REPLY
	ask "Port" "$PORT"
	PORT=$REPLY
	ask "Data directory" "$DATA_DIR"
	DATA_DIR=$REPLY
	ask "Games directory" "$GAMES_DIR"
	GAMES_DIR=$REPLY
	ask "Media directory" "$MEDIA_DIR"
	MEDIA_DIR=$REPLY
	ask "Public URL (empty for none)" "$PUBLIC_URL"
	PUBLIC_URL=$REPLY
	if [ "$SERVICE" = 1 ]; then
		ask_yes "Install the systemd service?" "y" || SERVICE=0
	else
		ask_yes "Install the systemd service?" "n" && SERVICE=1
	fi
}

# --- environment file and unit --------------------------------------------

write_env() {
	_env_dir=$(dirname "$ENV_FILE")
	mkdir -p "$_env_dir"
	if [ ! -f "$ENV_FILE" ]; then
		(
			umask 077
			{
				printf '# Written by install-server.sh; restart ludex.service after editing.\n'
				printf 'LUDEX_BIND=%s\n' "$(bind_address)"
				printf 'LUDEX_DATA_DIR=%s\n' "$DATA_DIR"
				printf 'LUDEX_GAMES_DIR=%s\n' "$GAMES_DIR"
				printf 'LUDEX_MEDIA_DIR=%s\n' "$MEDIA_DIR"
				if [ -n "$PUBLIC_URL" ]; then
					printf 'LUDEX_PUBLIC_URL=%s\n' "$PUBLIC_URL"
				fi
				printf 'LUDEX_SERVER_NAME=Ludex\n'
				printf 'LUDEX_JWT_SECRET=%s\n' "$(head -c 32 /dev/urandom | base64 | tr -d '\n')"
			} >"$ENV_FILE"
		)
		step "wrote $ENV_FILE"
	else
		if ! grep -q '^LUDEX_JWT_SECRET=' "$ENV_FILE"; then
			printf 'LUDEX_JWT_SECRET=%s\n' "$(head -c 32 /dev/urandom | base64 | tr -d '\n')" >>"$ENV_FILE"
			step "added a generated LUDEX_JWT_SECRET to $ENV_FILE"
		fi
		step "updating $ENV_FILE"
	fi
	set_env LUDEX_BIND "$(bind_address)"
	set_env LUDEX_DATA_DIR "$DATA_DIR"
	set_env LUDEX_GAMES_DIR "$GAMES_DIR"
	set_env LUDEX_MEDIA_DIR "$MEDIA_DIR"
	if [ -n "$PUBLIC_URL" ]; then
		set_env LUDEX_PUBLIC_URL "$PUBLIC_URL"
	fi
	chmod 600 "$ENV_FILE"
	if [ "$MODE" = "root" ]; then
		chown root:root "$ENV_FILE" 2>/dev/null || true
	fi
}

set_env() {
	# Replaces or appends one KEY=VALUE line, preserving every other line.
	if grep -q "^$1=" "$ENV_FILE"; then
		awk -v key="$1" -v value="$2" '
			index($0, key "=") == 1 { print key "=" value; next }
			{ print }
		' "$ENV_FILE" >"$ENV_FILE.tmp"
		mv -f "$ENV_FILE.tmp" "$ENV_FILE"
	else
		printf '%s=%s\n' "$1" "$2" >>"$ENV_FILE"
	fi
}

write_unit() {
	mkdir -p "$(dirname "$UNIT")"
	if [ "$MODE" = "user" ]; then
		cat >"$UNIT" <<EOF
[Unit]
Description=Ludex game library server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
EnvironmentFile="$ENV_FILE"
WorkingDirectory="$DATA_DIR"
ExecStart="$BIN"
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF
	else
		_protect_home=""
		for _dir in "$DATA_DIR" "$GAMES_DIR" "$MEDIA_DIR"; do
			case $_dir in
				/home/* | /root/*) _protect_home=1 ;;
			esac
		done
		{
			cat <<EOF
[Unit]
Description=Ludex game library server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=ludex
Group=ludex
EnvironmentFile="$ENV_FILE"
WorkingDirectory="$DATA_DIR"
ExecStart="$BIN"
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
EOF
			if [ -z "$_protect_home" ]; then
				printf 'ProtectHome=true\n'
			fi
			printf 'ReadWritePaths="%s" "%s" "%s"\n' "$DATA_DIR" "$GAMES_DIR" "$MEDIA_DIR"
			printf 'LimitNOFILE=65536\n\n[Install]\nWantedBy=multi-user.target\n'
		} >"$UNIT"
	fi
	chmod 0644 "$UNIT"
	step "wrote $UNIT"
}

ensure_service_user() {
	id ludex >/dev/null 2>&1 && return 0
	command -v useradd >/dev/null 2>&1 || die 1 "the 'ludex' system user is missing and useradd is unavailable; create it and rerun"
	useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin ludex ||
		die 1 "could not create the 'ludex' system user"
	step "created the 'ludex' system user"
}

enable_service() {
	if [ "$MODE" = "user" ]; then
		if systemctl --user daemon-reload >/dev/null 2>&1 &&
			systemctl --user enable ludex.service >/dev/null 2>&1; then
			systemctl --user restart ludex.service >/dev/null 2>&1 ||
				systemctl --user start ludex.service >/dev/null 2>&1 || true
			step "enabled the user unit ludex.service"
			SERVICE_NOTE="systemctl --user status ludex.service"
		else
			step "could not reach the user systemd manager; the unit is written but not enabled"
			SERVICE_NOTE="systemctl --user enable --now ludex.service (needs an active login session)"
		fi
	else
		systemctl daemon-reload >/dev/null 2>&1 || true
		systemctl enable ludex.service >/dev/null 2>&1 || true
		if systemctl is-active --quiet ludex.service; then
			systemctl restart ludex.service || true
		else
			systemctl start ludex.service || true
		fi
		step "enabled ludex.service"
		SERVICE_NOTE="systemctl status ludex.service"
	fi
}

# --- record ----------------------------------------------------------------

write_record() {
	mkdir -p "$ROOT"
	{
		printf '{\n'
		printf '  "version": "%s",\n' "$(json_escape "$VERSION")"
		printf '  "mode": "%s",\n' "$MODE"
		printf '  "prefix": "%s",\n' "$(json_escape "$PREFIX")"
		printf '  "root": "%s",\n' "$(json_escape "$ROOT")"
		printf '  "env": "%s",\n' "$(json_escape "$ENV_FILE")"
		if [ "$SERVICE" = 1 ]; then
			printf '  "unit": "%s",\n' "$(json_escape "$UNIT")"
		fi
		printf '  "bind": "%s",\n' "$(json_escape "$BIND_HOST")"
		printf '  "port": "%s",\n' "$PORT"
		printf '  "data": "%s",\n' "$(json_escape "$DATA_DIR")"
		printf '  "games": "%s",\n' "$(json_escape "$GAMES_DIR")"
		printf '  "media": "%s",\n' "$(json_escape "$MEDIA_DIR")"
		printf '  "publicUrl": "%s",\n' "$(json_escape "$PUBLIC_URL")"
		printf '  "installedAt": "%s",\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
		printf '  "files": [\n'
		printf '%s\n' "$1" | awk 'NF { print "    \"" $0 "\"," }' | sed '$ s/,$//'
		printf '  ]\n'
		printf '}\n'
	} >"$RECORD"
	chmod 0644 "$RECORD"
	step "recorded $RECORD"
}

load_record() {
	[ -f "$RECORD" ] || return 1
	INSTALLED_VERSION=$(record_field "$RECORD" version)
	[ -n "$INSTALLED_VERSION" ] || return 1
	if [ "$PREFIX_GIVEN" = 0 ]; then
		_r=$(record_field "$RECORD" prefix)
		[ -z "$_r" ] || PREFIX=$_r
	fi
	_r=$(record_field "$RECORD" env)
	[ -z "$_r" ] || ENV_FILE=$_r
	_r=$(record_field "$RECORD" unit)
	[ -z "$_r" ] || UNIT=$_r
	_r=$(record_field "$RECORD" bind)
	[ -z "$_r" ] || CFG_BIND_HOST=$_r
	_r=$(record_field "$RECORD" port)
	[ -z "$_r" ] || CFG_PORT=$_r
	_r=$(record_field "$RECORD" data)
	[ -z "$_r" ] || CFG_DATA=$_r
	_r=$(record_field "$RECORD" games)
	[ -z "$_r" ] || CFG_GAMES=$_r
	_r=$(record_field "$RECORD" media)
	[ -z "$_r" ] || CFG_MEDIA=$_r
	_r=$(record_field "$RECORD" publicUrl)
	[ -z "$_r" ] || CFG_PUBLIC=$_r
	BIN="$PREFIX/bin/ludex-server"
	BACKUP_BIN="$PREFIX/bin/ludex-backup"
	return 0
}

do_uninstall() {
	[ -f "$RECORD" ] || die 1 "no install recorded at $RECORD"
	_u_prefix=$(record_field "$RECORD" prefix)
	_u_env=$(record_field "$RECORD" env)
	_u_unit=$(record_field "$RECORD" unit)
	_u_mode=$(record_field "$RECORD" mode)
	_u_root=$(record_field "$RECORD" root)
	[ "$_u_mode" = "user" ] || [ "$_u_mode" = "root" ] || die 1 "the install record is incomplete: $RECORD"

	if [ -n "$_u_unit" ] && [ -f "$_u_unit" ] && command -v systemctl >/dev/null 2>&1; then
		if [ "$_u_mode" = "user" ]; then
			systemctl --user disable --now ludex.service >/dev/null 2>&1 || true
		else
			systemctl disable --now ludex.service >/dev/null 2>&1 || true
		fi
		rm -f "$_u_unit"
		step "removed $_u_unit"
		if [ "$_u_mode" = "user" ]; then
			systemctl --user daemon-reload >/dev/null 2>&1 || true
		else
			systemctl daemon-reload >/dev/null 2>&1 || true
		fi
	fi

	_u_files=$(record_files "$RECORD")
	_old_ifs=$IFS
	IFS='
'
	for _file in $_u_files; do
		case $_file in
			"$_u_prefix"/* | "$_u_root"/* | "$_u_env" | "$_u_unit") ;;
			*)
				step "skipped (outside the recorded paths): $_file"
				continue
				;;
		esac
		if [ -e "$_file" ]; then
			rm -f "$_file" || die 1 "could not remove $_file"
			step "removed $_file"
		fi
	done
	IFS=$_old_ifs

	rm -f "$RECORD"
	step "kept your data and configuration (env: $_u_env, root: $_u_root)"
	step "uninstalled ludex-server"
}

print_status() {
	if ! load_record; then
		printf 'ludex-server is not installed (no record at %s)\n' "$RECORD"
		exit 1
	fi
	if [ -f "$ENV_FILE" ]; then
		read_env_file "$ENV_FILE"
	fi
	merge_config
	_state="not installed"
	if [ -f "$UNIT" ] && command -v systemctl >/dev/null 2>&1; then
		if [ "$MODE" = "user" ]; then
			if systemctl --user is-active --quiet ludex.service 2>/dev/null; then
				_state="active"
			else
				_state="inactive"
			fi
		else
			if systemctl is-active --quiet ludex.service 2>/dev/null; then
				_state="active"
			else
				_state="inactive"
			fi
		fi
	fi
	printf 'ludex-server %s installed (mode: %s)\n' "$INSTALLED_VERSION" "$MODE"
	printf '  binary:      %s\n' "$BIN"
	printf '  bind:        %s\n' "$(bind_address)"
	printf '  url:         %s\n' "$(url_for_display)"
	printf '  public url:  %s\n' "${PUBLIC_URL:-none}"
	printf '  data:        %s\n' "$DATA_DIR"
	printf '  games:       %s\n' "$GAMES_DIR"
	printf '  media:       %s\n' "$MEDIA_DIR"
	printf '  env file:    %s\n' "$ENV_FILE"
	printf '  service:     %s\n' "$_state"
	printf '  setup:       %s/setup (only while no users exist)\n' "$(url_for_display)"
	exit 0
}

print_sudo_command() {
	_origin=$1
	if [ -n "$FROM_BINARY" ]; then
		printf 'ludex: this installs a system service and must run as root.\n' >&2
		printf 'ludex: re-run it explicitly with sudo:\n\n  sudo %s install%s\n\n' "$FROM_BINARY" "$REPLAY_ARGS" >&2
		printf 'ludex: or install for the current user only:\n  %s install --user%s\n' "$FROM_BINARY" "$REPLAY_ARGS" >&2
		return 0
	fi
	if [ -z "$_origin" ] || [ ! -f "$_origin" ]; then
		_origin=""
	fi
	printf 'ludex: this installs a system service and must run as root.\n' >&2
	printf 'ludex: re-run it explicitly with sudo:\n\n' >&2
	if [ -n "$_origin" ]; then
		printf '  sudo sh %s%s\n\n' "$_origin" "$REPLAY_ARGS" >&2
	else
		printf '  curl -fsSL https://github.com/%s/releases/latest/download/install-server.sh -o /tmp/install-server.sh\n' "$REPO" >&2
		printf '  sudo sh /tmp/install-server.sh%s\n\n' "$REPLAY_ARGS" >&2
	fi
	printf 'ludex: or install for the current user only:\n  sh %s --user%s\n' "${_origin:-install-server.sh}" "$REPLAY_ARGS" >&2
}

# --- arguments -------------------------------------------------------------

append_replay() {
	REPLAY_ARGS="$REPLAY_ARGS${1}"
}

while [ $# -gt 0 ]; do
	case $1 in
		--version)
			[ $# -ge 2 ] || die 2 "usage error: --version needs a version (see --help)"
			WANT_VERSION=$(normalize_version "$2")
			VERSION_GIVEN=1
			append_replay " --version $2"
			shift 2
			;;
		--version=*)
			WANT_VERSION=$(normalize_version "${1#*=}")
			VERSION_GIVEN=1
			append_replay " --version ${1#*=}"
			shift
			;;
		--prefix)
			[ $# -ge 2 ] || die 2 "usage error: --prefix needs a path (see --help)"
			PREFIX=$2
			PREFIX_GIVEN=1
			append_replay " --prefix '$2'"
			shift 2
			;;
		--prefix=*)
			PREFIX=${1#*=}
			PREFIX_GIVEN=1
			append_replay " --prefix '$PREFIX'"
			shift
			;;
		--bind)
			[ $# -ge 2 ] || die 2 "usage error: --bind needs an address (see --help)"
			FLAG_BIND=$2
			ANY_CONFIG=1
			append_replay " --bind $2"
			shift 2
			;;
		--bind=*)
			FLAG_BIND=${1#*=}
			ANY_CONFIG=1
			append_replay " --bind $FLAG_BIND"
			shift
			;;
		--port)
			[ $# -ge 2 ] || die 2 "usage error: --port needs a number (see --help)"
			FLAG_PORT=$2
			PORT_GIVEN=1
			ANY_CONFIG=1
			append_replay " --port $2"
			shift 2
			;;
		--port=*)
			FLAG_PORT=${1#*=}
			PORT_GIVEN=1
			ANY_CONFIG=1
			append_replay " --port $FLAG_PORT"
			shift
			;;
		--data-dir)
			[ $# -ge 2 ] || die 2 "usage error: --data-dir needs a path (see --help)"
			FLAG_DATA=$2
			DATA_GIVEN=1
			ANY_CONFIG=1
			append_replay " --data-dir '$2'"
			shift 2
			;;
		--data-dir=*)
			FLAG_DATA=${1#*=}
			DATA_GIVEN=1
			ANY_CONFIG=1
			append_replay " --data-dir '$FLAG_DATA'"
			shift
			;;
		--games-dir)
			[ $# -ge 2 ] || die 2 "usage error: --games-dir needs a path (see --help)"
			FLAG_GAMES=$2
			GAMES_GIVEN=1
			ANY_CONFIG=1
			append_replay " --games-dir '$2'"
			shift 2
			;;
		--games-dir=*)
			FLAG_GAMES=${1#*=}
			GAMES_GIVEN=1
			ANY_CONFIG=1
			append_replay " --games-dir '$FLAG_GAMES'"
			shift
			;;
		--media-dir)
			[ $# -ge 2 ] || die 2 "usage error: --media-dir needs a path (see --help)"
			FLAG_MEDIA=$2
			MEDIA_GIVEN=1
			ANY_CONFIG=1
			append_replay " --media-dir '$2'"
			shift 2
			;;
		--media-dir=*)
			FLAG_MEDIA=${1#*=}
			MEDIA_GIVEN=1
			ANY_CONFIG=1
			append_replay " --media-dir '$FLAG_MEDIA'"
			shift
			;;
		--public-url)
			[ $# -ge 2 ] || die 2 "usage error: --public-url needs a URL (see --help)"
			FLAG_PUBLIC=$2
			PUBLIC_GIVEN=1
			ANY_CONFIG=1
			append_replay " --public-url '$2'"
			shift 2
			;;
		--public-url=*)
			FLAG_PUBLIC=${1#*=}
			PUBLIC_GIVEN=1
			ANY_CONFIG=1
			append_replay " --public-url '$FLAG_PUBLIC'"
			shift
			;;
		--config)
			[ $# -ge 2 ] || die 2 "usage error: --config needs a file (see --help)"
			CONFIG_FILE=$2
			CONFIG_GIVEN=1
			ANY_CONFIG=1
			append_replay " --config '$2'"
			shift 2
			;;
		--config=*)
			CONFIG_FILE=${1#*=}
			CONFIG_GIVEN=1
			ANY_CONFIG=1
			append_replay " --config '$CONFIG_FILE'"
			shift
			;;
		--user)
			USER_MODE=1
			append_replay " --user"
			shift
			;;
		--service)
			SERVICE=1
			SERVICE_GIVEN=1
			ANY_CONFIG=1
			append_replay " --service"
			shift
			;;
		--no-service)
			SERVICE=0
			SERVICE_GIVEN=1
			ANY_CONFIG=1
			append_replay " --no-service"
			shift
			;;
		--yes | --non-interactive)
			YES=1
			shift
			;;
		--status)
			ACTION="status"
			shift
			;;
		--upgrade)
			ACTION="upgrade"
			shift
			;;
		--uninstall)
			ACTION="uninstall"
			shift
			;;
		--print-config)
			ACTION="print-config"
			shift
			;;
		--from-binary)
			[ $# -ge 2 ] || die 2 "usage error: --from-binary needs a path (see --help)"
			FROM_BINARY=$2
			shift 2
			;;
		--from-binary=*)
			FROM_BINARY=${1#*=}
			shift
			;;
		--help | -h)
			usage
			exit 0
			;;
		*)
			usage >&2
			die 2 "usage error: unknown argument '$1'"
			;;
	esac
done

# --- mode and existing configuration --------------------------------------

HOSTNAME=$(hostname 2>/dev/null || uname -n)

if [ "$ACTION" = "uninstall" ] || [ "$ACTION" = "status" ]; then
	[ "$VERSION_GIVEN" = 0 ] || die 2 "usage error: --$ACTION cannot be combined with --version"
	[ "$PORT_GIVEN" = 0 ] || die 2 "usage error: --$ACTION cannot be combined with --port"
	[ "$DATA_GIVEN" = 0 ] || die 2 "usage error: --$ACTION cannot be combined with --data-dir"
	[ "$GAMES_GIVEN" = 0 ] || die 2 "usage error: --$ACTION cannot be combined with --games-dir"
	[ "$MEDIA_GIVEN" = 0 ] || die 2 "usage error: --$ACTION cannot be combined with --media-dir"
	[ "$PUBLIC_GIVEN" = 0 ] || die 2 "usage error: --$ACTION cannot be combined with --public-url"
	[ "$CONFIG_GIVEN" = 0 ] || die 2 "usage error: --$ACTION cannot be combined with --config"
	[ "$PREFIX_GIVEN" = 0 ] || die 2 "usage error: --$ACTION cannot be combined with --prefix"
	[ "$SERVICE_GIVEN" = 0 ] || die 2 "usage error: --$ACTION cannot be combined with --service"
fi
if [ "$ACTION" = "print-config" ]; then
	[ "$VERSION_GIVEN" = 0 ] || die 2 "usage error: --print-config cannot be combined with --version"
fi
if [ -n "$FROM_BINARY" ] && [ "$VERSION_GIVEN" = 1 ] && [ "$ACTION" != "upgrade" ]; then
	die 2 "usage error: --from-binary cannot be combined with --version"
fi

if [ "$USER_MODE" = 0 ] && [ "$(id -u)" -ne 0 ] && [ -f "$DATA_HOME/ludex/install.json" ]; then
	# An existing --user install is upgraded without asking for --user again.
	USER_MODE=1
fi

TMP=$(mktemp -d "${TMPDIR:-/tmp}/ludex-server-install.XXXXXX")
trap 'rm -rf "$TMP"' EXIT

layout

if [ "$ACTION" = "status" ]; then
	print_status
fi

if [ "$ACTION" = "uninstall" ]; then
	if [ "$MODE" = "root" ] && [ "$(id -u)" -ne 0 ]; then
		printf 'ludex: removing a system install needs root:\n  sudo sh %s --uninstall\n' "${ORIGIN:-install-server.sh}" >&2
		exit 2
	fi
	need sed
	need awk
	do_uninstall
	exit 0
fi

# Installed values first, then --config, then the flags.
if load_record; then
	:
fi
if [ -f "$ENV_FILE" ]; then
	read_env_file "$ENV_FILE"
fi
if [ "$CONFIG_GIVEN" = 1 ]; then
	[ -f "$CONFIG_FILE" ] || die 2 "usage error: config file not found: $CONFIG_FILE"
	read_env_file "$CONFIG_FILE"
fi
merge_config

if [ "$ACTION" = "print-config" ]; then
	print_config
	exit 0
fi

# --- install / upgrade -----------------------------------------------------

if [ "$ACTION" = "upgrade" ] && [ -z "$INSTALLED_VERSION" ]; then
	die 1 "no install recorded at $RECORD; run the installer without --upgrade first"
fi

if [ "$MODE" = "root" ] && [ "$(id -u)" -ne 0 ]; then
	print_sudo_command "$ORIGIN"
	exit 2
fi

# Interactive only when nothing configures the run and both ends are a TTY.
if [ "$YES" = 0 ] && [ "$ANY_CONFIG" = 0 ] && [ "$ACTION" != "upgrade" ]; then
	if [ "${LUDEX_ASSUME_TTY:-0}" = 1 ] || { [ -t 0 ] && [ -t 1 ]; }; then
		trap 'printf "\nludex: cancelled\n" >&2; exit 130' INT
		interactive
	fi
fi

_arch=${LUDEX_ARCH_OVERRIDE:-$(uname -m)}
case $_arch in
	x86_64 | amd64) ;;
	*) die 2 "unsupported architecture: $_arch — Ludex publishes x86_64 (amd64) Linux server builds only" ;;
esac

validate_config

need curl
need base64
need sha256sum
need awk
need sed
need grep
need tar
need mktemp
need date
need dirname

# `ludex-server install --upgrade` is a real upgrade: the binary delegated with
# --from-binary, but the target release is downloaded and verified as usual.
if [ "$ACTION" = "upgrade" ]; then
	FROM_BINARY=""
fi

if [ -n "$FROM_BINARY" ]; then
	[ -f "$FROM_BINARY" ] || die 1 "binary not found: $FROM_BINARY"
	VERSION=$("$FROM_BINARY" --version 2>/dev/null | awk '{ print $NF }' || true)
	case $VERSION in
		'' | *[!0-9A-Za-z.-]*) VERSION=${INSTALLED_VERSION:-unknown} ;;
	esac
	step "installing $FROM_BINARY (version $VERSION), no download"
else
	if [ "$WANT_VERSION" = "latest" ]; then
		if fetch "$BASE_URL/releases/latest/download/latest.json" "$TMP/latest.json"; then
			_ver=$(json_value "$TMP/latest.json" version)
		else
			_ver=""
		fi
		if [ -z "$_ver" ] && fetch "$API_URL" "$TMP/release.json"; then
			_ver=$(json_value "$TMP/release.json" tag_name)
			_ver=${_ver#v}
		fi
		[ -n "$_ver" ] || die 1 "could not resolve the latest release tag (network or GitHub API); pass --version"
		VERSION=$_ver
	else
		VERSION=$WANT_VERSION
	fi
	TAG="v$VERSION"
	ASSET="ludex-server-${TAG}-x86_64-unknown-linux-gnu.tar.gz"
	TAG_URL="$BASE_URL/releases/download/$TAG"
	step "version $VERSION, tag $TAG"

	if ! printf '%s' "$PUBKEY_B64" | base64 -d >"$TMP/ludex.pub"; then
		die 1 "the pinned minisign key is not valid base64"
	fi
	PUB_KEY=$(sed -n '2p' "$TMP/ludex.pub")
	case $PUB_KEY in
		RW*) ;;
		*) die 1 "the pinned minisign key is malformed" ;;
	esac

	download "$TAG_URL/SHA256SUMS" "$TMP/SHA256SUMS" "SHA256SUMS"
	if command -v minisign >/dev/null 2>&1; then
		download "$TAG_URL/SHA256SUMS.sig" "$TMP/SHA256SUMS.sig" "SHA256SUMS.sig"
		decode_signature "$TMP/SHA256SUMS.sig" "$TMP/SHA256SUMS.minisig"
		verify_minisign "$TMP/SHA256SUMS" "$TMP/SHA256SUMS.minisig" "SHA256SUMS"
	else
		printf 'ludex: minisign is not installed: only the SHA-256 of the tarball will be checked,\n' >&2
		printf 'ludex: not the publisher signature. Install minisign and rerun for a verified install,\n' >&2
		printf 'ludex: or verify by hand: minisign -Vm SHA256SUMS -P '\''%s'\'' -x SHA256SUMS.minisig\n' "$PUB_KEY" >&2
	fi
	download "$TAG_URL/$ASSET" "$TMP/$ASSET" "$ASSET"
	verify_asset_sha "$TMP/$ASSET" "$ASSET"
	mkdir -p "$TMP/extract"
	tar -xzf "$TMP/$ASSET" -C "$TMP/extract" || die 1 "could not extract $ASSET"
	[ -f "$TMP/extract/ludex-server" ] || die 1 "$ASSET does not contain ludex-server"
	FROM_BINARY="$TMP/extract/ludex-server"
fi

mkdir -p "$PREFIX/bin" "$DATA_DIR" "$GAMES_DIR" "$MEDIA_DIR"
step "directories ready"

# New inode, then rename: a running server keeps the old binary.
if [ "$FROM_BINARY" != "$BIN" ]; then
	cp "$FROM_BINARY" "$PREFIX/bin/.ludex-server.new"
	chmod 0755 "$PREFIX/bin/.ludex-server.new"
	mv -f "$PREFIX/bin/.ludex-server.new" "$BIN"
	step "installed $BIN"
else
	chmod 0755 "$BIN"
	step "reinstalled $BIN"
fi
if [ -f "$TMP/extract/ludex-backup" ]; then
	cp "$TMP/extract/ludex-backup" "$PREFIX/bin/.ludex-backup.new"
	chmod 0755 "$PREFIX/bin/.ludex-backup.new"
	mv -f "$PREFIX/bin/.ludex-backup.new" "$BACKUP_BIN"
	step "installed $BACKUP_BIN"
fi

write_env

if [ "$MODE" = "root" ]; then
	ensure_service_user
	chown -R ludex:ludex "$DATA_DIR" "$MEDIA_DIR"
	chown ludex:ludex "$GAMES_DIR"
	step "owned the data directories by ludex:ludex (files already in games keep their owner)"
fi

FILES=$BIN
if [ "$SERVICE" = 1 ] && ! command -v systemctl >/dev/null 2>&1; then
	step "systemd is not installed: skipped the service unit"
	SERVICE=0
fi
if [ "$SERVICE" = 1 ]; then
	write_unit
	FILES=$(printf '%s\n%s' "$FILES" "$UNIT")
	enable_service
else
	step "no systemd unit installed"
fi
if [ -f "$BACKUP_BIN" ]; then
	FILES=$(printf '%s\n%s' "$FILES" "$BACKUP_BIN")
fi
write_record "$FILES"

printf '\nludex-server %s installed at %s\n' "$VERSION" "$BIN"
printf '  data:    %s\n' "$DATA_DIR"
printf '  env:     %s\n' "$ENV_FILE"
printf '  url:     %s\n' "$(url_for_display)"
printf '  first run: open /setup to create the first admin account (setup is only\n'
printf '             available while no users exist).\n'
if [ "$SERVICE" = 1 ]; then
	printf '  service: %s\n' "$SERVICE_NOTE"
else
	printf '  start:   %s\n' "$BIN"
fi
case ":${PATH:-}:" in
	*":$PREFIX/bin:"*) ;;
	*) printf '  note:    %s is not on PATH\n' "$PREFIX/bin" ;;
esac
exit 0

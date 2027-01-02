#!/usr/bin/env sh
# Happy Hare Console
# Installer
#
# Copyright (C) 2022-2026  moggieuk#6538 (discord)
#                          moggieuk@hotmail.com
#
# Goal: Download the latest release of the Console, serve it from an nginx site of its own, beside
#       Mainsail/Fluidd, register it with Moonraker's update manager, which updates it from then on, and
#       add it to Mainsail's navigation
#
# (\_/)
# ( *,*)
# (")_(") Happy Hare Ready
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# The site shares no files with other web UIs, so removing it never affects them.
# Only the few commands that need root use sudo.
#
# Environment (for testing and unusual layouts):
#   NGINX_DIR (/etc/nginx)  NGINX_BIN (nginx)  NGINX_ARGS (extra args for nginx -t)
#   SUDO (sudo, or empty when root)  NO_RELOAD (skip the nginx reload and the Moonraker restart)
#   SYSTEMCTL_BIN (systemctl)  MOONRAKER_SERVICE (moonraker)
#   CONSOLE_DIR (folder the release is put in and served from, ~/happy-hare-console)
#   CONSOLE_ZIP (a release zip to install instead of downloading one)
#   MOONRAKER_CONF (moonraker.conf to register with)
#
HERE=$(cd "$(dirname "$0")" && pwd -P)
NGINX_DIR="${NGINX_DIR:-/etc/nginx}"
NGINX_BIN="${NGINX_BIN:-nginx}"
SYSTEMCTL_BIN="${SYSTEMCTL_BIN:-systemctl}"
MOONRAKER_SERVICE="${MOONRAKER_SERVICE:-moonraker}"
REPO=moggieuk/Happy-Hare-Console
CONSOLE_DIR="${CONSOLE_DIR:-${HOME}/happy-hare-console}"
CONFIG_DIR="${HOME}/printer_data/config"
UPSTREAM_PORT=7125
FIRST_PORT=8090
PORT_GIVEN=
ACTION=install
CHANNEL=stable
NAME=happy-hare-console
SITE="${NGINX_DIR}/sites-available/${NAME}"
LINK="${NGINX_DIR}/sites-enabled/${NAME}"
SECTION="[update_manager ${NAME}]"
NAVI_TITLE="Happy Hare"
ADDRESS=
RELEASE_URL="https://github.com/${REPO}/releases/latest/download/${NAME}.zip"
if [ -z "${SUDO+x}" ]; then
    if [ "$(id -u)" = 0 ]; then SUDO=; else SUDO=sudo; fi
fi

if [ -t 1 ] && command -v tput >/dev/null 2>&1; then
    C_OFF=$(tput -Txterm-256color sgr0)
    C_INFO=$(tput -Txterm-256color setaf 6)
    C_NOTICE=$(tput -Txterm-256color bold)$(tput -Txterm-256color setaf 2)
    C_WARNING=$(tput -Txterm-256color setaf 3)
    C_ERROR=$(tput -Txterm-256color bold)$(tput -Txterm-256color setaf 1)
fi

say() { echo "$*"; }
info() { echo "${C_INFO:-}$*${C_OFF:-}"; }
notice() { echo "${C_NOTICE:-}$*${C_OFF:-}"; }
warn() { echo "${C_WARNING:-}$*${C_OFF:-}"; }
fail() { echo "${C_ERROR:-}$*${C_OFF:-}" >&2; exit 1; }

usage() {
    echo "Usage: $0 [options]"
    echo "  (no options) download the Console, serve it from this printer and register it for updates"
    echo "  -b install the newest release, pre-releases included, and follow the beta channel"
    echo "  -u uninstall: remove the nginx site, the update manager entry and the downloaded Console"
    echo "  -p <port> first port to try for the Console (default ${FIRST_PORT})"
    echo "  -m <port> Moonraker's port (default ${UPSTREAM_PORT})"
    echo "  -c <dir> non-default klipper config directory (holding moonraker.conf)"
    echo "  -a <host> name or address browsers reach this printer by, for the link in Mainsail's navigation"
    echo "  -y automatically answer yes to all y/n prompts"
    exit "${1:-0}"
}

have_nginx() {
    [ -d "${NGINX_DIR}/sites-available" ] && [ -d "${NGINX_DIR}/sites-enabled" ] &&
        command -v "${NGINX_BIN}" >/dev/null 2>&1
}

# Ports other sites already listen on, one per line (ours excluded)
used_ports() {
    for f in "${NGINX_DIR}/nginx.conf" "${NGINX_DIR}"/conf.d/*.conf "${NGINX_DIR}"/sites-enabled/*; do
        [ -f "${f}" ] || continue
        [ "$(basename "${f}")" = "${NAME}" ] && continue
        sed -n 's/^[[:space:]]*listen[[:space:]]\{1,\}\(\[[^]]*\]:\)\{0,1\}\([0-9]\{1,\}\).*/\2/p' "${f}"
    done
}

choose_port() {
    if [ -z "${PORT_GIVEN}" ] && [ -r "${SITE}" ]; then
        port=$(sed -n 's/^[[:space:]]*listen[[:space:]]\{1,\}\([0-9]\{1,\}\);.*/\1/p' "${SITE}" | head -n 1)
        [ -n "${port}" ] && { echo "${port}"; return; }
    fi
    taken=$(used_ports)
    port=${FIRST_PORT}
    while echo "${taken}" | grep -qx "${port}"; do port=$((port + 1)); done
    echo "${port}"
}

render() { # <console_dir> <port>
    sed -e "s#%ROOT%#$1#g" -e "s#%PORT%#$2#g" -e "s#%UPSTREAM%#${UPSTREAM_PORT}#g" "${HERE}/nginx/${NAME}.conf"
}

reload_nginx() {
    [ -n "${NO_RELOAD:-}" ] && return 0
    ${SUDO} "${SYSTEMCTL_BIN}" reload nginx 2>/dev/null || ${SUDO} "${NGINX_BIN}" -s reload
}

# Moonraker reads its update manager entries only when it starts
restart_moonraker() {
    if [ -z "${NO_RELOAD:-}" ]; then
        info "Restarting Moonraker..."
        ${SUDO} "${SYSTEMCTL_BIN}" restart "${MOONRAKER_SERVICE}" 2>/dev/null && return 0
    fi
    warn "Restart Moonraker for the update manager to follow the change."
}

check_readable() { # <console_dir>
    user=$(sed -n 's/^[[:space:]]*user[[:space:]]\{1,\}\([A-Za-z0-9_.-]\{1,\}\).*/\1/p' "${NGINX_DIR}/nginx.conf" 2>/dev/null | head -n 1)
    user=${user:-www-data}
    id "${user}" >/dev/null 2>&1 || return 0
    if ! ${SUDO} -u "${user}" test -r "$1/index.html" 2>/dev/null; then
        warn "nginx (user '${user}') cannot read $1. Usually the home directory is private;" \
            "allow it to be traversed with:  chmod o+x ~"
    fi
}

address() {
    [ -n "${ADDRESS}" ] && { echo "${ADDRESS}"; return; }
    host=$(hostname -I 2>/dev/null | awk '{print $1}')
    echo "${host:-$(hostname)}"
}

confirm() {
    [ -n "${F_YES:-}" ] && return 0
    printf '%s [y/N] ' "${C_WARNING:-}$1${C_OFF:-}"
    read -r yn || return 1
    case "${yn}" in y | Y | yes) return 0 ;; *) return 1 ;; esac
}

# The built Console is a release zip, as Moonraker's update manager expects of a web client: the folder it is
# unpacked into holds release_info.json, which is how an install of ours is known
download() { # <url> <file>
    if command -v curl >/dev/null 2>&1; then curl -fsSL -o "$2" "$1"; else wget -q -O "$2" "$1"; fi
}

# The latest stable release, or with -b the newest of any kind, which GitHub lists first
release_url() {
    [ "${CHANNEL}" = stable ] && { echo "${RELEASE_URL}"; return; }
    list=$(mktemp) || return 1
    download "https://api.github.com/repos/${REPO}/releases?per_page=1" "${list}" &&
        sed -n "s/.*\"browser_download_url\": *\"\([^\"]*\/${NAME}\.zip\)\".*/\1/p" "${list}" | head -n 1
    rm -f "${list}"
}

fetch_console() { # <console_dir>
    [ -f "$1/index.html" ] && [ -f "$1/release_info.json" ] && return 0
    zip=${CONSOLE_ZIP:-}
    downloaded=
    if [ -z "${zip}" ]; then
        zip=$(mktemp) || fail "Cannot create a temporary file"
        downloaded=${zip}
        url=$(release_url)
        info "Downloading ${url:-the Console}"
        [ -n "${url}" ] && download "${url}" "${zip}" || { rm -f "${zip}"; fail "Unable to download the Console"; }
    fi
    mkdir -p "$1" || fail "Cannot create $1"
    if command -v unzip >/dev/null 2>&1; then unzip -qo "${zip}" -d "$1"; else python3 -m zipfile -e "${zip}" "$1"; fi
    unpacked=$?
    [ -n "${downloaded}" ] && rm -f "${downloaded}"
    [ "${unpacked}" = 0 ] && [ -f "$1/index.html" ] || fail "Unable to unpack the Console into $1"
}

# The folder is written as Mainsail's and Fluidd's are, from the home directory
update_entry() {
    case ${CONSOLE_DIR} in
    "${HOME}"/*) path="~${CONSOLE_DIR#"${HOME}"}" ;;
    *) path=${CONSOLE_DIR} ;;
    esac
    echo "${SECTION}"
    echo "type: web"
    # A line of its own: not every reader of the file takes a comment after a value
    [ "${CHANNEL}" = stable ] && echo "# set channel to \`beta\` for latest features under development"
    echo "channel: ${CHANNEL}"
    echo "repo: ${REPO}"
    echo "path: ${path}"
}

register_updates() {
    if [ ! -f "${MOONRAKER_CONF}" ]; then
        warn "No ${MOONRAKER_CONF}. To update the Console from Mainsail/Fluidd, add this to moonraker.conf:"
        update_entry
        return 0
    fi
    grep -qxF "${SECTION}" "${MOONRAKER_CONF}" && return 0
    { echo; update_entry; } >>"${MOONRAKER_CONF}"
    info "Added ${SECTION} to ${MOONRAKER_CONF}"
    restart_moonraker
}

unregister_updates() {
    [ -f "${MOONRAKER_CONF}" ] && grep -qxF "${SECTION}" "${MOONRAKER_CONF}" || return 0
    tmp=$(mktemp) || fail "Cannot create a temporary file"
    awk -v section="${SECTION}" '
        $0 == section { skip = 1; blank = ""; next }
        skip && /^\[/ { skip = 0 }
        skip { next }
        /^[[:space:]]*$/ { blank = blank $0 "\n"; next }
        { printf "%s", blank; blank = ""; print }
        END { printf "%s", blank }
    ' "${MOONRAKER_CONF}" >"${tmp}" && cat "${tmp}" >"${MOONRAKER_CONF}"
    rm -f "${tmp}"
    info "Removed ${SECTION} from ${MOONRAKER_CONF}"
    restart_moonraker
}

# Mainsail draws the entries of .theme/navi.json, in the config folder, in its navigation. The file is a list
# that other tools and the user add to as well, so only the Console's entry, known by its title, is touched.
# Exits 0 when the file was changed, 3 when it needed no change, and 2 when it is not such a list, having
# printed the entry
navigation() { # add <href> | remove
    python3 - "${NAVI}" "${NAVI_TITLE}" "$@" <<'EOF'
import json
import os
import sys

path, title, action = sys.argv[1:4]
ICON = (
    'M18.05,21L15.32,16.26C15.32,14.53 14.25,13.42 12.95,13.42C12.05,13.42 11.27,13.92 10.87,14.66C11.2,14.47 '
    '11.59,14.37 12,14.37C13.3,14.37 14.36,15.43 14.36,16.73C14.36,18.04 13.31,19.11 12,19.11H15.3V21H6.79C6.55,21 '
    '6.3,20.91 6.12,20.72C5.75,20.35 5.75,19.75 6.12,19.38V19.38L6.62,18.88C6.28,18.73 6,18.5 5.72,18.26C5.5,18.76 '
    '5,19.11 4.42,19.11C3.64,19.11 3,18.47 3,17.68C3,16.9 3.64,16.26 4.42,16.26L4.89,16.34V14.37C4.89,11.75 7,9.63 '
    '9.63,9.63H9.65C11.77,9.64 13.42,10.47 13.42,9.16C13.42,8.23 13.62,7.86 13.96,7.34C13.23,7 12.4,6.79 11.53,6.79'
    'C11,6.79 10.58,6.37 10.58,5.84C10.58,5.41 10.86,5.05 11.25,4.93L10.58,4.89C10.06,4.89 9.63,4.47 9.63,3.95C9.63,'
    '3.42 10.06,3 10.58,3H11.53C13.63,3 15.47,4.15 16.46,5.85L16.74,5.84C17.45,5.84 18.11,6.07 18.65,6.45L19.1,6.83'
    'C21.27,8.78 21,10.1 21,10.11C21,11.39 19.94,12.44 18.65,12.44L18.16,12.39V12.47C18.16,13.58 17.68,14.57 16.93,'
    '15.27L20.24,21H18.05M18.16,7.74C17.63,7.74 17.21,8.16 17.21,8.68C17.21,9.21 17.63,9.63 18.16,9.63C18.68,9.63 '
    '19.11,9.21 19.11,8.68C19.11,8.16 18.68,7.74 18.16,7.74Z'
)


def ours(entry):
    return isinstance(entry, dict) and entry.get('title') == title


entry = None
if action == 'add':
    # Between Mainsail's Webcam (20) and Console (30). Mainsail 2.20.0 and later shows an 'embed' entry in a
    # frame inside its own page
    entry = {'title': title, 'href': sys.argv[4], 'target': 'embed', 'position': 26, 'icon': ICON}
try:
    with open(path) as file:
        entries = json.load(file)
except FileNotFoundError:
    entries = []
except (OSError, ValueError):
    entries = None
if not isinstance(entries, list):
    if entry:
        print(json.dumps([entry], indent=2))
    sys.exit(2)

if entry:
    # An entry already there keeps what the user has made of it: only its address is brought up to date
    found = [old for old in entries if ours(old)]
    if not found:
        result = entries + [entry]
    elif found[0].get('href') == entry['href']:
        sys.exit(3)
    else:
        found[0]['href'] = entry['href']
        result = entries
else:
    result = [old for old in entries if not ours(old)]
    if len(result) == len(entries):
        sys.exit(3)

folder = os.path.dirname(path)
if result:
    os.makedirs(folder, exist_ok=True)
    with open(path, 'w') as file:
        json.dump(result, file, indent=2)
        file.write('\n')
else:
    os.remove(path)
    try:
        os.rmdir(folder)
    except OSError:
        pass
EOF
}

register_navigation() { # <port>
    [ -d "$(dirname "${MOONRAKER_CONF}")" ] || return 0
    # Framed in Mainsail's page the Console takes the frame's whole width, whatever its own setting
    entry=$(navigation add "http://$(address):$1/?expand=true")
    case $? in
    0) info "Added the Console to Mainsail's navigation (${NAVI}). Reload Mainsail to see it." ;;
    3) ;;
    *)
        warn "${NAVI} could not be read as a list of navigation entries, so it was left alone."
        [ -n "${entry}" ] && { warn "To have the Console in Mainsail's navigation, it would hold:"; say "${entry}"; }
        ;;
    esac
}

unregister_navigation() {
    [ -f "${NAVI}" ] || return 0
    navigation remove && info "Removed the Console from Mainsail's navigation (${NAVI})"
    return 0
}

do_install() {
    console=${CONSOLE_DIR}
    if ! have_nginx; then
        warn "The Console needs a web server and nginx was not found (or is not laid out like a Debian install)."
        warn "See README.md: 'Other ways to host it' for installing nginx or serving the folder yourself."
        return 0
    fi
    port=$(choose_port)
    info "Serving ${console} on port ${port}, proxying Moonraker on port ${UPSTREAM_PORT}"
    confirm "This uses sudo to write ${SITE}, reload nginx and restart Moonraker. Continue?" || { say "Nothing changed."; return 0; }
    fetch_console "${console}"
    tmp=$(mktemp) || fail "Cannot create a temporary file"
    render "${console}" "${port}" >"${tmp}"
    previous=
    if [ -f "${SITE}" ]; then previous=$(mktemp); ${SUDO} cat "${SITE}" >"${previous}"; fi
    # mktemp's file is private: the site is left readable, as nginx's own sites are
    ${SUDO} cp "${tmp}" "${SITE}" && ${SUDO} chmod 644 "${SITE}" && ${SUDO} ln -sf "${SITE}" "${LINK}" ||
        { rm -f "${tmp}" "${previous}"; fail "Unable to write the nginx site"; }
    rm -f "${tmp}"
    if ! output=$(${SUDO} "${NGINX_BIN}" ${NGINX_ARGS:-} -t 2>&1); then
        if [ -n "${previous}" ]; then ${SUDO} cp "${previous}" "${SITE}"; else ${SUDO} rm -f "${LINK}" "${SITE}"; fi
        rm -f "${previous}"
        echo "${output}" >&2
        fail "nginx rejected the configuration, so nothing was changed."
    fi
    rm -f "${previous}"
    reload_nginx || fail "nginx could not be reloaded"
    check_readable "${console}"
    register_updates
    register_navigation "${port}"
    notice "The Console is at http://$(address):${port}/"
}

do_remove() {
    unregister_updates
    unregister_navigation
    if [ -f "${CONSOLE_DIR}/release_info.json" ]; then
        info "Removing ${CONSOLE_DIR}"
        rm -rf "${CONSOLE_DIR}"
    fi
    [ -e "${SITE}" ] || [ -L "${LINK}" ] || return 0
    info "Removing the Console's nginx site"
    ${SUDO} rm -f "${LINK}" "${SITE}"
    if output=$(${SUDO} "${NGINX_BIN}" ${NGINX_ARGS:-} -t 2>&1); then
        reload_nginx
    else
        echo "${output}" >&2
    fi
}

while getopts "buyhp:m:c:a:" arg; do
    case ${arg} in
    b) CHANNEL=beta ;;
    u) ACTION=remove ;;
    y) F_YES=y ;;
    p) FIRST_PORT=${OPTARG} PORT_GIVEN=y ;;
    m) UPSTREAM_PORT=${OPTARG} ;;
    c) CONFIG_DIR=${OPTARG} ;;
    a) ADDRESS=${OPTARG} ;;
    h) usage ;;
    *) usage 1 ;;
    esac
done
for number in "${FIRST_PORT}" "${UPSTREAM_PORT}"; do
    case ${number} in '' | *[!0-9]*) fail "A port must be a number, not '${number}'" ;; esac
done
MOONRAKER_CONF="${MOONRAKER_CONF:-${CONFIG_DIR}/moonraker.conf}"
NAVI="$(dirname "${MOONRAKER_CONF}")/.theme/navi.json"

case ${ACTION} in
install) do_install ;;
remove) do_remove ;;
esac

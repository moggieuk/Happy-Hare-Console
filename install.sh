#!/usr/bin/env sh
# Happy Hare Console
# Installer
#
# Copyright (C) 2022-2026  moggieuk#6538 (discord)
#                          moggieuk@hotmail.com
#
# Goal: Download the latest release of the Console, serve it from an nginx site of its own, beside
#       Mainsail/Fluidd, and register it with Moonraker's update manager, which updates it from then on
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
    notice "The Console is at http://$(address):${port}/"
}

do_remove() {
    unregister_updates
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

while getopts "buyhp:m:c:" arg; do
    case ${arg} in
    b) CHANNEL=beta ;;
    u) ACTION=remove ;;
    y) F_YES=y ;;
    p) FIRST_PORT=${OPTARG} PORT_GIVEN=y ;;
    m) UPSTREAM_PORT=${OPTARG} ;;
    c) CONFIG_DIR=${OPTARG} ;;
    h) usage ;;
    *) usage 1 ;;
    esac
done
for number in "${FIRST_PORT}" "${UPSTREAM_PORT}"; do
    case ${number} in '' | *[!0-9]*) fail "A port must be a number, not '${number}'" ;; esac
done
MOONRAKER_CONF="${MOONRAKER_CONF:-${CONFIG_DIR}/moonraker.conf}"

case ${ACTION} in
install) do_install ;;
remove) do_remove ;;
esac

#!/usr/bin/env bash
# BeadSpec+ in the browser, for WSL and Linux servers. Needs no desktop and no administrator rights.
#
#   headless.sh install [--projects-in DIR]... [--project DIR]... [--port PORT] [--version X.Y.Z | --archive FILE]
#       --projects-in finds the projects inside a folder by itself, also those that you add later.
#       Without any folder, it looks in ~/projects, ~/Projects, ~/code, ~/dev and ~/workspaces.
#       --write-project DIR grants editor access only to the listed folders. Repeat for more.
#       --read-only revokes every editor grant. Either option invalidates old editor links.
#   headless.sh editor-link       the private editor link, only after an explicit grant
#   headless.sh update            the newest release, with the same projects and the same link
#   headless.sh link              the address to open, with its token
#   headless.sh status
#   headless.sh uninstall         removes the program, the service and the settings, never a project
#
# It installs into the home folder and runs as a service of the user:
#   ~/.local/share/beadspec-server    the program and its web files
#   ~/.config/beadspec-server         projects, port and token
#   ~/.config/systemd/user/beadspec-server.service
set -euo pipefail

REPO=https://github.com/danmarc247/BeadSpecPlus
NAME=beadspec-server
PROGRAM_DIR=${XDG_DATA_HOME:-$HOME/.local/share}/$NAME
CONFIG_DIR=${XDG_CONFIG_HOME:-$HOME/.config}/$NAME
UNIT_DIR=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
UNIT=$UNIT_DIR/$NAME.service
PROGRAM=$PROGRAM_DIR/current/$NAME
TOKEN=$CONFIG_DIR/token
EDITOR_TOKEN=$CONFIG_DIR/editor-token
GRANTS=$CONFIG_DIR/write-projects

fail() { echo "error: $*" >&2; exit 1; }
usage() {
  [ -f "$0" ] || fail "say what to do, for example: curl ... | bash -s -- install"
  sed -n '2,/^set -/{/^set -/d;s/^# \{0,1\}//;p}' "$0"
}
has_systemd() { command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; }
port() { cat "$CONFIG_DIR/port" 2>/dev/null || echo 43173; }
link() { "$PROGRAM" --link --port "$(port)" --token-file "$TOKEN"; }

# The folders of the settings as options, each written by the function $1.
project_options() {
  local list option folder
  for list in projects-in:--projects-in projects:--project; do
    option=${list#*:}
    while IFS= read -r folder; do
      [ -z "$folder" ] || printf ' %s %s' "$option" "$("$1" "$folder")"
    done < "$CONFIG_DIR/${list%%:*}"
  done
  if [ -s "$GRANTS" ]; then
    printf ' --write-token-file %s' "$("$1" "$EDITOR_TOKEN")"
    while IFS= read -r folder; do
      printf ' --write-project %s' "$("$1" "$folder")"
    done < "$GRANTS"
  fi
}
for_shell() { printf '%q' "$1"; }

# In a unit file, a percent sign, a backslash and a quote have a meaning of their own.
quoted() { local text=${1//\\/\\\\}; text=${text//\"/\\\"}; text=${text//%/%%}; printf '"%s"' "${text//\$/\$\$}"; }

write_unit() {
  local start
  start="$(quoted "$PROGRAM") --port $(port) --token-file $(quoted "$TOKEN")$(project_options quoted)"
  mkdir -p "$UNIT_DIR"
  cat > "$UNIT" <<EOF
[Unit]
Description=BeadSpec+ in the browser

[Service]
ExecStart=$start
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
EOF
}

# Puts the archive into $1.
download() {
  local target=$1 version=$2 file
  command -v curl >/dev/null || fail "curl is missing"
  [ "$(uname -s) $(uname -m)" = "Linux x86_64" ] ||
    fail "there is a finished program for Linux on x86_64 only. Build it from source: $REPO#install-or-build-from-source"
  if [ -z "$version" ]; then
    version=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "$REPO/releases/latest")
    version=${version##*/v}
  fi
  file=${NAME}_${version}_linux_x86_64.tar.gz
  echo "Downloading BeadSpec+ $version"
  curl -fsSL -o "$target/$file" "$REPO/releases/download/v$version/$file" || fail "release $version has no $file"
  curl -fsSL -o "$target/$file.sha256" "$REPO/releases/download/v$version/$file.sha256" || fail "release $version has no checksum"
  (cd "$target" && sha256sum --check --quiet "$file.sha256") || fail "the download is damaged: wrong checksum"
  mv "$target/$file" "$target/archive.tar.gz"
}

is_answering() {
  local token reply
  read -r token 2>/dev/null < "$TOKEN" || [ -n "${token:-}" ] || return 1
  [[ $token =~ ^[0-9a-fA-F]{64,}$ ]] || return 1
  # Keep the token out of argv, curl configuration and proxy requests.
  reply=$(curl -q --noproxy '*' -fsS --max-time 5 --max-filesize 4096 -H @- -w '%{http_code}' \
    "http://127.0.0.1:$(port)/api/health" 2>/dev/null <<< "Authorization: Bearer $token") || return 1
  # The server serializes this small, flat object without whitespace.
  [[ $reply == '{'*'}200' && $reply == *'"status":"ok"'* &&
     $reply == *'"service":"beadspec-web-companion"'* && $reply == *'"spa_available":true'* ]]
}

wait_for_server() {
  for _ in $(seq 40); do
    if systemctl --user is-active --quiet "$NAME" && is_answering; then return 0; fi
    sleep 0.5
  done
  return 1
}

# Keep the old symlink, unit and settings (including token permissions) private
# until the replacement answers. A reinstall may replace the same version.
save_installation() {
  MANAGED=false
  WAS_ACTIVE=false
  WAS_ENABLED=false
  if has_systemd; then
    MANAGED=true
    if systemctl --user is-active --quiet "$NAME"; then WAS_ACTIVE=true; fi
    if systemctl --user is-enabled --quiet "$NAME"; then WAS_ENABLED=true; fi
  elif [ -f "$UNIT" ]; then
    fail "cannot update the managed service while user systemd is unavailable"
  fi
  if [ -L "$PROGRAM_DIR/current" ]; then cp -a "$PROGRAM_DIR/current" "$WORK/current"; fi
  if [ -d "$CONFIG_DIR" ]; then cp -a "$CONFIG_DIR" "$WORK/config"; fi
  if [ -f "$UNIT" ]; then cp -a "$UNIT" "$WORK/unit"; fi
  trap 'restore_installation' EXIT
}

restore_installation() {
  local result=$? failed=false
  set +e
  if "$MANAGED" && [ -f "$UNIT" ]; then
    systemctl --user stop "$NAME" 2>/dev/null || failed=true
    if ! "$WAS_ENABLED"; then systemctl --user disable --quiet "$NAME" 2>/dev/null || failed=true; fi
  fi
  # The staged directory disappears only once its move into place succeeds.
  if [ ! -d "$WORK/files" ]; then rm -rf "${PROGRAM_DIR:?}/${INSTALLED:?}" || failed=true; fi
  if [ -d "$WORK/replaced" ]; then mv "$WORK/replaced" "$PROGRAM_DIR/$INSTALLED" || failed=true; fi
  rm -f "$PROGRAM_DIR/current" || failed=true
  if [ -L "$WORK/current" ]; then cp -a "$WORK/current" "$PROGRAM_DIR/current" || failed=true; fi
  rm -f "$CONFIG_DIR"/{port,projects,projects-in,token,write-projects,editor-token} || failed=true
  if [ -d "$WORK/config" ]; then
    cp -a "$WORK/config/." "$CONFIG_DIR/" || failed=true
  else
    rmdir "$CONFIG_DIR" 2>/dev/null
  fi
  if "$MANAGED"; then
    if [ -f "$WORK/unit" ]; then cp -a "$WORK/unit" "$UNIT" || failed=true
    else rm -f "$UNIT" || failed=true; fi
    systemctl --user daemon-reload || failed=true
    if "$WAS_ACTIVE"; then
      systemctl --user reset-failed "$NAME" 2>/dev/null
      if ! systemctl --user restart "$NAME" || ! wait_for_server; then failed=true; fi
    fi
  fi
  if "$failed"; then
    echo "error: automatic recovery failed. Check the user service and backups in $WORK" >&2
  else
    rm -rf "$WORK"
    echo "Installation failed. Restored the previous state." >&2
  fi
  exit "$result"
}

valid_version() {
  [[ $1 =~ ^[0-9]+[.][0-9]+[.][0-9]+([-+][a-zA-Z0-9.+-]+)?$ ]]
}

installed_release() {
  valid_version "$1" && [ ! -L "$PROGRAM_DIR/$1" ] &&
    [ -x "$PROGRAM_DIR/$1/$NAME" ] && [ -f "$PROGRAM_DIR/$1/dist/index.html" ]
}

put_in_place() {
  local archive=$1 version=$2 work new
  mkdir -p "$PROGRAM_DIR"
  if [ -e "$PROGRAM_DIR/current" ] && [ ! -L "$PROGRAM_DIR/current" ]; then
    fail "refusing to replace an unknown file or folder at $PROGRAM_DIR/current"
  fi
  # Global, so that it is also removed when the script fails later.
  WORK=$(mktemp -d "$PROGRAM_DIR/new.XXXXXX"); work=$WORK
  trap 'rm -rf "$WORK"' EXIT
  if [ -n "$archive" ]; then cp "$archive" "$work/archive.tar.gz"; else download "$work" "$version"; fi
  mkdir "$work/files"
  tar -xzf "$work/archive.tar.gz" -C "$work/files" --strip-components=1 --no-same-owner
  [ -f "$work/files/dist/index.html" ] || fail "the archive has no web files"
  new=$("$work/files/$NAME" --version) || fail "the program does not start on this system"
  new=${new##* }
  valid_version "$new" || fail "invalid server version"
  if [ -e "$PROGRAM_DIR/$new" ] || [ -L "$PROGRAM_DIR/$new" ]; then
    installed_release "$new" || fail "refusing to replace an unknown folder at $PROGRAM_DIR/$new"
  fi
  INSTALLED=$new
  save_installation
  if [ -e "$PROGRAM_DIR/$new" ]; then mv "$PROGRAM_DIR/$new" "$WORK/replaced"; fi
  mv "$work/files" "$PROGRAM_DIR/$new"
  ln -sfn "$new" "$PROGRAM_DIR/current"
}

start() {
  if ! "$MANAGED"; then
    echo "This system has no systemd for users, so nothing starts the server by itself. Start it with:"
    printf '  %q --port %s --token-file %q' "$PROGRAM" "$(port)" "$TOKEN"
    project_options for_shell
    printf '\nIn WSL, systemd is switched on with these lines in /etc/wsl.conf and "wsl --shutdown" in Windows:\n  [boot]\n  systemd=true\n'
    return
  fi
  write_unit
  systemctl --user daemon-reload
  systemctl --user enable --quiet "$NAME"
  systemctl --user restart "$NAME"
  if ! wait_for_server; then
    journalctl --user -u "$NAME" -n 15 --no-pager >&2 || true
    fail "the server does not answer on port $(port)"
  fi
  # Without this, the service stops when the last session of the user ends.
  loginctl enable-linger "$(id -un)" 2>/dev/null ||
    echo "note: to keep it running after you sign out, run: sudo loginctl enable-linger $(id -un)"
  echo "BeadSpec+ $INSTALLED is running. Open this link, and keep it to yourself:"
  link
  echo "Later: $PROGRAM_DIR/current/headless.sh link | status | update | uninstall"
}

install_command() {
  local projects=() folders=() editors=() revoke=false archive= version= new_port= project name
  while [ $# -gt 0 ]; do
    case $1 in
      --project|--projects-in|--write-project|--port|--version|--archive) [ -n "${2:-}" ] || fail "$1 needs a value" ;;&
      --project|--projects-in|--write-project)
        project=$(realpath -e -- "$2" 2>/dev/null) && [ -d "$project" ] || fail "there is no folder $2"
        case $project in *$'\n'*) fail "the name of a folder has a line break" ;; esac
        case $1 in
          --project) projects+=("$project") ;;
          --write-project) editors+=("$project") ;;
          --projects-in) folders+=("$project") ;;
        esac
        shift 2 ;;
      --read-only) revoke=true; shift ;;
      --port)
        [[ $2 =~ ^[0-9]{1,5}$ ]] && ((10#$2 >= 1024 && 10#$2 <= 65535)) || fail "the port has to be between 1024 and 65535"
        new_port=$2; shift 2 ;;
      --version) version=${2#v}; shift 2 ;;
      --archive) archive=$2; shift 2 ;;
      *) fail "unknown option $1" ;;
    esac
  done
  [ "$(id -u)" != 0 ] || fail "run this as your own user, not as root"
  if "$revoke" && [ ${#editors[@]} -gt 0 ]; then fail "choose --read-only or --write-project"; fi
  put_in_place "$archive" "$version"
  mkdir -p "$CONFIG_DIR"
  chmod 700 "$CONFIG_DIR"
  # A previous editor must never inherit new grants. Plain upgrades keep the link.
  if "$revoke" || [ ${#editors[@]} -gt 0 ]; then
    rm -f "$GRANTS" "$EDITOR_TOKEN"
    if ! "$revoke"; then printf '%s\n' "${editors[@]}" > "$GRANTS"; fi
  fi
  [ -z "$new_port" ] || echo "$new_port" > "$CONFIG_DIR/port"
  # Named folders replace the earlier ones. Without any, those stay.
  if [ $((${#projects[@]} + ${#folders[@]})) != 0 ] || [ ! -e "$CONFIG_DIR/projects" ]; then
    if [ $((${#projects[@]} + ${#folders[@]})) = 0 ]; then
      for name in projects Projects code dev workspaces; do
        [ ! -d "$HOME/$name" ] || folders+=("$HOME/$name")
      done
      [ ${#folders[@]} != 0 ] || echo "note: no folder with projects was found. Name one with --projects-in"
    fi
    printf '%s\n' "${folders[@]}" > "$CONFIG_DIR/projects-in"
    printf '%s\n' "${projects[@]}" > "$CONFIG_DIR/projects"
  fi
  start
  trap - EXIT
  # Only retire the previous release. Recovery backups and unrelated files stay.
  local previous
  previous=$(readlink "$WORK/current" || true)
  if [ "$previous" != "$INSTALLED" ] && installed_release "$previous"; then
    rm -rf "${PROGRAM_DIR:?}/$previous"
  fi
  rm -rf "${WORK:?}"
}

status_command() {
  [ -x "$PROGRAM" ] || fail "BeadSpec+ is not installed here"
  "$PROGRAM" --version
  local result=0
  if is_answering; then echo "It answers on http://localhost:$(port)"; else echo "It does not answer on port $(port)"; result=1; fi
  echo "Projects:$(project_options for_shell)"
  return "$result"
}

uninstall_command() {
  if has_systemd; then systemctl --user disable --now --quiet "$NAME" 2>/dev/null || true; fi
  rm -f "$UNIT"
  if has_systemd; then systemctl --user daemon-reload; fi
  rm -rf "$PROGRAM_DIR" "$CONFIG_DIR"
  echo "BeadSpec+ for the browser is removed. Your projects were not changed."
}

main() {
  local command=${1:-help}
  [ $# = 0 ] || shift
  case $command in
    install|update|uninstall)
      # Outside the program directory so uninstall never unlinks a held lock.
      mkdir -p "${PROGRAM_DIR%/*}"
      exec 9>>"$PROGRAM_DIR.lock"
      flock -n 9 || fail "another BeadSpec+ installation or removal is in progress"
      ;;
  esac
  case $command in
    install) install_command "$@" ;;
    update) [ -d "$CONFIG_DIR" ] || fail "BeadSpec+ is not installed here"; install_command "$@" ;;
    editor-link)
      [ -s "$GRANTS" ] && [ -f "$EDITOR_TOKEN" ] || fail "no editor link. Start with --write-project first"
      "$PROGRAM" --link --port "$(port)" --token-file "$EDITOR_TOKEN" ;;
    link) [ -x "$PROGRAM" ] || fail "BeadSpec+ is not installed here"; link ;;
    status) status_command ;;
    uninstall) uninstall_command ;;
    help|--help|-h) usage ;;
    *) fail "unknown command $command. See: headless.sh help" ;;
  esac
}

# In a function, so that a download that breaks off does not run half of the script.
main "$@"

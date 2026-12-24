//! The shell scripts that run on the computer of the city. They are sent as input, so a token
//! in them is in no process list; inside, only builtin commands handle the values.

/// Everything the Slack service reads from the environment of Gas City's background service.
pub(super) const NAMES: [&str; 6] = [
    "SLACK_BOT_TOKEN",
    "SLACK_APP_TOKEN",
    "SLACK_WORKSPACE_ID",
    "SLACK_CHANNEL_INBOUND_TARGET",
    "GC_CITY_NAME",
    "GC_API_BASE_URL",
];

/// Expects `$city_path`, `$ours` and the search path.
pub(super) const COMMON: &str = r#"
export DO_NOT_TRACK=1 GC_DISABLE_USAGE_METRICS=1
gc_home=${GC_HOME:-$HOME/.gc}
secrets=$gc_home/secrets.env
: "${XDG_RUNTIME_DIR:=/run/user/$(id -u)}"
if [ -d "$XDG_RUNTIME_DIR" ]; then export XDG_RUNTIME_DIR; else unset XDG_RUNTIME_DIR; fi
city=$(cd "$city_path" 2>/dev/null && pwd -P) || city=

# Graphviz has another program with this name.
find_gc() {
  gc=
  IFS=:
  for dir in $PATH; do
    unset IFS
    if [ -f "$dir/gc" ] && [ -x "$dir/gc" ]; then
      case $("$dir/gc" version --json 2>/dev/null) in
        *'"version"'*) gc=$dir/gc; return 0 ;;
      esac
    fi
  done
  unset IFS
  return 1
}

# The file of the background service that belongs to this Gas City home.
find_unit() {
  unit=
  set +f
  if [ "$(uname -s)" = Darwin ]; then
    manager=launchd
    for file in "$HOME"/Library/LaunchAgents/com.gascity.supervisor*.plist; do
      if [ -f "$file" ] && grep -qF "<string>$gc_home</string>" "$file"; then unit=$file; fi
    done
  else
    manager=none
    if systemctl --user show-environment >/dev/null 2>&1; then manager=systemd; fi
    for file in "${XDG_CONFIG_HOME:-$HOME/.config}"/systemd/user/gascity-supervisor*.service; do
      if [ -f "$file" ] && grep -qxF "Environment=GC_HOME=\"$gc_home\"" "$file"; then unit=$file; fi
    done
  fi
  set -f
}

# Sets $value to the stored value of $1.
stored() {
  value=
  [ -f "$secrets" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    line=${line#"${line%%[![:space:]]*}"}
    case $line in 'export '*) line=${line#export } ;; esac
    case $line in
      "$1="*)
        value=${line#*=}
        value=${value%"${value##*[![:space:]]}"}
        case $value in
          \"*\") value=${value#\"}; value=${value%\"} ;;
          \'*\') value=${value#\'}; value=${value%\'} ;;
        esac ;;
    esac
  done <"$secrets"
}

# Does the background service have the value $2 for $1?
in_unit() {
  [ -n "$unit" ] || return 1
  key=
  while IFS= read -r line || [ -n "$line" ]; do
    if [ "$line" = "Environment=$1=\"$2\"" ]; then return 0; fi
    if [ -n "$key" ]; then
      case $line in *"<string>$2</string>"*) return 0 ;; esac
    fi
    key=
    case $line in *"<key>$1</key>"*) key=1 ;; esac
  done <"$unit"
  return 1
}
"#;

/// Answers in parts: `P <name> <bytes>` and the text.
pub(super) const PARTS: &str = r#"
part() {
  body=$(cat; printf x)
  body=${body%x}
  printf 'P %s %s\n' "$1" "$(printf '%s' "$body" | wc -c | tr -d ' ')"
  printf '%s\n' "$body"
}
say() { printf '%s' "$2" | part "$1"; }
"#;

pub(super) const INSPECT: &str = r#"
say zone "$(date +%z)"
say city "$city"
[ -n "$city" ] && [ -f "$city/city.toml" ] || { say end ''; exit 0; }
tools=
for tool in go jq curl git; do
  if command -v "$tool" >/dev/null 2>&1; then tools="$tools $tool"; fi
done
# The Slack service looks here as well.
for go in /opt/homebrew/bin/go /usr/local/go/bin/go /usr/local/bin/go /usr/bin/go "$HOME/go/bin/go"; do
  if [ -x "$go" ]; then tools="$tools go"; fi
done
say tools "$tools"
# Without the developer tools, python3 of macOS only opens a window that offers them.
if command -v python3 >/dev/null 2>&1 &&
   { [ "$(command -v python3)" != /usr/bin/python3 ] || [ "$(uname -s)" != Darwin ] || xcode-select -p >/dev/null 2>&1; } &&
   python3 -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null; then say python yes; fi
find_unit
say manager "$manager"
say unit "$unit"
if [ -n "$unit" ]; then
  case $(sed -n '/GC_API_BASE_URL/{$!N;p;}' "$unit") in
    '') if grep -q GC_SUPERVISOR_API_BASE_URL "$unit"; then say address set; fi ;;
    */v0/city/*) say address set ;;
    *) say address unscoped ;;
  esac
fi
say secrets "$secrets"
applied=yes
kept=
for name in $ours; do
  stored "$name"
  if [ -z "$value" ]; then continue; fi
  case $name in
    *_TOKEN) kept="$kept$name=
" ;;
    *) kept="$kept$name=$value
" ;;
  esac
  in_unit "$name" "$value" || applied=no
done
value=
say kept "$kept"
say applied "$applied"
if [ -f "$secrets" ]; then
  mode=$(ls -ld "$secrets")
  case $mode in ????------*) say private yes ;; *) say private no ;; esac
fi
[ ! -f "$gc_home/cities.toml" ] || part cities <"$gc_home/cities.toml"
[ ! -f "$gc_home/supervisor.toml" ] || part supervisor <"$gc_home/supervisor.toml"
[ ! -f "$city/.gc/site.toml" ] || part site <"$city/.gc/site.toml"
part city_file <"$city/city.toml"
state=$city/.gc/slack-channel
[ ! -f "$state/channel_mappings.json" ] || part channels <"$state/channel_mappings.json"
log=$city/.gc/services/slack-channel/logs/service.log
[ ! -f "$log" ] || tail -c 65536 "$log" | part log
if find_gc; then
  say gc "$gc"
  cd "$city" || exit 1
  config=$("$gc" --city "$city" config show --json 2>/dev/null)
  say config "$config"
  case $config in
    *discord*)
      "$gc" discord status --json --limit 1 2>/dev/null | part discord
      "$gc" --city "$city" agent list --json 2>/dev/null | part agents ;;
  esac
  "$gc" --city "$city" service list --json 2>/dev/null | part services
fi
say end ''
"#;

/// Replaces the lines of `$ours` in the stored values with `$lines`.
pub(super) const STORE: &str = r#"
store() {
  umask 077
  if [ -L "$secrets" ]; then
    echo "$secrets is a link. Nothing was saved, because the file it points to can be in a shared folder." >&2
    return 1
  fi
  mkdir -p "$gc_home" || return 1
  if command -v git >/dev/null 2>&1 &&
     [ "$(git -C "$gc_home" rev-parse --is-inside-work-tree 2>/dev/null)" = true ] &&
     ! git -C "$gc_home" check-ignore -q secrets.env 2>/dev/null; then
    echo "$gc_home is in a Git repository that does not ignore secrets.env. Nothing was saved." >&2
    return 1
  fi
  temporary=$(mktemp "$gc_home/.secrets.XXXXXX") || return 1
  trap 'rm -f "$temporary"' EXIT
  {
    if [ -f "$secrets" ]; then
      while IFS= read -r line || [ -n "$line" ]; do
        name=${line#"${line%%[![:space:]]*}"}
        case $name in 'export '*) name=${name#export } ;; esac
        case " $replace " in *" ${name%%=*} "*) continue ;; esac
        printf '%s\n' "$line"
      done <"$secrets"
    fi
    printf '%s' "$lines"
  } >"$temporary" || return 1
  if [ -s "$temporary" ]; then
    chmod 600 "$temporary" && mv -f "$temporary" "$secrets"
  else
    rm -f "$secrets"
  fi
}
"#;

/// Gives Gas City's background service the stored values and keeps those it has.
/// `gc supervisor install` writes the file of the service again from its environment, so the
/// environment is put together from the present file. A value that cannot be carried over
/// stops everything.
pub(super) const REFRESH: &str = r#"
unescape() {
  rest=$value
  value=
  while :; do
    case $rest in
      *\\*)
        value=$value${rest%%\\*}
        rest=${rest#*\\}
        case $rest in
          \\*) value=$value\\; rest=${rest#\\} ;;
          \"*) value=$value\"; rest=${rest#\"} ;;
          *) return 1 ;;
        esac ;;
      *) value=$value$rest; return 0 ;;
    esac
  done
}

replace_all() {
  rest=$value
  value=
  while :; do
    case $rest in
      *"$1"*) value=$value${rest%%"$1"*}$2; rest=${rest#*"$1"} ;;
      *) value=$value$rest; return 0 ;;
    esac
  done
}

keep() {
  case " GC_HOME XDG_RUNTIME_DIR GC_SUPERVISOR_PRESERVE_SESSIONS_ON_SIGNAL $ours " in
    *" $1 "*) return 0 ;;
  esac
  export "$1=$value"
  names=$names,$1
}

refresh() {
  if [ -z "$unit" ]; then
    echo "The background service of Gas City was not found." >&2
    return 1
  fi
  for name in $(env | sed -n 's/^\([A-Z_][A-Z0-9_]*\)=.*/\1/p'); do
    case " HOME USER LOGNAME SHELL TMPDIR PATH GC_HOME XDG_RUNTIME_DIR XDG_CONFIG_HOME DBUS_SESSION_BUS_ADDRESS DO_NOT_TRACK GC_DISABLE_USAGE_METRICS PWD " in
      *" $name "*) ;;
      *) unset "$name" 2>/dev/null ;;
    esac
  done
  names=
  lost=
  key=
  inside=
  while IFS= read -r line || [ -n "$line" ]; do
    if [ "$manager" = launchd ]; then
      case $line in
        *'<key>EnvironmentVariables</key>'*) inside=1; continue ;;
        *'</dict>'*) inside= ;;
      esac
      [ -n "$inside" ] || continue
      if [ -n "$key" ]; then
        case $line in
          *'<string>'*'</string>'*) ;;
          *) lost="$lost $key"; key=; continue ;;
        esac
        value=${line#*<string>}
        value=${value%</string>*}
        replace_all '&lt;' '<'
        replace_all '&gt;' '>'
        replace_all '&quot;' '"'
        replace_all '&apos;' "'"
        replace_all '&amp;' '&'
        keep "$key"
        key=
      else
        case $line in *'<key>'*'</key>'*) key=${line#*<key>}; key=${key%</key>*} ;; esac
      fi
      continue
    fi
    case $line in Environment=*=*) ;; *) continue ;; esac
    line=${line#Environment=}
    name=${line%%=*}
    value=${line#*=}
    case $name in *[!A-Za-z0-9_]*) continue ;; esac
    case $value in \"*\") value=${value#\"}; value=${value%\"} ;; esac
    if unescape; then keep "$name"; else lost="$lost $name"; fi
  done <"$unit"
  if [ -n "$lost" ]; then
    echo "The background service was not changed. These values have a form that BeadSpec+ cannot keep:$lost" >&2
    return 1
  fi
  found=$gc
  find_gc || gc=$found
  GC_SUPERVISOR_ENV=$(printf '%s' "$ours" | tr ' ' ',')$names
  export GC_SUPERVISOR_ENV
  "$gc" supervisor install
}
"#;

/// Writes `$new_config` when city.toml still has the text `$old_config`.
pub(super) const WRITE_CITY: &str = r#"
write_city() {
  config=$city/city.toml
  if [ "$(cat "$config"; printf x)" != "${old_config}x" ]; then
    echo "city.toml was changed in the meantime. Try again." >&2
    return 1
  fi
  if [ -L "$config" ]; then printf '%s' "$new_config" >"$config"; return; fi
  copy=$(mktemp "$city/.city.toml.XXXXXX") || return 1
  cp -p "$config" "$copy" && printf '%s' "$new_config" >"$copy" && mv -f "$copy" "$config"
}
"#;

pub(super) const INSPECT_GITHUB: &str = r#"
say city "$city"
[ -n "$city" ] && [ -f "$city/city.toml" ] || { say end ''; exit 0; }
tools=
for tool in python3 openssl; do
  if command -v "$tool" >/dev/null 2>&1; then tools="$tools $tool"; fi
done
say tools "$tools"
[ ! -f "$gc_home/cities.toml" ] || part cities <"$gc_home/cities.toml"
[ ! -f "$gc_home/supervisor.toml" ] || part supervisor <"$gc_home/supervisor.toml"
[ ! -f "$city/.gc/site.toml" ] || part site <"$city/.gc/site.toml"
part city_file <"$city/city.toml"
rules=$city/config/github-intake/rules.toml
[ ! -f "$rules" ] || part rules <"$rules"
if find_gc; then
  cd "$city" || exit 1
  "$gc" --city "$city" service list --json 2>/dev/null | part services
  "$gc" --city "$city" agent list --json 2>/dev/null | part agents
  "$gc" github status 2>&1 | part status
fi
say end ''
"#;

/// Writes `$new` when the rules of the GitHub pack still have the text `$old`.
pub(super) const WRITE_RULES: &str = r#"
write_rules() {
  file=$city/config/github-intake/rules.toml
  now=
  if [ -f "$file" ]; then now=$(cat "$file"; printf x); now=${now%x}; fi
  if [ "$now" != "$old" ]; then
    echo "The rules were changed in the meantime. Try again." >&2
    return 1
  fi
  mkdir -p "${file%/*}" || return 1
  if [ -L "$file" ]; then printf '%s' "$new" >"$file"; return; fi
  copy=$(mktemp "$file.XXXXXX") || return 1
  if [ -f "$file" ]; then cp -p "$file" "$copy"; else chmod 644 "$copy"; fi &&
    printf '%s' "$new" >"$copy" && mv -f "$copy" "$file"
}
"#;

/// Takes one entry out of the settings of the Discord pack. The arguments are the keys that lead
/// to it. The lock is the one that the programs of the pack use.
pub(super) const DISCORD_FORGET: &str = r#"
discord_forget() {
  python3 - "$city/.gc/services/discord/data" "$@" <<'PYTHON'
import fcntl, json, os, sys, tempfile
folder, *keys, last = sys.argv[1:]
path = os.path.join(folder, "config.json")
with open(os.path.join(folder, "locks", "config.lock"), "a") as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    with open(path, encoding="utf-8") as file:
        config = part = json.load(file)
    for key in keys:
        part = part[key]
    del part[last]
    handle, copy = tempfile.mkstemp(dir=folder)
    with os.fdopen(handle, "w", encoding="utf-8") as file:
        json.dump(config, file, indent=2, sort_keys=True)
        file.write("\n")
    os.chmod(copy, 0o640)
    os.replace(copy, path)
PYTHON
}
"#;

/// The pack has no command that removes a channel, so its entry is taken out of the file.
pub(super) const FORGET_CHANNEL: &str = r#"
forget_channel() {
  file=$city/.gc/slack-channel/channel_mappings.json
  copy=$(mktemp "$file.XXXXXX") || return 1
  jq --arg key "$1" 'del(.[$key])' "$file" >"$copy" && chmod 600 "$copy" && mv -f "$copy" "$file"
}
"#;

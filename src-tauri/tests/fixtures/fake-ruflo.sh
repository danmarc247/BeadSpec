#!/bin/sh
# Stands in for Ruflo 3.88. It works on the .fake-ruflo folder of the folder it runs in,
# as the real one works on that folder's .swarm. Each call is one line in `calls`.
data="$PWD/.fake-ruflo"
printf 'autostart=%s|%s\n' "$RUFLO_DAEMON_AUTOSTART" "$(printf '%s|' "$@" | tr '\n' ' ')" >> "$data/calls"

for arg in "$@"; do
  case "$arg" in
    --key=*) key="${arg#--key=}" ;;
    --embeddings) texts=1 ;;
  esac
done

echo "AgentDB: a warning that is not part of the answer" >&2
if [ -f "$data/$2.error" ]; then
  echo "[DEBUG] Command: memory $2" >&2
  cat "$data/$2.error" >&2
  exit 1
fi
case "$2" in
  list)
    if [ -n "$texts" ] && [ -f "$data/list-texts" ]; then cat "$data/list-texts"; else cat "$data/list"; fi ;;
  retrieve) printf '{"key":"ignored","content":"Text of %s"}\n' "$key" ;;
  search) echo; cat "$data/search" ;;
  store)
    # The characters that Ruflo refuses in a key.
    case "$key" in
      *[\;\&\|\`\$\(\)\{\}\<\>\!\#\\]* | *\[* | *\]*)
        echo "[DEBUG] Command: memory store" >&2
        echo "[ERROR] Key contains disallowed characters" >&2
        exit 1 ;;
    esac
    echo "stored" ;;
  delete) echo "deleted" ;;
  *) echo "ruflo v3.88.1" ;;
esac

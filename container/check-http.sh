#!/usr/bin/env bash
# Probe the server without placing the private token in process arguments or CI output.
set -euo pipefail
url="http://127.0.0.1:${1:?port}"
token=${2:?token file}
project=${3:?fixture project path}
get() {
  printf 'Authorization: Bearer %s\n' "$(cat "$token")" |
    curl -q --noproxy '*' --max-time 60 -fsS -H @- "$@"
}
get --retry 8 --retry-connrefused --retry-delay 1 "$url/api/health" |
  jq -e '.status == "ok" and .spa_available and .observed_projects == 1'
[[ $(curl -q --noproxy '*' --max-time 10 -sS -o /dev/null -w '%{http_code}' "$url/api/projects") == 401 ]]
get "$url/api/projects" | jq -e --arg path "$project" \
  'any(.data.projects[]; .project_path == $path and .has_beads and .connected and .open_count == 1)'
get -H 'Content-Type: application/json' --data "$(jq -cn --arg projectPath "$project" '{projectPath: $projectPath}')" \
  "$url/api/invoke/list_tasks" | jq -e 'any(.data.tasks[]; .title == "Container smoke test")'

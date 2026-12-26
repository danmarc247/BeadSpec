//! Multi-project observation aggregation and zero-dependency fallback `/observer` UI.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use tokio::sync::RwLock;

use crate::bd::snapshot::IssueSnapshot;
use crate::db::pool::{canonical_path, ProjectRegistry};
use crate::progress::states::{ItemState, Items, Role};

use super::{MultiProjectOverview, ObservedProjectSummary};

pub(crate) async fn add_observed_project_inner(
    observed_projects: &RwLock<Vec<String>>,
    project_path: &str,
) -> Result<Vec<String>, String> {
    let trimmed = project_path.trim();
    if trimmed.is_empty() {
        return Err("Project path cannot be empty".into());
    }
    let canonical = canonical_path(trimmed)?;
    if !canonical.starts_with("ssh://") && !canonical.starts_with("wsl://") {
        let meta = tokio::fs::metadata(&canonical)
            .await
            .map_err(|err| format!("Project folder '{trimmed}' is not accessible: {err}"))?;
        if !meta.is_dir() {
            return Err(format!("'{trimmed}' is not a directory"));
        }
    }
    let mut list = observed_projects.write().await;
    if !list.iter().any(|existing| existing == &canonical) {
        list.push(canonical);
    }
    Ok(list.clone())
}

pub(crate) async fn remove_observed_project_inner(
    observed_projects: &RwLock<Vec<String>>,
    project_path: &str,
) -> Vec<String> {
    let trimmed = project_path.trim();
    let canonical = canonical_path(trimmed).unwrap_or_else(|_| trimmed.to_string());
    let mut list = observed_projects.write().await;
    list.retain(|existing| existing != &canonical && existing != trimmed);
    list.clone()
}

pub(crate) fn project_display_name(path: &str) -> String {
    Path::new(path)
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(path)
        .to_string()
}

pub(crate) fn overview_signature(overview: &MultiProjectOverview) -> String {
    use std::fmt::Write as _;
    let mut out = String::with_capacity(overview.projects.len() * 48);
    for p in &overview.projects {
        let _ = write!(
            &mut out,
            "{}:{}:{}:{}:{}:{}:{}|",
            p.project_path,
            p.revision,
            p.open_count,
            p.in_progress_count,
            p.blocked_count,
            p.closed_count,
            p.connected
        );
    }
    out
}

/// Issues that can be started now, counted like the progress view of the app.
fn count_ready(snapshot: &IssueSnapshot, now_ms: f64) -> u32 {
    let rows = snapshot.rows().filter(|row| !row.is_deleted()).collect();
    Items::new(rows, now_ms)
        .roles
        .iter()
        .filter(|role| **role == Role::Item(ItemState::Ready))
        .count() as u32
}

async fn summarize_single_project(
    registry: Arc<ProjectRegistry>,
    project_path: String,
) -> ObservedProjectSummary {
    let name = project_display_name(&project_path);
    let local_path = PathBuf::from(&project_path);
    let is_remote = project_path.starts_with("ssh://") || project_path.starts_with("wsl://");
    let has_beads = is_remote || local_path.join(".beads").is_dir();
    let has_openspec = !is_remote && local_path.join("openspec").is_dir();

    if !has_beads {
        let _ = registry.register_without_beads(&project_path).await;
        return ObservedProjectSummary {
            project_path,
            name,
            connected: true,
            has_beads: false,
            has_openspec,
            open_count: 0,
            in_progress_count: 0,
            blocked_count: 0,
            closed_count: 0,
            ready_count: 0,
            total_count: 0,
            revision: 0,
            error: None,
        };
    }

    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) => match registry.get_or_connect(&project_path, "", "").await {
            Ok(source) => source,
            Err(err) => {
                return ObservedProjectSummary {
                    project_path,
                    name,
                    connected: false,
                    has_beads,
                    has_openspec,
                    open_count: 0,
                    in_progress_count: 0,
                    blocked_count: 0,
                    closed_count: 0,
                    ready_count: 0,
                    total_count: 0,
                    revision: 0,
                    error: Some(err),
                };
            }
        },
    };

    match source.snapshot().await {
        Ok(snapshot) => {
            let mut open_count = 0u32;
            let mut in_progress_count = 0u32;
            let mut blocked_count = 0u32;
            let mut closed_count = 0u32;
            let mut total_count = 0u32;

            for row in snapshot.rows() {
                total_count = total_count.saturating_add(1);
                match row.task.status.as_str() {
                    "in_progress" => in_progress_count = in_progress_count.saturating_add(1),
                    "blocked" => blocked_count = blocked_count.saturating_add(1),
                    "closed" | "tombstone" => closed_count = closed_count.saturating_add(1),
                    _ => open_count = open_count.saturating_add(1),
                }
            }

            ObservedProjectSummary {
                project_path,
                name,
                connected: true,
                has_beads: true,
                has_openspec,
                open_count,
                in_progress_count,
                blocked_count,
                closed_count,
                ready_count: count_ready(&snapshot, chrono::Utc::now().timestamp_millis() as f64),
                total_count,
                revision: snapshot.revision,
                error: None,
            }
        }
        Err(err) => ObservedProjectSummary {
            project_path,
            name,
            connected: false,
            has_beads: true,
            has_openspec,
            open_count: 0,
            in_progress_count: 0,
            blocked_count: 0,
            closed_count: 0,
            ready_count: 0,
            total_count: 0,
            revision: 0,
            error: Some(err),
        },
    }
}

pub(crate) async fn collect_multi_project_overview(
    registry: &Arc<ProjectRegistry>,
    observed_projects: &RwLock<Vec<String>>,
) -> MultiProjectOverview {
    let paths = observed_projects.read().await.clone();
    let mut set = tokio::task::JoinSet::new();
    for (idx, path) in paths.into_iter().enumerate() {
        let reg = registry.clone();
        set.spawn(async move { (idx, summarize_single_project(reg, path).await) });
    }

    let mut indexed: Vec<(usize, ObservedProjectSummary)> = Vec::new();
    while let Some(res) = set.join_next().await {
        if let Ok(item) = res {
            indexed.push(item);
        }
    }
    indexed.sort_by_key(|(idx, _)| *idx);

    let mut total_open = 0u32;
    let mut total_in_progress = 0u32;
    let mut total_blocked = 0u32;
    let mut total_closed = 0u32;
    let mut total_issues = 0u32;

    let projects: Vec<ObservedProjectSummary> = indexed
        .into_iter()
        .map(|(_, summary)| {
            total_open = total_open.saturating_add(summary.open_count);
            total_in_progress = total_in_progress.saturating_add(summary.in_progress_count);
            total_blocked = total_blocked.saturating_add(summary.blocked_count);
            total_closed = total_closed.saturating_add(summary.closed_count);
            total_issues = total_issues.saturating_add(summary.total_count);
            summary
        })
        .collect();

    MultiProjectOverview {
        projects,
        total_open,
        total_in_progress,
        total_blocked,
        total_closed,
        total_issues,
        generated_at: chrono::Utc::now().to_rfc3339(),
    }
}

/// Built-in zero-dependency Multi-Project Web Observer UI served at `/observer`
/// and at `/` whenever no external static `dist/` directory is configured.
pub(crate) const OBSERVER_HTML: &str = r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>BeadSpec+ Multi-Project Observer</title>
<style>
  :root { color-scheme: dark; --bg: #000000; --card: #07080a; --border: #20242c; --fg: #f0f2f6; --muted: #8e96a4; --accent: #b8cdf5; --accent-fg: #09111f; --ok: #6dbd8a; --warn: #e2aa55; --err: #ee7f7a; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--fg); line-height: 1.45; }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px; border-bottom: 1px solid var(--border); background: var(--card); }
  h1 { margin: 0; font-size: 16px; font-weight: 600; }
  .muted { color: var(--muted); font-size: 12px; }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--border); font-size: 11px; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--muted); }
  .dot.live { background: var(--ok); }
  main { max-width: 1120px; margin: 0 auto; padding: 20px; display: grid; gap: 16px; }
  .bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  input { background: #101319; color: var(--fg); border: 1px solid var(--border); border-radius: 6px; padding: 7px 10px; font-size: 13px; min-width: 240px; flex: 1; }
  button { background: #232836; color: var(--fg); border: 1px solid var(--border); border-radius: 6px; padding: 7px 12px; font-size: 12px; cursor: pointer; }
  button:hover { border-color: var(--accent); }
  button.primary { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); font-weight: 600; }
  .totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; }
  .stat { background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 12px; }
  .stat .n { font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px; display: grid; gap: 10px; }
  .card.selected { border-color: var(--accent); }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .counts { display: flex; flex-wrap: wrap; gap: 8px; font-size: 12px; font-variant-numeric: tabular-nums; }
  .tasks { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px; display: grid; gap: 8px; }
  .task { display: flex; justify-content: space-between; gap: 10px; padding: 7px 0; border-top: 1px solid var(--border); font-size: 13px; }
  .err { color: var(--err); font-size: 12px; }
</style>
</head>
<body>
<header>
  <div>
    <h1>BeadSpec+ Multi-Project Observer</h1>
    <div class="muted">Loopback companion · Bearer token stays in sessionStorage</div>
  </div>
  <div class="bar">
    <span class="pill"><span id="sseDot" class="dot"></span><span id="sseLabel">Disconnected</span></span>
    <button id="refreshBtn">Refresh</button>
    <button id="signOutBtn">Change token</button>
  </div>
</header>
<main>
  <section id="authCard" class="card">
    <div><strong>Connect with session bearer token</strong></div>
    <div class="muted">Paste the token printed by <code>beadspec --server</code> or shown in Settings → Environments &amp; Web View.</div>
    <div class="bar">
      <input id="tokenInput" type="password" placeholder="64-character session bearer token" autocomplete="off">
      <button id="connectBtn" class="primary">Connect</button>
    </div>
    <div id="authError" class="err"></div>
  </section>

  <section id="appView" style="display:none;gap:16px;">
    <div class="bar">
      <input id="addPathInput" type="text" placeholder="Add project folder path to observe (e.g. /path/to/repo)">
      <button id="addProjectBtn" class="primary">Observe project</button>
    </div>
    <div id="actionError" class="err"></div>
    <div id="totals" class="totals"></div>
    <div id="projectsGrid" class="grid"></div>
    <div id="tasksPanel" class="tasks" style="display:none;"></div>
  </section>
</main>
<script>
const STORAGE_KEY = 'beadspec:companion-token';
let token = sessionStorage.getItem(STORAGE_KEY) || '';
let selectedProject = null;
let sseAbort = null;

const $ = (id) => document.getElementById(id);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

async function apiInvoke(cmd, args = {}) {
  const res = await fetch('/api/invoke/' + cmd, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
    body: JSON.stringify(args),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.status === 'error') throw new Error(body.error || ('HTTP ' + res.status));
  return body.data;
}

async function loadOverview() {
  $('actionError').textContent = '';
  const overview = await apiInvoke('get_multi_project_overview');
  $('totals').innerHTML = [
    ['Projects', overview.projects.length],
    ['Open', overview.total_open],
    ['In progress', overview.total_in_progress],
    ['Blocked', overview.total_blocked],
    ['Closed', overview.total_closed],
  ].map(([label, n]) => '<div class="stat"><div class="muted">' + label + '</div><div class="n">' + n + '</div></div>').join('');

  if (!overview.projects.length) {
    $('projectsGrid').innerHTML = '<div class="card"><div class="muted">No projects observed yet. Add a project path above or launch with <code>--project &lt;path&gt;</code>.</div></div>';
    $('tasksPanel').style.display = 'none';
    return;
  }

  $('projectsGrid').innerHTML = overview.projects.map((p) => {
    const sel = selectedProject === p.project_path ? ' selected' : '';
    const badges = [p.has_beads ? 'Beads' : null, p.has_openspec ? 'OpenSpec' : null].filter(Boolean).join(' · ');
    return '<div class="card' + sel + '">'
      + '<div class="row"><div><strong>' + esc(p.name) + '</strong><div class="muted">' + esc(p.project_path) + '</div></div>'
      + '<button data-remove="' + esc(p.project_path) + '">Remove</button></div>'
      + '<div class="muted">' + esc(badges || 'Folder') + '</div>'
      + (p.error ? '<div class="err">' + esc(p.error) + '</div>'
        : '<div class="counts"><span>Open: ' + p.open_count + '</span><span>Active: ' + p.in_progress_count + '</span><span>Blocked: ' + p.blocked_count + '</span><span>Ready: ' + p.ready_count + '</span><span>Closed: ' + p.closed_count + '</span></div>')
      + '<div class="row"><button data-inspect="' + esc(p.project_path) + '">Inspect tasks</button><span class="muted">rev ' + p.revision + '</span></div>'
      + '</div>';
  }).join('');

  $('projectsGrid').querySelectorAll('[data-remove]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const path = btn.getAttribute('data-remove');
        await apiInvoke('remove_observed_project', { projectPath: path });
        if (selectedProject === path) selectedProject = null;
        await loadOverview();
      } catch (e) { $('actionError').textContent = e.message; }
    };
  });
  $('projectsGrid').querySelectorAll('[data-inspect]').forEach((btn) => {
    btn.onclick = () => inspectProject(btn.getAttribute('data-inspect'));
  });

  if (selectedProject) await inspectProject(selectedProject);
}

async function inspectProject(projectPath) {
  selectedProject = projectPath;
  const panel = $('tasksPanel');
  panel.style.display = 'grid';
  panel.innerHTML = '<div class="muted">Loading tasks for ' + esc(projectPath) + '...</div>';
  try {
    const res = await apiInvoke('list_tasks', { projectPath });
    const open = (res.tasks || []).filter((t) => t.status !== 'closed' && t.status !== 'tombstone').slice(0, 40);
    panel.innerHTML = '<div class="row"><strong>Tasks · ' + esc(projectPath) + '</strong><span class="muted">' + open.length + ' open shown / ' + res.total_count + ' total</span></div>'
      + (open.length ? open.map((t) => '<div class="task"><span><code>' + esc(t.id) + '</code> ' + esc(t.title) + '</span><span class="pill">' + esc(t.status) + '</span></div>').join('')
        : '<div class="muted">No open tasks.</div>');
  } catch (e) {
    panel.innerHTML = '<div class="err">' + esc(e.message) + '</div>';
  }
}

function showStream(label, isLive) {
  $('sseDot').className = isLive ? 'dot live' : 'dot';
  $('sseLabel').textContent = label;
}

async function startSse(failures = 0) {
  if (sseAbort) sseAbort.abort();
  const { signal } = sseAbort = new AbortController();
  try {
    const res = await fetch('/api/events', { headers: { 'Authorization': 'Bearer ' + token }, signal });
    if (res.status === 401) return showStream('This session has ended. Sign out and enter the new token.', false);
    if (!res.ok || !res.body) throw new Error('SSE HTTP ' + res.status);
    showStream('Live', true);
    // Changes can have been missed while there was no connection.
    if (failures > 0) loadOverview().catch(() => {});
    failures = 0;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) !== -1) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        if (block.includes('event: projects-updated')) {
          loadOverview().catch(() => {});
        }
      }
    }
  } catch (_) {
    // Handled like a stream that ended.
  }
  if (signal.aborted) return;
  showStream('No connection. Trying again…', false);
  setTimeout(() => { if (!signal.aborted) startSse(failures + 1); }, Math.min(1000 * 2 ** failures, 30000));
}

async function connectWithToken(nextToken) {
  token = nextToken.trim();
  $('authError').textContent = '';
  try {
    const res = await fetch('/api/health', { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) throw new Error('Invalid session token (HTTP ' + res.status + ')');
    sessionStorage.setItem(STORAGE_KEY, token);
    $('authCard').style.display = 'none';
    $('appView').style.display = 'grid';
    await loadOverview();
    startSse();
  } catch (e) {
    $('authError').textContent = e.message;
  }
}

$('connectBtn').onclick = () => connectWithToken($('tokenInput').value);
$('refreshBtn').onclick = () => { if (token) loadOverview().catch((e) => { $('actionError').textContent = e.message; }); };
$('signOutBtn').onclick = () => {
  if (sseAbort) sseAbort.abort();
  sessionStorage.removeItem(STORAGE_KEY);
  token = '';
  $('appView').style.display = 'none';
  $('authCard').style.display = 'grid';
};
$('addProjectBtn').onclick = async () => {
  const path = $('addPathInput').value.trim();
  if (!path) return;
  try {
    await apiInvoke('add_observed_project', { projectPath: path });
    $('addPathInput').value = '';
    await loadOverview();
  } catch (e) { $('actionError').textContent = e.message; }
};

if (!token && window.location.hash && window.location.hash.startsWith('#token=')) {
  const hashToken = decodeURIComponent(window.location.hash.slice('#token='.length)).trim();
  if (hashToken) {
    token = hashToken;
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}
if (token) connectWithToken(token);
</script>
</body>
</html>
"#;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn an_issue_is_ready_when_all_its_blockers_are_closed() {
        let after = |id: &str, blocker: &str| {
            json!({
                "id": id, "title": id, "status": "open", "issue_type": "task",
                "dependencies": [{ "issue_id": id, "depends_on_id": blocker, "type": "blocks" }],
            })
        };
        let snapshot = IssueSnapshot::from_values(&[
            json!({ "id": "a-1", "title": "Done", "status": "closed", "issue_type": "task" }),
            json!({ "id": "a-2", "title": "Free", "status": "open", "issue_type": "task" }),
            after("a-3", "a-1"),
            after("a-4", "a-2"),
        ]);
        assert_eq!(count_ready(&snapshot, 0.0), 2);
    }
}

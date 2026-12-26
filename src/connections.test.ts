import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

// BeadSpec+ sends no usage statistics. These lists name everything that can open a connection.
// If a test fails, find out what is sent, to whom and what switches it on, describe it in
// docs-site/guide/privacy.md, and then add it here.

const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
const filesIn = (folder: string, ending: RegExp) => readdirSync(folder, { recursive: true, encoding: 'utf8' })
  .map(path => `${folder}/${path.replace(/\\/g, '/')}`)
  .filter(path => ending.test(path))
const sorted = (values: Iterable<string>) => [...new Set(values)].sort()

const isRustTest = (path: string) => /(?:^|[/_])(?:tests?|fake|contracts|test_programs)(?:\.rs|\/)/.test(path)
/** Rust code of the app, without comments and tests. */
const rust = filesIn('src-tauri/src', /\.rs$/).filter(path => !isRustTest(path)).map(path => ({
  path: path.replace('src-tauri/src/', ''),
  code: read(path)
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/^#\[cfg\((?:all\()?test\b[^\n]*\n(?:pub(?:\(\w+\))? )?mod \w+ \{\n[\s\S]*?^\}/gm, ''),
}))
const usesOf = (pattern: RegExp) => rust.flatMap(({ path, code }) => {
  const count = code.match(pattern)?.length ?? 0
  return count > 0 ? [`${path}: ${count}`] : []
}).sort()

/** Hosts that BeadSpec+ itself contacts, always over HTTPS. */
const CONTACTED = [
  // Newest versions of tools and of BeadSpec+: tools/latest.rs
  'registry.npmjs.org', 'formulae.brew.sh', 'api.github.com', 'raw.githubusercontent.com',
  // Signed BeadSpec+ updates via tauri-plugin-updater (commands/self_update.rs, product.rs), plus browser links and pack sources
  'github.com',
  // The list of Gas City packs: gascity/packs/catalogue.rs
  'registry.gascity.com',
  // The issue tracker that the user connects: trackers/connection.rs. Others have an address of their own.
  'api.linear.app', 'gitlab.com',
]
/** Pages that open in the browser after a click, sources of packs and tools, and addresses of this computer. */
const NAMED_ONLY = [
  'antigravity.google', 'brew.sh', 'claude.com', 'cli.github.com', 'code.claude.com', 'developers.openai.com',
  'docs.brew.sh', 'docs.gascity.com', 'docs.paradev.com', 'gascity.com', 'git-scm.com', 'herdr.dev', 'nodejs.org', 'openchamber.dev', 'opencode.ai',
  'openspec.dev', 'orca.dev', 'paradev.com', 'paseo.sh', 'pi.dev', 't3.codes', 'www.superlogical.com',
  // In code that checks addresses, and the servers of Beads and Gas City on this computer.
  '.', 'example.atlassian.net.', '127.0.0.1', '127.0.0.1:8372', 'localhost:',
]

it('the backend opens connections in the reviewed places only', () => {
  expect(usesOf(/reqwest::Client::(?:builder|new)\(\)|reqwest::(?:get|blocking)|\b(?:Tcp|Udp)(?:Stream|Socket|Listener)::(?:connect|bind)|ToSocketAddrs|lookup_host|\bupdater_builder\(/g)).toEqual([
    'bd/api.rs: 1', // `bd serve` on this computer
    'bd/api/proxy.rs: 1', // the database proxy of `bd` on this computer
    'commands/self_update.rs: 1', // signed BeadSpec+ release download on user click
    'gascity/api.rs: 1', // the supervisor of Gas City, at the address in its settings
    'gascity/contexts.rs: 2', // remote Gas City contexts in `~/.gc/contexts.toml` (HTTPS client + `lookup_host` for `tls_server_name`)
    'gascity/packs/catalogue.rs: 1', // `registry.gascity.com` and any HTTPS pack registry in `~/.gc/registries.toml`
    'tools/latest.rs: 1', // newest versions
    'trackers/client.rs: 1', // the issue tracker that the user connects
    'web_companion/mod.rs: 1', // opt-in Web View companion server bound strictly to 127.0.0.1
  ])
})

it('the backend names the reviewed hosts only', () => {
  const hosts = rust.flatMap(({ code }) => [...code.matchAll(/\b(?:https?|wss?):\/\/([^\s"'`/\\{}<>()]+)/g)].map(match => match[1]))
  expect(sorted(hosts)).toEqual(sorted([...CONTACTED, ...NAMED_ONLY]))
})

it('the guide names every host that BeadSpec+ contacts', () => {
  const guide = read('docs-site/guide/privacy.md')
  expect(CONTACTED.filter(host => !guide.includes(host))).toEqual([])
})

it('tools are started in the reviewed places only, with their usage statistics off', () => {
  expect(usesOf(/Command::new\(/g)).toEqual([
    'agent_runs/mod.rs: 1', // the test driver, a script of BeadSpec+
    'bd/api.rs: 3', // bd
    'bd/api/proxy.rs: 1', // taskkill, a part of Windows
    'bd/runner.rs: 1', // every other tool, also ssh and wsl.exe
    'cli/terminal.rs: 1', // opens a command in the user's own terminal on Windows
    'env_fix.rs: 1', // the shell of the user, to read PATH
    'gascity/contexts/auth.rs: 3', // saved credential/grant helpers (unix/windows) and credential provider (`env_clear`)
    'gitnexus/runner.rs: 1', // gitnexus
    'launch.rs: 1', // programs that the user opens, which keep their own settings
    'openspec_worktrees.rs: 2', // git and bd worktree management for OpenSpec changes
    'ssh.rs: 1', // explicit loopback-only SSH local port forward (SshForward)
    'tools/exec.rs: 1', // installers and All commands
    'wsl.rs: 2', // wsl.exe, where `wsl_exec_argv` passes the switches on
  ])
  expect(usesOf(/\.without_statistics\(\)/g)).toEqual([
    'agent_runs/mod.rs: 1',
    'bd/api.rs: 2',
    'bd/runner.rs: 1',
    'gascity/contexts/auth.rs: 1',
    'gitnexus/runner.rs: 1',
    'openspec_worktrees.rs: 2',
    'ssh.rs: 1',
    'tools/exec.rs: 1',
  ])
  expect(usesOf(/tool_privacy::assignments\(\)/g)).toEqual(['ssh.rs: 1', 'wsl.rs: 1'])
})

const lock = read('src-tauri/Cargo.lock').split('[[package]]').slice(1).map(entry => ({
  name: /name = "(.+)"/.exec(entry)![1],
  dependencies: [...(/dependencies = \[([^\]]*)\]/.exec(entry)?.[1] ?? '').matchAll(/"([^ "]+)/g)].map(match => match[1]),
}))
const STATISTICS = /analytics|telemetry|sentry|posthog|mixpanel|amplitude|bugsnag|rollbar|datadog|crash-?(?:handler|report|pad)|minidump|scarf|matomo|plausible|update-notifier/

it('the Rust libraries that can open a connection are the reviewed ones', () => {
  // A library for HTTP or another protocol needs one of these.
  const base = new Set(['socket2', 'mio', 'hyper', 'h2', 'rustls', 'native-tls', 'openssl', 'curl', 'quinn-proto', 'reqwest', 'ureq', 'tungstenite'])
  expect(sorted(lock.filter(({ dependencies }) => dependencies.some(name => base.has(name))).map(({ name }) => name))).toEqual([
    'beadspec', 'hyper-rustls', 'hyper-util', 'notify', 'quinn', 'quinn-proto', 'quinn-udp', 'reqwest',
    'rustls-platform-verifier', 'tauri', 'tauri-plugin-updater', 'tokio', 'tokio-rustls',
  ])
  expect(lock.map(({ name }) => name).filter(name => STATISTICS.test(name))).toEqual([])
})

const NETWORK = /\bfetch\s*\(|\bXMLHttpRequest\b|\bnew (?:WebSocket|EventSource|WebTransport)\b|\bsendBeacon\b|\bRTCPeerConnection\b|(?:require\(|from\s*)['"](?:node:)?(?:https?|http2|net|dgram|tls)['"]/

it('the libraries of the interface that can open a connection are the reviewed ones', () => {
  const manifest = (name: string) => JSON.parse(read(`node_modules/${name}/package.json`)) as { dependencies?: Record<string, string> }
  const shipped = new Set<string>()
  const queue = Object.keys((JSON.parse(read('package.json')) as { dependencies: Record<string, string> }).dependencies)
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    if (shipped.has(name) || !existsSync(`node_modules/${name}/package.json`)) continue
    shipped.add(name)
    queue.push(...Object.keys(manifest(name).dependencies ?? {}))
  }
  expect(shipped.size).toBeGreaterThan(100)
  expect([...shipped].filter(name => STATISTICS.test(name))).toEqual([])
  expect([...shipped].filter(name => filesIn(`node_modules/${name}`, /\.[cm]?js$/).some(path => NETWORK.test(read(path)))).sort()).toEqual([
    // Both have a method called `fetch` that opens no connection.
    '@tanstack/query-core', '@tauri-apps/api',
  ])
})

it('the interface has no code that opens a connection', () => {
  const code = filesIn('src', /\.tsx?$/).filter(path => !/\.test\.tsx?$|^src\/(?:demo|test)\//.test(path))
  expect(code.length).toBeGreaterThan(300)
  expect(code.filter(path => NETWORK.test(read(path)))).toEqual([
    'src/components/task-detail/dependencyGraph.ts', // a parameter called `fetch`
  ])
})

it('the web view may load only what comes with the app', () => {
  const config = JSON.parse(read('src-tauri/tauri.conf.json')) as { app: { security: { csp: string } } }
  const sources = Object.fromEntries(config.app.security.csp.split(';').map(rule => {
    const [name, ...values] = rule.trim().split(/\s+/)
    return [name, values]
  }))
  // The `localhost` names are how Tauri reaches the backend and local files on Windows.
  expect(sources).toEqual({
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'asset:', 'https://asset.localhost'],
    'connect-src': ['ipc:', 'http://ipc.localhost'],
  })
  const permissions = filesIn('src-tauri/capabilities', /\.json$/).flatMap(path => (JSON.parse(read(path)) as { permissions: string[] }).permissions)
  expect(permissions.filter(permission => /^(?:http|websocket|upload|updater|shell):/.test(permission))).toEqual([])
})

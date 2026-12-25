#!/usr/bin/env node
/**
 * Non-destructive dependency and security advisory check across npm (Bun) and Cargo.
 * Prints a summary table and exits cleanly (0) unless --fail-on-advisory is passed.
 *
 * Usage:
 *   node scripts/deps-check.mjs [--json] [--offline] [--fail-on-advisory]
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CARGO_MANIFEST = resolve(ROOT, 'src-tauri/Cargo.toml')
const CARGO_LOCK = resolve(ROOT, 'src-tauri/Cargo.lock')
const DOCS_DIR = resolve(ROOT, 'docs-site')
const CMD_TIMEOUT_MS = 60_000

/** Strip ANSI escape sequences for clean parsing. */
export function stripAnsi(text) {
  return String(text).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
}

/** Run a command safely without throwing on non-zero exit or missing binary. */
function runCommand(cmd, args, cwd = ROOT) {
  const result = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    timeout: CMD_TIMEOUT_MS,
    maxBuffer: 16 * 1024 * 1024,
  })
  return {
    missing: result.error?.code === 'ENOENT',
    timedOut: result.error?.code === 'ETIMEDOUT',
    error: result.error ? String(result.error.message || result.error) : null,
    status: result.status,
    stdout: stripAnsi(result.stdout ?? ''),
    stderr: stripAnsi(result.stderr ?? ''),
  }
}

/** Parse `bun outdated` pipe-separated table rows into structured entries. */
export function parseBunOutdated(output) {
  const entries = []
  for (const rawLine of stripAnsi(output).split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line.startsWith('|') || !line.endsWith('|')) continue
    const cells = line
      .slice(1, -1)
      .split('|')
      .map(cell => cell.trim())
    if (cells.length < 4) continue
    if (cells[0] === 'Package' || cells[0].startsWith('-')) continue
    const [name, current, update, latest] = cells
    if (!name || !current) continue
    entries.push({ name, current, update, latest })
  }
  return entries
}

/** Parse `bun audit` output into advisory count and summary lines. */
export function parseBunAudit(stdout, stderr, status) {
  const combined = `${stdout}\n${stderr}`.trim()
  if (/no vulnerabilities found/i.test(combined)) {
    return { advisories: 0, summary: 'No vulnerabilities found', details: [] }
  }
  const match = combined.match(/(\d+)\s+vulnerabilit(?:y|ies)\b/i)
  const details = combined
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.startsWith('bun audit'))
    .slice(0, 20)
  if (match) {
    const count = Number(match[1])
    return { advisories: count, summary: `${count} vulnerability advisory(s)`, details }
  }
  if (status === 0) {
    return { advisories: 0, summary: 'No vulnerabilities found', details: [] }
  }
  return {
    advisories: null,
    summary: details[0] || `bun audit exited with status ${status}`,
    details,
  }
}

/** Parse `cargo audit --json` output into vulnerability and warning counts. */
export function parseCargoAuditJson(stdout) {
  const parsed = JSON.parse(stdout)
  const vulns = parsed?.vulnerabilities?.list ?? []
  const warningsObj = parsed?.warnings ?? {}
  const warnings = Object.values(warningsObj).flat()
  return {
    vulnerabilities: vulns.map(v => ({
      id: v.advisory?.id ?? 'unknown',
      crate: v.package?.name ?? 'unknown',
      version: v.package?.version ?? '',
      title: v.advisory?.title ?? '',
    })),
    warnings: warnings.map(w => ({
      kind: w.kind ?? 'warning',
      crate: w.package?.name ?? 'unknown',
      version: w.package?.version ?? '',
      title: w.advisory?.title ?? w.kind ?? '',
    })),
  }
}

/** Parse `cargo outdated --format json` output into outdated crate entries. */
export function parseCargoOutdatedJson(stdout) {
  const entries = []
  for (const chunk of stdout.trim().split(/\n(?=\{)/)) {
    if (!chunk.trim()) continue
    const parsed = JSON.parse(chunk)
    for (const dep of parsed.dependencies ?? []) {
      entries.push({
        name: dep.name,
        current: dep.project ?? '',
        compat: dep.compat ?? '',
        latest: dep.latest ?? '',
        kind: dep.kind ?? '',
      })
    }
  }
  return entries
}

/** Render a padded ASCII summary table. */
export function formatSummaryTable(rows) {
  const headers = ['Ecosystem', 'Check', 'Status', 'Details']
  const data = rows.map(r => [r.ecosystem, r.check, r.status, r.details])
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...data.map(row => row[i].length)),
  )
  const formatRow = cols =>
    `| ${cols.map((col, i) => col.padEnd(widths[i])).join(' | ')} |`
  const divider = `|-${widths.map(w => '-'.repeat(w)).join('-|-')}-|`
  return [formatRow(headers), divider, ...data.map(formatRow)].join('\n')
}

function checkJsOutdated(scope, cwd, offline) {
  if (offline) {
    return {
      row: { ecosystem: `npm (${scope})`, check: 'outdated', status: 'SKIPPED', details: '--offline enabled' },
      items: [],
    }
  }
  const res = runCommand('bun', ['outdated'], cwd)
  if (res.missing) {
    return {
      row: { ecosystem: `npm (${scope})`, check: 'outdated', status: 'UNAVAILABLE', details: 'bun not found in PATH' },
      items: [],
    }
  }
  if (res.timedOut || res.error) {
    return {
      row: { ecosystem: `npm (${scope})`, check: 'outdated', status: 'ERROR', details: res.error ?? 'timed out' },
      items: [],
    }
  }
  const items = parseBunOutdated(res.stdout)
  if (res.status !== 0 && items.length === 0 && res.stderr.trim()) {
    return {
      row: { ecosystem: `npm (${scope})`, check: 'outdated', status: 'WARN', details: res.stderr.trim().split('\n')[0] },
      items: [],
    }
  }
  return {
    row: {
      ecosystem: `npm (${scope})`,
      check: 'outdated',
      status: items.length === 0 ? 'OK' : 'OUTDATED',
      details: items.length === 0 ? 'All packages up to date' : `${items.length} package(s) have newer versions`,
    },
    items,
  }
}

function checkJsAudit(scope, cwd, offline) {
  if (offline) {
    return {
      row: { ecosystem: `npm (${scope})`, check: 'advisories', status: 'SKIPPED', details: '--offline enabled' },
      advisories: 0,
      details: [],
    }
  }
  const res = runCommand('bun', ['audit'], cwd)
  if (res.missing) {
    return {
      row: { ecosystem: `npm (${scope})`, check: 'advisories', status: 'UNAVAILABLE', details: 'bun not found in PATH' },
      advisories: null,
      details: [],
    }
  }
  if (res.timedOut || res.error) {
    return {
      row: { ecosystem: `npm (${scope})`, check: 'advisories', status: 'ERROR', details: res.error ?? 'timed out' },
      advisories: null,
      details: [],
    }
  }
  const parsed = parseBunAudit(res.stdout, res.stderr, res.status)
  const status = parsed.advisories === 0 ? 'OK' : parsed.advisories === null ? 'WARN' : 'ADVISORIES'
  return {
    row: { ecosystem: `npm (${scope})`, check: 'advisories', status, details: parsed.summary },
    advisories: parsed.advisories,
    details: parsed.details,
  }
}

function checkCargoOutdated(offline) {
  if (offline) {
    return {
      row: { ecosystem: 'Cargo', check: 'outdated', status: 'SKIPPED', details: '--offline enabled' },
      items: [],
    }
  }
  const probe = runCommand('cargo', ['outdated', '--version'])
  if (probe.missing || probe.status !== 0) {
    const meta = runCommand('cargo', ['metadata', '--manifest-path', CARGO_MANIFEST, '--format-version', '1', '--no-deps'])
    let countNote = ''
    if (!meta.missing && meta.status === 0) {
      try {
        const parsed = JSON.parse(meta.stdout)
        const direct = parsed.packages?.[0]?.dependencies?.length ?? 0
        countNote = `${direct} direct crates declared; `
      } catch {
        // Ignore parse failure on metadata fallback
      }
    }
    return {
      row: {
        ecosystem: 'Cargo',
        check: 'outdated',
        status: 'UNAVAILABLE',
        details: `${countNote}install cargo-outdated to compare against crates.io`,
      },
      items: [],
    }
  }
  const res = runCommand('cargo', [
    'outdated',
    '--manifest-path',
    CARGO_MANIFEST,
    '--root-deps-only',
    '--format',
    'json',
  ])
  if (res.timedOut || res.error || res.status !== 0) {
    const msg = res.error ?? (res.stderr.trim().split('\n')[0] || `exit ${res.status}`)
    return {
      row: { ecosystem: 'Cargo', check: 'outdated', status: 'WARN', details: msg },
      items: [],
    }
  }
  try {
    const items = parseCargoOutdatedJson(res.stdout)
    return {
      row: {
        ecosystem: 'Cargo',
        check: 'outdated',
        status: items.length === 0 ? 'OK' : 'OUTDATED',
        details: items.length === 0 ? 'All direct crates up to date' : `${items.length} direct crate(s) have newer versions`,
      },
      items,
    }
  } catch (err) {
    return {
      row: { ecosystem: 'Cargo', check: 'outdated', status: 'WARN', details: `Could not parse cargo-outdated output: ${err.message}` },
      items: [],
    }
  }
}

function checkCargoAudit(offline) {
  if (offline) {
    return {
      row: { ecosystem: 'Cargo', check: 'advisories', status: 'SKIPPED', details: '--offline enabled' },
      advisories: 0,
      vulnerabilities: [],
      warnings: [],
    }
  }
  const probe = runCommand('cargo', ['audit', '--version'])
  if (probe.missing || probe.status !== 0) {
    return {
      row: {
        ecosystem: 'Cargo',
        check: 'advisories',
        status: 'UNAVAILABLE',
        details: 'install cargo-audit (cargo install --locked cargo-audit) for RustSec checks',
      },
      advisories: null,
      vulnerabilities: [],
      warnings: [],
    }
  }
  const res = runCommand('cargo', ['audit', '--file', CARGO_LOCK, '--json'])
  if (res.timedOut || res.error) {
    return {
      row: { ecosystem: 'Cargo', check: 'advisories', status: 'ERROR', details: res.error ?? 'timed out' },
      advisories: null,
      vulnerabilities: [],
      warnings: [],
    }
  }
  try {
    const parsed = parseCargoAuditJson(res.stdout)
    const count = parsed.vulnerabilities.length
    const warnCount = parsed.warnings.length
    const status = count > 0 ? 'ADVISORIES' : warnCount > 0 ? 'WARN' : 'OK'
    const details = count === 0 && warnCount === 0
      ? 'No vulnerabilities or warnings'
      : `${count} vulnerability(s), ${warnCount} warning(s)`
    return {
      row: { ecosystem: 'Cargo', check: 'advisories', status, details },
      advisories: count,
      vulnerabilities: parsed.vulnerabilities,
      warnings: parsed.warnings,
    }
  } catch (err) {
    const msg = res.stderr.trim().split('\n')[0] || err.message
    return {
      row: { ecosystem: 'Cargo', check: 'advisories', status: 'WARN', details: msg },
      advisories: null,
      vulnerabilities: [],
      warnings: [],
    }
  }
}

export function main(argv = process.argv.slice(2)) {
  const asJson = argv.includes('--json')
  const offline = argv.includes('--offline')
  const failOnAdvisory = argv.includes('--fail-on-advisory')

  const rootOutdated = checkJsOutdated('root', ROOT, offline)
  const rootAudit = checkJsAudit('root', ROOT, offline)
  const hasDocs = existsSync(resolve(DOCS_DIR, 'package.json'))
  const docsOutdated = hasDocs ? checkJsOutdated('docs-site', DOCS_DIR, offline) : null
  const docsAudit = hasDocs ? checkJsAudit('docs-site', DOCS_DIR, offline) : null
  const cargoOutdated = checkCargoOutdated(offline)
  const cargoAudit = checkCargoAudit(offline)

  const rows = [
    rootOutdated.row,
    rootAudit.row,
    ...(docsOutdated ? [docsOutdated.row, docsAudit.row] : []),
    cargoOutdated.row,
    cargoAudit.row,
  ]

  const report = {
    summary: rows,
    outdated: {
      npm_root: rootOutdated.items,
      ...(docsOutdated ? { npm_docs: docsOutdated.items } : {}),
      cargo: cargoOutdated.items,
    },
    advisories: {
      npm_root: { count: rootAudit.advisories, details: rootAudit.details },
      ...(docsAudit ? { npm_docs: { count: docsAudit.advisories, details: docsAudit.details } } : {}),
      cargo: {
        count: cargoAudit.advisories,
        vulnerabilities: cargoAudit.vulnerabilities,
        warnings: cargoAudit.warnings,
      },
    },
  }

  if (asJson) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log('Dependency & advisory check\n')
    console.log(formatSummaryTable(rows))

    const printOutdated = (title, items) => {
      if (!items || items.length === 0) return
      console.log(`\n${title}:`)
      for (const item of items) {
        const target = item.latest || item.update || item.compat || ''
        console.log(`  - ${item.name}: ${item.current} -> ${target}`)
      }
    }
    printOutdated('Outdated npm packages (root)', rootOutdated.items)
    if (docsOutdated) printOutdated('Outdated npm packages (docs-site)', docsOutdated.items)
    printOutdated('Outdated Cargo crates', cargoOutdated.items)

    if (cargoAudit.vulnerabilities.length > 0) {
      console.log('\nCargo advisories:')
      for (const v of cargoAudit.vulnerabilities) {
        console.log(`  - ${v.id} (${v.crate} ${v.version}): ${v.title}`)
      }
    }
  }

  const totalAdvisories = (rootAudit.advisories ?? 0)
    + (docsAudit?.advisories ?? 0)
    + (cargoAudit.advisories ?? 0)
  return failOnAdvisory && totalAdvisories > 0 ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main()
}

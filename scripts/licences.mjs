// Generates THIRD-PARTY-NOTICES and src/lib/credits/generated.json, and checks
// every linked npm and Rust dependency against docs/developers/licences.md.
//   node scripts/licences.mjs generate
//   node scripts/licences.mjs check
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const MANIFEST_REL_PATH = 'src/lib/credits/generated.json'
export const NOTICES_REL_PATH = 'THIRD-PARTY-NOTICES'

const RELEASE_TARGETS = [
  'x86_64-unknown-linux-gnu',
  'x86_64-pc-windows-msvc',
  'aarch64-apple-darwin',
]

/** Build-time CSS packages whose output is emitted into the production bundle. */
const CSS_OUTPUT_PACKAGES = ['tailwindcss', 'tw-animate-css']

export const ALLOWED_PERMISSIVE_LICENCES = new Set([
  'MIT',
  'Apache-2.0',
  'Apache-2.0 WITH LLVM-exception',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'MIT-0',
  'Zlib',
  'BSL-1.0',
  'CC0-1.0',
  'Unlicense',
  'Unicode-3.0',
  'Unicode-DFS-2016',
  'CDLA-Permissive-2.0',
])

export const REVIEWED_LICENCE_EXCEPTIONS = {
  'OFL-1.1': new Set(['@fontsource-variable/inter']),
  'MPL-2.0': new Set(['cssparser', 'selectors', 'dtoa-short', 'option-ext']),
}

export const AUTHORS = [
  {
    name: 'Dean Hart',
    role: 'Original creator of BeadSpec (issue list, dependency graph, OpenSpec browser, Quick Capture and initial GitNexus integration).',
    copyright: 'Copyright (c) 2026 Dean Hart',
    license: 'MIT OR Apache-2.0',
    url: 'https://github.com/boardthatpowder/BeadSpec',
  },
  {
    name: 'Daniel Marcial (danmarc247) and contributors',
    role: 'Maintainer of BeadSpec+ (Gas City, Progress, Needs you, Learn, issue trackers, MCP server, WSL and SSH support).',
    copyright: 'BeadSpec+ contributors',
    license: 'MIT OR Apache-2.0',
    url: 'https://github.com/danmarc247/BeadSpecPlus',
  },
]

/**
 * External programs that BeadSpec+ starts or optionally installs as separate processes.
 * None of their code is linked into BeadSpec+. Kept aligned with docs/developers/licences.md.
 */
export const INTEGRATED_TOOLS = [
  {
    name: 'Beads',
    author: 'Steve Yegge and contributors',
    license: 'MIT',
    url: 'https://github.com/gastownhall/beads',
    role: 'Issue tracker used to store and query project issues.',
  },
  {
    name: 'Dolt',
    author: 'DoltHub',
    license: 'Apache-2.0',
    url: 'https://github.com/dolthub/dolt',
    role: 'Version-controlled SQL database used by Beads.',
  },
  {
    name: 'OpenSpec',
    author: 'Fission AI',
    license: 'MIT',
    url: 'https://github.com/Fission-AI/OpenSpec',
    role: 'Specification and change workflow tool.',
    note: 'Sends usage statistics unless switched off.',
  },
  {
    name: 'Gas City',
    author: 'Gas City, Inc. and contributors',
    license: 'MIT',
    url: 'https://github.com/gastownhall/gascity',
    role: 'Multi-agent workspace and orchestration tool.',
  },
  {
    name: 'GitNexus',
    author: 'Abhigyan Patwari',
    license: 'PolyForm-Noncommercial-1.0.0',
    url: 'https://github.com/abhigyanpatwari/GitNexus',
    role: 'Code graph and impact analysis index.',
    note: 'Noncommercial licence. Commercial use requires a separate licence from the authors.',
    noncommercialOrClosed: true,
  },
  {
    name: 'Ruflo',
    author: 'ruvnet',
    license: 'MIT',
    url: 'https://github.com/ruvnet/ruflo',
    role: 'Agent memory and background review integration.',
  },
  {
    name: 'GitHub CLI',
    author: 'GitHub',
    license: 'MIT',
    url: 'https://github.com/cli/cli',
    role: 'Command-line tool used to read pull requests.',
  },
  {
    name: 'Claude Code',
    author: 'Anthropic',
    license: 'Commercial',
    url: 'https://www.anthropic.com/legal/commercial-terms',
    role: 'Optional coding agent.',
    note: 'Closed source; governed by Anthropic Commercial Terms of Service.',
    noncommercialOrClosed: true,
  },
  {
    name: 'Codex',
    author: 'OpenAI',
    license: 'Apache-2.0',
    url: 'https://github.com/openai/codex',
    role: 'Optional coding agent.',
    note: 'The hosted service has separate terms.',
  },
  {
    name: 'OpenCode',
    author: 'opencode',
    license: 'MIT',
    url: 'https://github.com/anomalyco/opencode',
    role: 'Optional coding agent.',
    note: 'Model providers have separate terms.',
  },
  {
    name: 'Pi',
    author: 'Earendil',
    license: 'MIT',
    url: 'https://github.com/earendil-works/pi',
    role: 'Optional coding agent.',
    note: 'Model providers have separate terms.',
  },
  {
    name: 'Antigravity CLI',
    author: 'Google',
    license: 'Proprietary',
    url: 'https://github.com/google-antigravity/antigravity-cli',
    role: 'Optional coding agent.',
    note: 'No licence file found in its repository; subject to Google terms.',
    noncommercialOrClosed: true,
  },
  {
    name: 'Herdr',
    author: 'Herdr',
    license: 'Apache-2.0',
    url: 'https://github.com/herdrdev/herdr',
    role: 'Optional agent environment.',
  },
  {
    name: 'T3 Code',
    author: 'T3 Tools',
    license: 'MIT',
    url: 'https://github.com/pingdotgg/t3code',
    role: 'Optional agent environment.',
    note: 'MIT applies to code; name and logo are reserved.',
  },
  {
    name: 'Paseo',
    author: 'Mohamed Boudra',
    license: 'Apache-2.0',
    url: 'https://github.com/getpaseo/paseo',
    role: 'Optional agent environment.',
    note: 'Apache-2.0, except third-party parts.',
  },
  {
    name: 'Paradev',
    author: 'Superset',
    license: 'MIT',
    url: 'https://github.com/ParadevAI/Paradev',
    role: 'Optional agent environment.',
  },
  {
    name: 'OpenChamber',
    author: 'Bohdan Triapitsyn',
    license: 'MIT',
    url: 'https://github.com/openchamber/openchamber',
    role: 'Optional agent environment.',
  },
  {
    name: 'Orca',
    author: 'Lovecast',
    license: 'MIT',
    url: 'https://github.com/stablyai/orca',
    role: 'Optional agent environment.',
    note: 'Sends usage data unless switched off.',
  },
  {
    name: 'Rex',
    author: 'Superlogical',
    license: 'Proprietary',
    url: 'https://www.superlogical.com/rex',
    role: 'Optional agent environment.',
    note: 'Closed source; governed by Superlogical terms.',
    noncommercialOrClosed: true,
  },
]

const NPM_PACKAGE_NOTES = {
  '@fontsource-variable/inter': 'Inter font under SIL Open Font License 1.1; must not be sold alone.',
  'lucide-react': 'ISC; includes icons derived from Feather (MIT, Cole Bemis).',
  tailwindcss: 'CSS output is bundled into the interface.',
  'tw-animate-css': 'CSS animations are bundled into the interface.',
}

function tokenizeSpdx(raw) {
  const normalized = raw.replace(/\s*\/\s*/g, ' OR ').trim()
  const tokens = []
  let i = 0
  while (i < normalized.length) {
    const ch = normalized[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' })
      i++
      continue
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' })
      i++
      continue
    }
    let end = i
    while (end < normalized.length && !/[\s()]/.test(normalized[end])) end++
    const word = normalized.slice(i, end)
    i = end
    if (word === 'AND' || word === 'OR') {
      tokens.push({ type: 'op', value: word })
    } else if (word === 'WITH' && tokens.length > 0 && tokens[tokens.length - 1].type === 'id') {
      while (i < normalized.length && /\s/.test(normalized[i])) i++
      let exEnd = i
      while (exEnd < normalized.length && !/[\s()]/.test(normalized[exEnd])) exEnd++
      const exception = normalized.slice(i, exEnd)
      i = exEnd
      if (!exception) throw new Error(`Malformed WITH clause in licence expression: ${raw}`)
      tokens[tokens.length - 1].value = `${tokens[tokens.length - 1].value} WITH ${exception}`
    } else {
      tokens.push({ type: 'id', value: word })
    }
  }
  return tokens
}

function isIdentifierAllowed(id, pkgName) {
  if (ALLOWED_PERMISSIVE_LICENCES.has(id)) return true
  const reviewed = REVIEWED_LICENCE_EXCEPTIONS[id]
  return Boolean(reviewed && reviewed.has(pkgName))
}

export function evaluateLicenceExpression(expression, pkgName) {
  const trimmed = String(expression ?? '').trim()
  if (!trimmed) return { ok: false, reason: 'Licence is missing' }

  let tokens
  try {
    tokens = tokenizeSpdx(trimmed)
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
  if (tokens.length === 0) return { ok: false, reason: 'Licence is empty' }

  let pos = 0
  const rejectedIds = []

  const parseOr = () => {
    let left = parseAnd()
    while (pos < tokens.length && tokens[pos].type === 'op' && tokens[pos].value === 'OR') {
      pos++
      const right = parseAnd()
      left = left || right
    }
    return left
  }

  const parseAnd = () => {
    let left = parsePrimary()
    while (pos < tokens.length && tokens[pos].type === 'op' && tokens[pos].value === 'AND') {
      pos++
      const right = parsePrimary()
      left = left && right
    }
    return left
  }

  const parsePrimary = () => {
    const tok = tokens[pos]
    if (!tok) throw new Error(`Unexpected end of licence expression: ${expression}`)
    if (tok.type === 'lparen') {
      pos++
      const value = parseOr()
      const close = tokens[pos]
      if (!close || close.type !== 'rparen') {
        throw new Error(`Unclosed parenthesis in licence expression: ${expression}`)
      }
      pos++
      return value
    }
    if (tok.type === 'id') {
      pos++
      const allowed = isIdentifierAllowed(tok.value, pkgName)
      if (!allowed) rejectedIds.push(tok.value)
      return allowed
    }
    throw new Error(`Unexpected token in licence expression: ${expression}`)
  }

  try {
    const ok = parseOr()
    if (pos !== tokens.length) {
      return { ok: false, reason: `Could not parse full licence expression: ${expression}` }
    }
    if (ok) return { ok: true }
    const unique = [...new Set(rejectedIds)]
    const needsReview = unique.filter(id => Object.hasOwn(REVIEWED_LICENCE_EXCEPTIONS, id))
    if (needsReview.length > 0 && needsReview.length === unique.length) {
      return {
        ok: false,
        reason: `${needsReview.join(', ')} requires review and source attribution in docs/developers/licences.md`,
      }
    }
    return { ok: false, reason: `Disallowed or unreviewed licence: ${unique.join(', ')}` }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

export function validateManifest(manifest) {
  const violations = []
  for (const [ecosystem, entries] of [['frontend', manifest.frontend], ['rust', manifest.rust]]) {
    for (const entry of entries) {
      const check = evaluateLicenceExpression(entry.license, entry.name)
      if (!check.ok) {
        violations.push({
          ecosystem,
          name: entry.name,
          version: entry.version,
          license: entry.license,
          reason: check.reason,
        })
        continue
      }
      if (entry.license.includes('MPL-2.0') && (!entry.url || !entry.url.startsWith('https://'))) {
        violations.push({
          ecosystem,
          name: entry.name,
          version: entry.version,
          license: entry.license,
          reason: 'MPL-2.0 requires an HTTPS source URL (section 3.2)',
        })
      }
    }
  }
  return violations
}

export function normalizeUrl(raw) {
  if (!raw) return null
  const value = typeof raw === 'string' ? raw.trim() : typeof raw.url === 'string' ? raw.url.trim() : ''
  if (!value) return null
  if (/^https?:\/\//i.test(value)) {
    return value.replace(/\.git$/i, '').replace(/\/+$/, '')
  }
  if (/^git\+https?:\/\//i.test(value)) {
    return value.slice(4).replace(/\.git$/i, '').replace(/\/+$/, '')
  }
  if (/^git:\/\//i.test(value)) {
    return `https://${value.slice(6).replace(/\.git$/i, '').replace(/\/+$/, '')}`
  }
  if (/^git@github\.com:/i.test(value)) {
    return `https://github.com/${value.slice('git@github.com:'.length).replace(/\.git$/i, '').replace(/\/+$/, '')}`
  }
  if (/^ssh:\/\/git@github\.com\//i.test(value)) {
    return `https://github.com/${value.slice('ssh://git@github.com/'.length).replace(/\.git$/i, '').replace(/\/+$/, '')}`
  }
  if (/^github:/i.test(value)) {
    return `https://github.com/${value.slice('github:'.length).replace(/\.git$/i, '').replace(/\/+$/, '')}`
  }
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value)) {
    return `https://github.com/${value}`
  }
  return null
}

/** Strips email addresses and parenthesized URLs from package/crate author fields. */
export function cleanAuthor(raw) {
  if (!raw) return undefined
  const names = (Array.isArray(raw) ? raw : [raw])
    .map(item => (typeof item === 'string' ? item : item && typeof item.name === 'string' ? item.name : ''))
    .map(text => text.replace(/<[^>]*>/g, '').replace(/\([^)]*\)/g, '').replace(/\b\S+@\S+\.\S+\b/g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  if (names.length === 0) return undefined
  return [...new Set(names)].join(', ')
}

function extractNpmLicense(pkg) {
  if (typeof pkg.license === 'string') return pkg.license.trim()
  if (pkg.license && typeof pkg.license.type === 'string') return pkg.license.type.trim()
  if (Array.isArray(pkg.licenses)) {
    const types = pkg.licenses.map(item => (typeof item === 'string' ? item : item?.type)).filter(Boolean)
    if (types.length > 0) return types.join(' OR ')
  }
  return ''
}

function resolveNodeModuleDir(pkgName, fromDir, rootDir) {
  let dir = fromDir
  while (true) {
    const candidate = join(dir, 'node_modules', pkgName, 'package.json')
    if (existsSync(candidate)) return dirname(candidate)
    if (dir === rootDir) break
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  const topCandidate = join(rootDir, 'node_modules', pkgName, 'package.json')
  return existsSync(topCandidate) ? dirname(topCandidate) : null
}

function extractCopyrightLines(dir) {
  if (!dir || !existsSync(dir)) return []
  const files = readdirSync(dir)
    .filter(name => /^(licen[cs]e|copying|notice)/i.test(name) && !name.endsWith('.spdx'))
    .sort()
  const lines = []
  for (const file of files) {
    let text
    try {
      text = readFileSync(join(dir, file), 'utf8')
    } catch {
      continue
    }
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (/^Copyright\s*(?:\(c\)|©|\d{4}|by\b)/i.test(line) && !/^COPYRIGHT HOLDERS\b/.test(line) && line.length <= 200) {
        // Strip email addresses in angle brackets or bare addresses to avoid copying personal emails.
        const cleaned = line.replace(/\s*<[^>]*@[^>]*>/g, '').replace(/\s*\b\S+@\S+\.\S+\b/g, '').trim()
        if (cleaned && !lines.includes(cleaned)) lines.push(cleaned)
      }
      if (lines.length >= 3) break
    }
    if (lines.length >= 3) break
  }
  return lines
}

function sortLibraries(entries) {
  return [...entries].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
}

export function collectNpmPackages(rootDir = ROOT) {
  const rootPkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'))
  const directDeps = new Set([...Object.keys(rootPkg.dependencies ?? {}), ...CSS_OUTPUT_PACKAGES])
  const visited = new Map()
  const copyrights = new Map()

  const recordPackage = (pkgDir, walkDeps) => {
    const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
    const key = `${pkg.name}@${pkg.version}`
    if (visited.has(key)) return
    const url =
      normalizeUrl(pkg.repository) ??
      normalizeUrl(pkg.homepage) ??
      `https://www.npmjs.com/package/${pkg.name}`
    const author = cleanAuthor(pkg.author)
    const entry = {
      name: pkg.name,
      version: pkg.version,
      license: extractNpmLicense(pkg),
      url,
      ...(author ? { author } : {}),
      ...(directDeps.has(pkg.name) ? { direct: true } : {}),
      ...(NPM_PACKAGE_NOTES[pkg.name] ? { note: NPM_PACKAGE_NOTES[pkg.name] } : {}),
    }
    visited.set(key, entry)
    copyrights.set(key, extractCopyrightLines(pkgDir))

    if (!walkDeps) return
    for (const dep of Object.keys(pkg.dependencies ?? {})) {
      const depDir = resolveNodeModuleDir(dep, pkgDir, rootDir)
      if (!depDir) throw new Error(`Missing npm package in node_modules: ${dep} (required by ${pkg.name})`)
      recordPackage(depDir, true)
    }
    for (const dep of Object.keys(pkg.optionalDependencies ?? {})) {
      const depDir = resolveNodeModuleDir(dep, pkgDir, rootDir)
      if (depDir) recordPackage(depDir, true)
    }
  }

  for (const dep of Object.keys(rootPkg.dependencies ?? {})) {
    const depDir = resolveNodeModuleDir(dep, rootDir, rootDir)
    if (!depDir) {
      throw new Error(`Missing npm package in node_modules: ${dep}. Run "bun install --frozen-lockfile" first.`)
    }
    recordPackage(depDir, true)
  }

  for (const cssPkg of CSS_OUTPUT_PACKAGES) {
    const depDir = resolveNodeModuleDir(cssPkg, rootDir, rootDir)
    if (depDir) recordPackage(depDir, false)
  }

  return {
    entries: sortLibraries(visited.values()),
    copyrights,
  }
}

export function parseCargoLock(text) {
  const packages = new Map()
  const blocks = text.split(/^\[\[package\]\]\s*$/m).slice(1)
  for (const block of blocks) {
    const nameMatch = block.match(/^name\s*=\s*"([^"]+)"/m)
    const versionMatch = block.match(/^version\s*=\s*"([^"]+)"/m)
    const sourceMatch = block.match(/^source\s*=\s*"([^"]+)"/m)
    if (nameMatch && versionMatch && sourceMatch) {
      packages.set(`${nameMatch[1]}@${versionMatch[1]}`, {
        name: nameMatch[1],
        version: versionMatch[1],
        source: sourceMatch[1],
      })
    }
  }
  return packages
}

export function parseCargoTomlDirectDeps(text) {
  const names = new Set()
  let section = ''
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim()
    if (!line) continue
    const header = line.match(/^\[(.+)\]$/)
    if (header) {
      section = header[1].trim()
      continue
    }
    const isNormalDep =
      section === 'dependencies' ||
      /^target\.[^.]+\.dependencies$/.test(section) ||
      /^target\.'[^']+'\.dependencies$/.test(section)
    if (!isNormalDep) continue
    const keyMatch = line.match(/^([A-Za-z0-9_-]+)\s*=/)
    if (keyMatch) names.add(keyMatch[1])
  }
  return names
}

function hasCargoBinary() {
  try {
    execFileSync('cargo', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

export function collectRustCrates(rootDir = ROOT) {
  const manifestPath = join(rootDir, 'src-tauri/Cargo.toml')
  const crates = new Map()
  const copyrights = new Map()
  const dirsByName = new Map()
  const directNames = new Set()

  for (const target of RELEASE_TARGETS) {
    const raw = execFileSync(
      'cargo',
      [
        'metadata',
        '--manifest-path',
        manifestPath,
        '--format-version',
        '1',
        '--locked',
        '--filter-platform',
        target,
      ],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    )
    const meta = JSON.parse(raw)
    const byId = new Map(meta.packages.map(pkg => [pkg.id, pkg]))
    const nodeById = new Map(meta.resolve.nodes.map(node => [node.id, node]))
    const rootId = meta.resolve.root
    const rootNode = nodeById.get(rootId)
    for (const dep of rootNode?.deps ?? []) {
      if (dep.dep_kinds.some(kind => kind.kind === null)) {
        const depPkg = byId.get(dep.pkg)
        if (depPkg?.source) directNames.add(depPkg.name)
      }
    }

    const seen = new Set()
    const stack = [rootId]
    while (stack.length > 0) {
      const id = stack.pop()
      if (seen.has(id)) continue
      seen.add(id)
      const pkg = byId.get(id)
      if (pkg && pkg.source) {
        const isProcMacro =
          Array.isArray(pkg.targets) &&
          pkg.targets.length > 0 &&
          pkg.targets.every(targetInfo => Array.isArray(targetInfo.kind) && targetInfo.kind.includes('proc-macro'))
        if (!isProcMacro) {
          const key = `${pkg.name}@${pkg.version}`
          const crateDir = dirname(pkg.manifest_path)
          if (!dirsByName.has(pkg.name)) dirsByName.set(pkg.name, crateDir)
          if (!crates.has(key)) {
            const url =
              normalizeUrl(pkg.repository) ??
              normalizeUrl(pkg.homepage) ??
              `https://crates.io/crates/${pkg.name}/${pkg.version}`
            const author = cleanAuthor(pkg.authors)
            const license = (pkg.license ?? '').trim()
            const note = license.includes('MPL-2.0')
              ? `Unmodified MPL-2.0 crate; source available at https://crates.io/crates/${pkg.name}/${pkg.version} (section 3.2).`
              : undefined
            crates.set(key, {
              name: pkg.name,
              version: pkg.version,
              license,
              url,
              ...(author ? { author } : {}),
              ...(note ? { note } : {}),
            })
            copyrights.set(key, extractCopyrightLines(crateDir))
          }
        }
      }
      const node = nodeById.get(id)
      for (const dep of node?.deps ?? []) {
        if (dep.dep_kinds.some(kind => kind.kind === null)) {
          stack.push(dep.pkg)
        }
      }
    }
  }

  for (const entry of crates.values()) {
    if (directNames.has(entry.name)) entry.direct = true
  }

  return {
    entries: sortLibraries(crates.values()),
    copyrights,
    dirsByName,
  }
}

function readNormalized(filePath) {
  return readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n').trim()
}

function findRegistryCrateDir(name, version) {
  const cargoHome = process.env.CARGO_HOME || join(homedir(), '.cargo')
  const srcRoot = join(cargoHome, 'registry', 'src')
  if (!existsSync(srcRoot)) return null
  for (const registryDir of readdirSync(srcRoot)) {
    const candidate = join(srcRoot, registryDir, `${name}-${version}`)
    if (existsSync(candidate)) return candidate
  }
  return null
}

function collectStandardLicenceTexts(rootDir, rustDirsByName) {
  const readCrateFile = (crateName, fileName) => {
    const dir = rustDirsByName.get(crateName)
    if (!dir) return null
    const full = join(dir, fileName)
    return existsSync(full) ? readNormalized(full) : null
  }

  const sections = [
    ['MIT License (BeadSpec / BeadSpec+)', readNormalized(join(rootDir, 'LICENSE-MIT'))],
    ['Apache License, Version 2.0 (BeadSpec / BeadSpec+)', readNormalized(join(rootDir, 'LICENSE-APACHE'))],
    ['SIL Open Font License 1.1 (Inter via @fontsource-variable/inter)', readNormalized(join(rootDir, 'node_modules/@fontsource-variable/inter/LICENSE'))],
    ['ISC License and Feather Icons MIT Notice (lucide-react)', readNormalized(join(rootDir, 'node_modules/lucide-react/LICENSE'))],
    ['BSD 3-Clause License (d3-ease)', readNormalized(join(rootDir, 'node_modules/d3-ease/LICENSE'))],
    ['BSD Zero Clause License (tslib)', readNormalized(join(rootDir, 'node_modules/tslib/LICENSE.txt'))],
    ['Mozilla Public License, Version 2.0 (cssparser, selectors, dtoa-short, option-ext)', readCrateFile('cssparser', 'LICENSE')],
    ['zlib License (zlib-rs)', readCrateFile('zlib-rs', 'LICENSE')],
    ['Boost Software License 1.0 (xxhash-rust)', readCrateFile('xxhash-rust', 'LICENSE')],
    ['Creative Commons Zero v1.0 Universal (notify)', readCrateFile('notify', 'LICENSE-CC0')],
    ['Unicode License v3 (ICU4X crates)', readCrateFile('icu_normalizer', 'LICENSE')],
    ['ring Combined License Notice', readCrateFile('ring', 'LICENSE')],
    ['aws-lc-sys Combined License Notice', readCrateFile('aws-lc-sys', 'LICENSE')],
  ]

  return sections.filter(([, text]) => Boolean(text))
}

export function buildManifest(rootDir, frontendEntries, rustEntries) {
  const rootPkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'))
  return {
    app: {
      name: 'BeadSpec+',
      version: rootPkg.version,
      license: rootPkg.license,
      repository: 'https://github.com/danmarc247/BeadSpecPlus',
      originalRepository: 'https://github.com/boardthatpowder/BeadSpec',
      noticesPath: NOTICES_REL_PATH,
    },
    authors: AUTHORS,
    tools: INTEGRATED_TOOLS,
    frontend: frontendEntries,
    rust: rustEntries,
  }
}

export function renderNotices(manifest, npmCopyrights, rustCopyrights, licenceTexts) {
  const lines = []
  const hr = '='.repeat(76)
  const sub = '-'.repeat(76)

  lines.push('THIRD-PARTY NOTICES FOR BEADSPEC+')
  lines.push(hr)
  lines.push('')
  lines.push(`BeadSpec+ ${manifest.app.version} is dual-licensed under ${manifest.app.license}.`)
  lines.push(`Repository: ${manifest.app.repository}`)
  lines.push(`Based on BeadSpec: ${manifest.app.originalRepository}`)
  lines.push('')
  lines.push('This file is generated by `node scripts/licences.mjs generate`.')
  lines.push('See docs/developers/licences.md for the licence review policy.')
  lines.push('')

  lines.push('1. AUTHORS')
  lines.push(sub)
  for (const author of manifest.authors) {
    lines.push(`${author.name}`)
    lines.push(`  Copyright: ${author.copyright}`)
    lines.push(`  Licence:   ${author.license}`)
    lines.push(`  Source:    ${author.url}`)
    lines.push(`  Role:      ${author.role}`)
    lines.push('')
  }

  lines.push('2. SPECIAL NOTICES')
  lines.push(sub)
  const mplCrates = manifest.rust.filter(crate => crate.license.includes('MPL-2.0'))
  lines.push('MPL-2.0 crates (unmodified; source code links per MPL-2.0 section 3.2):')
  for (const crate of mplCrates) {
    lines.push(`  - ${crate.name} ${crate.version} (${crate.license})`)
    lines.push(`    crates.io: https://crates.io/crates/${crate.name}/${crate.version}`)
    lines.push(`    Upstream:  ${crate.url}`)
  }
  lines.push('')
  lines.push('Additional runtime and repository notices (see docs/developers/licences.md):')
  lines.push('  - Inter Variable font (@fontsource-variable/inter): SIL Open Font License 1.1; must not be sold alone.')
  lines.push('  - Lucide icons (lucide-react): ISC; includes icons derived from Feather (MIT, Cole Bemis).')
  lines.push('  - Rust standard library: MIT OR Apache-2.0 (https://github.com/rust-lang/rust).')
  lines.push('  - Microsoft WebView2 loader (Windows builds): BSD-style licence by Microsoft (https://www.nuget.org/packages/Microsoft.Web.WebView2/).')
  lines.push('  - Code of Conduct (CODE_OF_CONDUCT.md): adapted from Contributor Covenant 2.1 (CC BY 4.0).')
  lines.push('')

  lines.push(`3. FRONTEND LIBRARIES (${manifest.frontend.length} npm packages)`)
  lines.push(sub)
  for (const pkg of manifest.frontend) {
    const key = `${pkg.name}@${pkg.version}`
    lines.push(`${pkg.name} ${pkg.version} | ${pkg.license} | ${pkg.url}`)
    if (pkg.author) lines.push(`  Author: ${pkg.author}`)
    for (const notice of npmCopyrights.get(key) ?? []) {
      lines.push(`  ${notice}`)
    }
    if (pkg.note) lines.push(`  Note: ${pkg.note}`)
  }
  lines.push('')

  lines.push(`4. RUST CRATES (${manifest.rust.length} crates linked across Linux x64, Windows x64 and macOS ARM64)`)
  lines.push(sub)
  for (const crate of manifest.rust) {
    const key = `${crate.name}@${crate.version}`
    lines.push(`${crate.name} ${crate.version} | ${crate.license} | ${crate.url}`)
    if (crate.author) lines.push(`  Authors: ${crate.author}`)
    for (const notice of rustCopyrights.get(key) ?? []) {
      lines.push(`  ${notice}`)
    }
    if (crate.note) lines.push(`  Note: ${crate.note}`)
  }
  lines.push('')

  lines.push(`5. EXTERNAL TOOLS (${manifest.tools.length} separate processes; not linked into BeadSpec+)`)
  lines.push(sub)
  for (const tool of manifest.tools) {
    lines.push(`${tool.name} | ${tool.license} | ${tool.url}`)
    lines.push(`  By:   ${tool.author}`)
    lines.push(`  Role: ${tool.role}`)
    if (tool.note) lines.push(`  Note: ${tool.note}`)
  }
  lines.push('')

  lines.push('6. LICENCE TEXTS')
  lines.push(hr)
  for (const [heading, text] of licenceTexts) {
    lines.push('')
    lines.push(`--- ${heading} ---`)
    lines.push('')
    lines.push(text)
    lines.push('')
  }

  return `${lines.join('\n').trimEnd()}\n`
}

function formatViolations(violations) {
  return violations
    .map(v => `  - [${v.ecosystem}] ${v.name} ${v.version}: "${v.license}" (${v.reason})`)
    .join('\n')
}

function serializeManifest(manifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`
}

function checkWithoutCargo(rootDir) {
  const manifestPath = join(rootDir, MANIFEST_REL_PATH)
  const noticesPath = join(rootDir, NOTICES_REL_PATH)
  if (!existsSync(manifestPath)) {
    throw new Error(`Missing ${MANIFEST_REL_PATH}. Run "bun run licences:generate" where cargo is available.`)
  }
  if (!existsSync(noticesPath)) {
    throw new Error(`Missing ${NOTICES_REL_PATH}. Run "bun run licences:generate" where cargo is available.`)
  }

  const existing = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const npm = collectNpmPackages(rootDir)
  const rootPkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'))

  const problems = []
  if (existing.app?.version !== rootPkg.version) {
    problems.push(`${MANIFEST_REL_PATH} app.version is ${existing.app?.version}, expected ${rootPkg.version}`)
  }
  if (JSON.stringify(existing.frontend) !== JSON.stringify(npm.entries)) {
    problems.push(`${MANIFEST_REL_PATH} frontend packages differ from node_modules. Run "bun run licences:generate".`)
  }
  if (JSON.stringify(existing.authors) !== JSON.stringify(AUTHORS)) {
    problems.push(`${MANIFEST_REL_PATH} authors differ from scripts/licences.mjs. Run "bun run licences:generate".`)
  }
  if (JSON.stringify(existing.tools) !== JSON.stringify(INTEGRATED_TOOLS)) {
    problems.push(`${MANIFEST_REL_PATH} tools differ from scripts/licences.mjs. Run "bun run licences:generate".`)
  }

  const lockPackages = parseCargoLock(readFileSync(join(rootDir, 'src-tauri/Cargo.lock'), 'utf8'))
  const directRust = parseCargoTomlDirectDeps(readFileSync(join(rootDir, 'src-tauri/Cargo.toml'), 'utf8'))
  const manifestRustNames = new Set()

  if (!Array.isArray(existing.rust) || existing.rust.length === 0) {
    problems.push(`${MANIFEST_REL_PATH} has no Rust crates`)
  } else {
    for (const crate of existing.rust) {
      const key = `${crate.name}@${crate.version}`
      manifestRustNames.add(crate.name)
      if (!lockPackages.has(key)) {
        problems.push(`${MANIFEST_REL_PATH} lists Rust crate ${key}, which is not in src-tauri/Cargo.lock. Run "bun run licences:generate".`)
      }
      // If local Cargo cache happens to be present, verify license string matches Cargo.toml.
      const cachedDir = findRegistryCrateDir(crate.name, crate.version)
      if (cachedDir && existsSync(join(cachedDir, 'Cargo.toml'))) {
        const tomlText = readFileSync(join(cachedDir, 'Cargo.toml'), 'utf8')
        const licMatch = tomlText.match(/^license\s*=\s*"([^"]+)"/m)
        if (licMatch && licMatch[1] !== crate.license) {
          problems.push(`Rust crate ${key} licence changed from "${crate.license}" to "${licMatch[1]}". Run "bun run licences:generate".`)
        }
      }
    }
    for (const depName of directRust) {
      if (!manifestRustNames.has(depName)) {
        problems.push(`Direct Rust dependency "${depName}" from src-tauri/Cargo.toml is missing from ${MANIFEST_REL_PATH}. Run "bun run licences:generate".`)
      }
    }
  }

  const violations = validateManifest({ ...existing, frontend: npm.entries })
  if (violations.length > 0) {
    problems.push(`Licence policy violations:\n${formatViolations(violations)}`)
  }

  const noticesText = readFileSync(noticesPath, 'utf8')
  for (const required of ['Copyright (c) 2026 Dean Hart', 'Mozilla Public License', 'SIL OPEN FONT LICENSE', 'GitNexus']) {
    if (!noticesText.includes(required)) {
      problems.push(`${NOTICES_REL_PATH} is missing required notice text: "${required}"`)
    }
  }

  if (problems.length > 0) {
    throw new Error(`Licence check failed:\n${problems.join('\n')}`)
  }

  console.log(
    `Licences OK (${npm.entries.length} frontend, ${existing.rust.length} Rust verified against Cargo.lock, ${existing.tools.length} tools; cargo not installed).`,
  )
}

function main([command]) {
  if (command !== 'generate' && command !== 'check') {
    throw new Error('Usage: node scripts/licences.mjs generate | check')
  }

  if (command === 'check' && !hasCargoBinary()) {
    checkWithoutCargo(ROOT)
    return
  }

  if (!hasCargoBinary()) {
    throw new Error('cargo is required to run "licences:generate" so Rust crate metadata can be resolved.')
  }

  const npm = collectNpmPackages(ROOT)
  const rust = collectRustCrates(ROOT)
  const manifest = buildManifest(ROOT, npm.entries, rust.entries)
  const violations = validateManifest(manifest)
  if (violations.length > 0) {
    throw new Error(`Licence policy violations:\n${formatViolations(violations)}`)
  }

  const licenceTexts = collectStandardLicenceTexts(ROOT, rust.dirsByName)
  const notices = renderNotices(manifest, npm.copyrights, rust.copyrights, licenceTexts)
  const json = serializeManifest(manifest)

  const manifestPath = join(ROOT, MANIFEST_REL_PATH)
  const noticesPath = join(ROOT, NOTICES_REL_PATH)

  if (command === 'generate') {
    writeFileSync(manifestPath, json)
    writeFileSync(noticesPath, notices)
    console.log(
      `Generated ${MANIFEST_REL_PATH} and ${NOTICES_REL_PATH} (${manifest.frontend.length} frontend, ${manifest.rust.length} Rust, ${manifest.tools.length} tools).`,
    )
    return
  }

  const problems = []
  if (!existsSync(manifestPath)) {
    problems.push(`Missing ${MANIFEST_REL_PATH}. Run "bun run licences:generate".`)
  } else if (readFileSync(manifestPath, 'utf8') !== json) {
    problems.push(`${MANIFEST_REL_PATH} is out of date. Run "bun run licences:generate".`)
  }

  if (!existsSync(noticesPath)) {
    problems.push(`Missing ${NOTICES_REL_PATH}. Run "bun run licences:generate".`)
  } else if (readFileSync(noticesPath, 'utf8') !== notices) {
    problems.push(`${NOTICES_REL_PATH} is out of date. Run "bun run licences:generate".`)
  }

  if (problems.length > 0) {
    throw new Error(`Licence check failed:\n${problems.join('\n')}`)
  }

  console.log(
    `Licences OK (${manifest.frontend.length} frontend, ${manifest.rust.length} Rust, ${manifest.tools.length} tools).`,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}

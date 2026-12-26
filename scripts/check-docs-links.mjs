import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'cache', '.vitepress'])
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.ico', '.avif'])

/**
 * Compute GitHub- and VitePress-compatible heading slugs for a heading line.
 * Returns a Set of accepted slug variants so both platforms' conventions match.
 */
export function headingSlugs(rawHeading) {
  const customMatch = rawHeading.match(/\s*\{#([^}]+)\}\s*$/)
  const slugs = new Set()
  if (customMatch) {
    slugs.add(customMatch[1].trim().toLowerCase())
  }
  const cleaned = rawHeading
    .replace(/\s*\{#[^}]+\}\s*$/, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[*_~]/g, '')
    .trim()
    .toLowerCase()

  const github = cleaned
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')

  const vitepress = cleaned
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/[\s-]+/g, '-')

  if (github) slugs.add(github)
  if (vitepress) slugs.add(vitepress)
  return slugs
}

/** Collect all heading anchor slugs in a Markdown document (ignoring fenced code blocks). */
export function collectHeadingSlugs(markdown) {
  const seenCounts = new Map()
  const allSlugs = new Set()
  let inFence = false
  let fenceChar = ''
  let inFrontmatter = false

  const lines = markdown.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (i === 0 && line.trim() === '---') {
      inFrontmatter = true
      continue
    }
    if (inFrontmatter) {
      if (line.trim() === '---') inFrontmatter = false
      continue
    }

    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/)
    if (fenceMatch) {
      const char = fenceMatch[1][0]
      if (!inFence) {
        inFence = true
        fenceChar = char
      } else if (char === fenceChar) {
        inFence = false
        fenceChar = ''
      }
      continue
    }
    if (inFence) continue

    const headingMatch = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/)
    if (!headingMatch) continue

    const variants = [...headingSlugs(headingMatch[1])]
    const primary = variants[0]
    if (!primary) continue
    const count = seenCounts.get(primary) ?? 0
    seenCounts.set(primary, count + 1)

    for (const slug of variants) {
      allSlugs.add(count === 0 ? slug : `${slug}-${count}`)
    }
  }
  return allSlugs
}

function stripInlineCode(line) {
  return line.replace(/`+[^`]*`+/g, match => ' '.repeat(match.length))
}

function parseLinkTarget(raw) {
  let target = raw.trim()
  if (target.startsWith('<')) {
    const end = target.indexOf('>')
    if (end !== -1) return target.slice(1, end).trim()
  }
  // Drop optional title: path "title" or path 'title'
  const spaceIdx = target.search(/\s/)
  if (spaceIdx !== -1) {
    target = target.slice(0, spaceIdx)
  }
  return target
}

/**
 * Extract all markdown links, images, reference definitions, HTML src/href attributes,
 * and VitePress frontmatter src/link fields from a Markdown file.
 */
export function extractMarkdownReferences(markdown) {
  const refs = []
  const lines = markdown.split(/\r?\n/)
  let inFence = false
  let fenceChar = ''
  let inFrontmatter = false

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1
    const line = lines[i]

    if (i === 0 && line.trim() === '---') {
      inFrontmatter = true
      continue
    }
    if (inFrontmatter) {
      if (line.trim() === '---') {
        inFrontmatter = false
        continue
      }
      const fmSrc = line.match(/^\s*src:\s*['"]?([^'"\s#]+(?:#[^'"\s]*)?)['"]?\s*$/)
      if (fmSrc) {
        refs.push({ kind: 'image', target: fmSrc[1], line: lineNumber })
      }
      const fmLink = line.match(/^\s*link:\s*['"]?([^'"\s]+)['"]?\s*$/)
      if (fmLink) {
        refs.push({ kind: 'link', target: fmLink[1], line: lineNumber })
      }
      continue
    }

    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/)
    if (fenceMatch) {
      const char = fenceMatch[1][0]
      if (!inFence) {
        inFence = true
        fenceChar = char
      } else if (char === fenceChar) {
        inFence = false
        fenceChar = ''
      }
      continue
    }
    if (inFence) continue

    const clean = stripInlineCode(line)

    // Reference-style link definition: [label]: target
    const refDef = clean.match(/^\s*\[[^\]]+\]:\s*(\S+)/)
    if (refDef) {
      const target = parseLinkTarget(refDef[1])
      if (target) refs.push({ kind: 'link', target, line: lineNumber })
      continue
    }

    // Inline markdown links & images: [text](target) and ![alt](target)
    const mdPattern = /(!?)\[[^\]]*\]\(([^)]+)\)/g
    for (const match of clean.matchAll(mdPattern)) {
      const isImage = match[1] === '!'
      const target = parseLinkTarget(match[2])
      if (target) {
        refs.push({ kind: isImage ? 'image' : 'link', target, line: lineNumber })
      }
    }

    // HTML <img src="...">, <img :src="withBase('...')">, and <a href="...">
    const htmlPattern = /<(img|a)\b[^>]*?(?::(src|href)=["']withBase\(['"]([^'"]+)['"]\)["']|\b(?<!:)(src|href)=["']([^"']+)["'])/gi
    for (const match of clean.matchAll(htmlPattern)) {
      const tag = match[1].toLowerCase()
      const attr = (match[2] ?? match[4]).toLowerCase()
      const target = (match[3] ?? match[5]).trim()
      if (tag === 'img' && attr === 'src') {
        refs.push({ kind: 'image', target, line: lineNumber })
      } else if (tag === 'a' && attr === 'href') {
        refs.push({ kind: 'link', target, line: lineNumber })
      }
    }
  }

  return refs
}

/** Extract VitePress base and internal links/assets from docs-site/.vitepress/config.ts. */
export function extractVitePressConfigRefs(configText) {
  const baseMatch = configText.match(/\bbase:\s*['"]([^'"]+)['"]/)
  const base = baseMatch ? baseMatch[1] : '/'
  const refs = []
  const lines = configText.split(/\r?\n/)

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const lineNumber = i + 1
    if (/^\s*\/\//.test(line)) continue

    for (const match of line.matchAll(/\b(logo|link|href):\s*['"]([^'"]+)['"]/g)) {
      const key = match[1]
      const target = match[2].trim()
      const kind = key === 'logo' || key === 'href' ? 'image' : 'link'
      refs.push({ kind, target, line: lineNumber })
    }
  }

  return { base, refs }
}

function isExternalTarget(target) {
  return /^(?:https?:|mailto:|tel:|data:|javascript:|file:)/i.test(target)
}

function walkMarkdownFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walkMarkdownFiles(full, out)
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      out.push(full)
    }
  }
  return out
}

export function collectMarkdownFiles(rootDir) {
  const files = []
  const readme = path.join(rootDir, 'README.md')
  if (fs.existsSync(readme)) files.push(readme)
  walkMarkdownFiles(path.join(rootDir, 'docs'), files)
  walkMarkdownFiles(path.join(rootDir, 'docs-site'), files)
  return files
}

function isExistingFile(p) {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

function isExistingPath(p) {
  try {
    const stat = fs.statSync(p)
    return stat.isFile() || stat.isDirectory()
  } catch {
    return false
  }
}

function stripVitePressBase(targetPath, base) {
  if (base && base !== '/' && targetPath.startsWith(base)) {
    return '/' + targetPath.slice(base.length).replace(/^\/+/, '')
  }
  return targetPath
}

function resolveDocTarget({ sourceFile, rawTarget, kind, rootDir, docsSiteDir, vitePressBase }) {
  const [withoutQuery] = rawTarget.split('?')
  const hashIdx = withoutQuery.indexOf('#')
  const pathPart = hashIdx === -1 ? withoutQuery : withoutQuery.slice(0, hashIdx)
  const rawAnchor = hashIdx === -1 ? '' : withoutQuery.slice(hashIdx + 1)
  const anchor = rawAnchor ? decodeURIComponent(rawAnchor).toLowerCase() : ''

  let decodedPath = pathPart
  try {
    decodedPath = decodeURIComponent(pathPart)
  } catch {
    decodedPath = pathPart
  }

  // Same-file anchor
  if (!decodedPath) {
    return { resolvedFile: sourceFile, exists: true, anchor, isMarkdownTarget: sourceFile.endsWith('.md') }
  }

  const inDocsSite = path.resolve(sourceFile).startsWith(path.resolve(docsSiteDir) + path.sep)

  // Root-relative paths inside docs-site (e.g., /guide/installation, /screenshots/foo.webp, /BeadSpecPlus/favicon.svg)
  if (decodedPath.startsWith('/')) {
    if (!inDocsSite) {
      const candidate = path.join(rootDir, decodedPath.replace(/^\/+/, ''))
      const exists = kind === 'image' ? isExistingFile(candidate) : isExistingPath(candidate)
      return { resolvedFile: candidate, exists, anchor, isMarkdownTarget: candidate.endsWith('.md') }
    }

    const stripped = stripVitePressBase(decodedPath, vitePressBase).replace(/^\/+/, '')
    const publicCandidate = path.join(docsSiteDir, 'public', stripped)
    const directCandidate = path.join(docsSiteDir, stripped)
    const ext = path.extname(stripped).toLowerCase()

    if (kind === 'image' || IMAGE_EXTENSIONS.has(ext)) {
      if (isExistingFile(publicCandidate)) {
        return { resolvedFile: publicCandidate, exists: true, anchor, isMarkdownTarget: false }
      }
      if (isExistingFile(directCandidate)) {
        return { resolvedFile: directCandidate, exists: true, anchor, isMarkdownTarget: false }
      }
      return { resolvedFile: publicCandidate, exists: false, anchor, isMarkdownTarget: false }
    }

    const candidates = [
      directCandidate,
      directCandidate.endsWith('.md') ? null : `${directCandidate}.md`,
      path.join(directCandidate, 'index.md'),
      publicCandidate,
    ].filter(Boolean)

    for (const candidate of candidates) {
      if (isExistingFile(candidate)) {
        return { resolvedFile: candidate, exists: true, anchor, isMarkdownTarget: candidate.endsWith('.md') }
      }
    }
    return { resolvedFile: directCandidate, exists: false, anchor, isMarkdownTarget: false }
  }

  // Relative paths
  const baseDir = path.dirname(sourceFile)
  const resolved = path.resolve(baseDir, decodedPath)

  if (kind === 'image') {
    return { resolvedFile: resolved, exists: isExistingFile(resolved), anchor, isMarkdownTarget: false }
  }

  if (isExistingFile(resolved)) {
    return { resolvedFile: resolved, exists: true, anchor, isMarkdownTarget: resolved.endsWith('.md') }
  }
  if (inDocsSite) {
    const mdCandidate = resolved.endsWith('.md') ? resolved : `${resolved}.md`
    if (isExistingFile(mdCandidate)) {
      return { resolvedFile: mdCandidate, exists: true, anchor, isMarkdownTarget: true }
    }
    const indexCandidate = path.join(resolved, 'index.md')
    if (isExistingFile(indexCandidate)) {
      return { resolvedFile: indexCandidate, exists: true, anchor, isMarkdownTarget: true }
    }
  }
  if (isExistingPath(resolved)) {
    return { resolvedFile: resolved, exists: true, anchor, isMarkdownTarget: false }
  }

  return { resolvedFile: resolved, exists: false, anchor, isMarkdownTarget: false }
}

/**
 * Check internal links, images, heading anchors, and VitePress config links
 * across README.md, docs/, and docs-site/.
 */
export function checkDocsLinks({ rootDir }) {
  const absRoot = path.resolve(rootDir)
  const docsSiteDir = path.join(absRoot, 'docs-site')
  const configPath = path.join(docsSiteDir, '.vitepress', 'config.ts')

  const slugCache = new Map()
  const getSlugs = (filePath) => {
    const abs = path.resolve(filePath)
    if (!slugCache.has(abs)) {
      const content = fs.readFileSync(abs, 'utf8')
      slugCache.set(abs, collectHeadingSlugs(content))
    }
    return slugCache.get(abs)
  }

  let vitePressBase = '/'
  const errors = []
  let filesChecked = 0
  let linksChecked = 0

  if (isExistingFile(configPath)) {
    filesChecked++
    const configText = fs.readFileSync(configPath, 'utf8')
    const { base, refs } = extractVitePressConfigRefs(configText)
    vitePressBase = base
    for (const ref of refs) {
      if (isExternalTarget(ref.target)) continue
      linksChecked++
      const result = resolveDocTarget({
        sourceFile: configPath,
        rawTarget: ref.target,
        kind: ref.kind,
        rootDir: absRoot,
        docsSiteDir,
        vitePressBase,
      })
      if (!result.exists) {
        errors.push({
          file: path.relative(absRoot, configPath),
          line: ref.line,
          kind: ref.kind,
          target: ref.target,
          reason: `Target not found (${path.relative(absRoot, result.resolvedFile)})`,
        })
      }
    }
  }

  const mdFiles = collectMarkdownFiles(absRoot)
  for (const filePath of mdFiles) {
    filesChecked++
    const content = fs.readFileSync(filePath, 'utf8')
    const refs = extractMarkdownReferences(content)
    for (const ref of refs) {
      if (isExternalTarget(ref.target)) continue
      linksChecked++
      const result = resolveDocTarget({
        sourceFile: filePath,
        rawTarget: ref.target,
        kind: ref.kind,
        rootDir: absRoot,
        docsSiteDir,
        vitePressBase,
      })
      if (!result.exists) {
        errors.push({
          file: path.relative(absRoot, filePath),
          line: ref.line,
          kind: ref.kind,
          target: ref.target,
          reason: `${ref.kind === 'image' ? 'Image' : 'Link target'} not found (${path.relative(absRoot, result.resolvedFile)})`,
        })
        continue
      }
      if (result.anchor && result.isMarkdownTarget && isExistingFile(result.resolvedFile)) {
        const slugs = getSlugs(result.resolvedFile)
        if (!slugs.has(result.anchor)) {
          errors.push({
            file: path.relative(absRoot, filePath),
            line: ref.line,
            kind: ref.kind,
            target: ref.target,
            reason: `Heading anchor "#${result.anchor}" not found in ${path.relative(absRoot, result.resolvedFile)}`,
          })
        }
      }
    }
  }

  return { filesChecked, linksChecked, errors }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
if (isMain) {
  const rootDir = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd()
  const { filesChecked, linksChecked, errors } = checkDocsLinks({ rootDir })
  if (errors.length > 0) {
    console.error(`Found ${errors.length} broken documentation link(s) across ${filesChecked} files (${linksChecked} links checked):`)
    for (const err of errors) {
      console.error(`  ${err.file}:${err.line} [${err.kind}] ${err.target} -> ${err.reason}`)
    }
    process.exit(1)
  }
  console.log(`Docs link check passed: ${linksChecked} internal links/images across ${filesChecked} files.`)
}

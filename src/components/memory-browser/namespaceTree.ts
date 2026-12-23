export interface Namespace {
  /** The whole key prefix, such as `branch:main|worktree:harbor`. */
  path: string
  /** Its last part, which is what tells it apart from its neighbours. */
  name: string
  depth: number
  count: number
}

/** Every key prefix with the number of keys below it, each directly under its parent. */
export function buildNamespaceTree(keys: string[]): Namespace[] {
  const counts = new Map<string, number>()
  for (const key of keys) {
    let path = ''
    for (const part of key.split('|')) {
      path = path ? `${path}|${part}` : part
      counts.set(path, (counts.get(path) ?? 0) + 1)
    }
  }
  return [...counts]
    .map(([path, count]) => ({ path, count, parts: path.split('|') }))
    .sort((a, b) => compareParts(a.parts, b.parts))
    .map(({ path, count, parts }) => ({ path, count, name: parts[parts.length - 1], depth: parts.length - 1 }))
}

/** Compares part by part. Comparing whole paths can put `main-2` between `main` and its children. */
function compareParts(a: string[], b: string[]) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i].localeCompare(b[i]) || (a[i] < b[i] ? -1 : 1)
  }
  return a.length - b.length
}

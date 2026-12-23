const FIRST = ['status', 'tasks', 'agents']

const label = (key: string) => {
  const text = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** The simple values in the metadata of a Ruflo session, as name and text. */
export function sessionFacts(metadata: string | null): Array<[name: string, value: string]> {
  let data: unknown
  try {
    data = JSON.parse(metadata ?? '')
  } catch {
    return []
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return []
  const rank = (key: string) => FIRST.includes(key) ? FIRST.indexOf(key) : FIRST.length
  return Object.entries(data)
    .filter(([, value]) => (typeof value === 'string' && value.trim() !== '') || typeof value === 'number' || typeof value === 'boolean')
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([key, value]) => [label(key), value === true ? 'Yes' : value === false ? 'No' : String(value)])
}

/** Storage that ends with the page. The sample shares its origin with the app, and so its real storage. */
export function memoryStorage(entries: Record<string, string> = {}): Storage {
  const items = new Map(Object.entries(entries))
  return {
    get length() { return items.size },
    key: index => [...items.keys()][index] ?? null,
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, String(value)) },
    removeItem: key => { items.delete(key) },
    clear: () => items.clear(),
  }
}

/** Puts memory in place of the storage of the app. Throws when the browser does not allow it. */
export function isolateStorage(target: Window, entries: Record<string, string>) {
  for (const [name, storage] of [['localStorage', memoryStorage(entries)], ['sessionStorage', memoryStorage()]] as const) {
    Object.defineProperty(target, name, { configurable: true, value: storage })
    if (target[name] !== storage) throw new Error(`The sample could not get a ${name} of its own`)
  }
}

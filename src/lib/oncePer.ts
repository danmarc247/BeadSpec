/**
 * `derive`, worked out once per source object. Every component that asks gets the same result,
 * which matters where results are compared by identity. The source must not be changed.
 */
export function oncePer<Source extends object, Result>(derive: (source: Source) => Result): (source: Source) => Result {
  const known = new WeakMap<Source, { result: Result }>()
  return source => {
    let entry = known.get(source)
    if (!entry) known.set(source, entry = { result: derive(source) })
    return entry.result
  }
}

export interface StorageLike {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

function isStorageLike(candidate: unknown): candidate is StorageLike {
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    typeof (candidate as Partial<StorageLike>).getItem === 'function' &&
    typeof (candidate as Partial<StorageLike>).setItem === 'function'
  )
}

/** The storage of the window. `null` outside a window, or when access is refused. */
export function browserStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined') return null
    return isStorageLike(window.localStorage) ? window.localStorage : null
  } catch {
    return null
  }
}

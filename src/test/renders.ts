interface Fiber {
  tag: number
  flags: number
  type: unknown
  child: Fiber | null
  sibling: Fiber | null
  alternate: Fiber | null
}

/** Function, class, forwardRef and memo components. */
const COMPONENTS = new Set([0, 1, 11, 14, 15])
/** Set by React on a component that rendered, as opposed to one it passed over. */
const PERFORMED_WORK = 1

function nameOf(type: unknown): string {
  if (typeof type === 'function') return (type as { displayName?: string }).displayName ?? type.name
  if (typeof type !== 'object' || type === null) return ''
  const { displayName, render, type: inner } = type as { displayName?: string; render?: unknown; type?: unknown }
  return displayName ?? nameOf(render ?? inner)
}

const rendered = new Map<string, number>()

function visit(first: Fiber | null, isNew: boolean) {
  for (let fiber = first; fiber; fiber = fiber.sibling) {
    const before = isNew ? null : fiber.alternate
    if (COMPONENTS.has(fiber.tag) && (!before || fiber.flags & PERFORMED_WORK)) {
      const name = nameOf(fiber.type) || 'anonymous'
      rendered.set(name, (rendered.get(name) ?? 0) + 1)
    }
    if (!before || fiber.child !== before.child) visit(fiber.child, !before)
  }
}

// The hook that React offers to its developer tools. React looks for it once, when it loads,
// so a test imports this file before everything that imports React.
Object.assign(globalThis, {
  __REACT_DEVTOOLS_GLOBAL_HOOK__: {
    renderers: new Map(),
    supportsFiber: true,
    checkDCE() {},
    inject: () => 1,
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onCommitFiberRoot: (_id: number, root: { current: Fiber }) => visit(root.current, false),
  },
})

/** Runs `action` and returns how often each component rendered because of it. */
export async function rendersDuring(action: () => Promise<void>): Promise<Record<string, number>> {
  rendered.clear()
  await action()
  return Object.fromEntries(rendered)
}

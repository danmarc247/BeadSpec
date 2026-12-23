import type { ReactNode } from 'react'

/** The original output of a program, for whoever wants to read it. */
export function RawOutput({ label = 'Technical details', children }: { label?: string; children: ReactNode }) {
  return (
    <details className="mt-2 text-xs">
      <summary className="w-fit cursor-default text-(--color-fg-subtle) select-none hover:text-(--color-fg)">{label}</summary>
      <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-(--color-bg) p-3 font-mono leading-5 whitespace-pre-wrap text-(--color-fg-muted) select-text [overflow-wrap:anywhere]">{children}</pre>
    </details>
  )
}

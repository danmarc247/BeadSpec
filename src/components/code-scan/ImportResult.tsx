import { Notice } from '../openspec/parts'
import type { ImportState } from './useImport'

/** What the import did. Findings that failed stay selected, so that the button tries them again. */
export function ImportResult({ result }: { result: ImportState }) {
  const { created, existing, failures, stopped, done, total } = result
  const text = [
    created > 0 && `${created} ${created === 1 ? 'issue was' : 'issues were'} created.`,
    existing > 0 && `${existing} ${existing === 1 ? 'finding has' : 'findings have'} an issue already.`,
    failures.length > 0 && `${failures.length} could not be created and ${failures.length === 1 ? 'is' : 'are'} still selected.`,
    stopped && `Stopped after ${done} of ${total}.`,
  ].filter(Boolean).join(' ')
  // Most failures have the same cause.
  const reasons = [...new Set(failures.map(({ error }) => error))].slice(0, 3)
  return (
    <Notice role="status" tone={failures.length > 0 ? 'danger' : 'success'} className="mx-5 mb-2.5 shrink-0">
      {text || 'Nothing was created.'}
      {reasons.map(reason => <p key={reason} className="mt-1 text-xs text-(--color-fg-muted)">{reason}</p>)}
    </Notice>
  )
}

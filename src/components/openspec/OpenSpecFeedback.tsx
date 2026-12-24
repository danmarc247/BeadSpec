import { useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { Button } from '../ui/Button'

export function feedbackUrl(summary: string, steps: string) {
  const params = new URLSearchParams({
    template: 'bug_report.yml',
    title: 'Feedback: ' + summary.trim().slice(0, 62),
    what_happened: summary.trim(),
  })
  if (steps.trim()) params.set('repro', steps.trim())
  return 'https://github.com/Fission-AI/OpenSpec/issues/new?' + params.toString()
}

export function OpenSpecFeedback() {
  const [summary, write] = useState('')
  const [steps, explain] = useState('')
  const [failed, fail] = useState(false)
  const field = 'mt-1 block w-full rounded-md border border-(--color-border-control) bg-(--color-bg) p-2 text-sm'
  return <div className="space-y-3">
    <p>Report an OpenSpec problem to Fission-AI/OpenSpec. Keep private details out of the report. Opening the form sends this draft to GitHub in the browser URL. You decide whether to publish it there.</p>
    <label className="block">What happened?
      <textarea className={field} rows={3} maxLength={500} value={summary} onChange={event => write(event.target.value)} />
    </label>
    <label className="block">Steps to reproduce
      <textarea className={field} rows={4} maxLength={800} value={steps} onChange={event => explain(event.target.value)} />
    </label>
    <Button disabled={!summary.trim()} onClick={async () => {
      fail(false)
      try { await openUrl(feedbackUrl(summary, steps)) } catch { fail(true) }
    }}>Open draft on GitHub</Button>
    {failed && <p role="alert">Could not open the browser. Your draft is still here.</p>}
  </div>
}

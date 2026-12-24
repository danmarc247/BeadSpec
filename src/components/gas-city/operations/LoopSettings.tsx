import type { LoopOptions } from '../../../bindings'
import { selectClass } from '../formulas/useCityFormulas'

export const defaults: LoopOptions = {
  gate: 'manual', iterations: 5, condition: '', trigger: '', timeout_action: 'iterate',
  timeout_seconds: 300, title: '', evaluate_prompt: '',
}

export function LoopSettings({ options, change }: { options: LoopOptions; change: (next: LoopOptions) => void }) {
  const update = (patch: Partial<LoopOptions>) => change({ ...options, ...patch })
  const field = (label: string, key: 'title' | 'trigger' | 'condition' | 'evaluate_prompt', hint = '') =>
    <label className="grid gap-1">{label}<input className={selectClass} value={options[key]} placeholder={hint}
      onChange={event => update({ [key]: event.target.value })} /></label>
  return <details>
    <summary className="cursor-pointer">Gate, iteration limit and triggers</summary>
    <div className="mt-2 grid gap-2">
      {field('Loop title', 'title')}
      <label className="grid gap-1">Iteration limit
        <input type="number" min={1} max={100} className={selectClass} value={options.iterations || ''}
          onChange={event => update({ iterations: Number(event.target.value) })} />
      </label>
      <label className="grid gap-1">Gate
        <select className={selectClass} value={options.gate}
          onChange={event => update({ gate: event.target.value, condition: '' })}>
          <option value="manual">Manual review</option>
          <option value="condition">Condition script</option>
          <option value="hybrid">Hybrid</option>
        </select>
      </label>
      {options.gate !== 'manual' && <>
        {field('Gate script', 'condition', 'checks/pass')}
        <label className="grid gap-1">Timeout in seconds
          <input type="number" min={1} max={86400} className={selectClass} value={options.timeout_seconds || ''}
            onChange={event => update({ timeout_seconds: Number(event.target.value) })} />
        </label>
        <label className="grid gap-1">On timeout
          <select className={selectClass} value={options.timeout_action} onChange={event => update({ timeout_action: event.target.value })}>
            <option value="iterate">Next iteration</option><option value="manual">Ask for review</option>
            <option value="retry">Retry</option><option value="terminate">End loop</option>
          </select>
        </label>
      </>}
      {field('Event trigger script (optional)', 'trigger', 'checks/ready')}
      {field('Evaluation prompt (optional)', 'evaluate_prompt')}
      <p>Use executable script paths relative to the city or rig. Leave the event trigger empty to begin immediately.</p>
    </div>
  </details>
}

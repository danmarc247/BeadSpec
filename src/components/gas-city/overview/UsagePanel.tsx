import type { UsageWindow } from '../../../bindings'
import { Nothing, Panel } from '../shared/Panel'
import { useUsage } from '../useGasCity'
import { uptimeText } from './cityMapModel'
import { compact, costText, tokenText } from './usageText'

export function UsagePanel() {
  const { data, isError, isPending } = useUsage()
  return (
    <Panel tour="gas-city-usage" title="Usage" icon="Gauge" aside="Estimated by Gas City">
      {isPending ? <Nothing icon="Loader">Loading usage</Nothing>
        : isError || !data.available || !data.today ? <Nothing icon="CircleHelp">Gas City has no usage numbers yet.</Nothing>
        : (
          <table className="w-full text-sm">
            <thead className="text-xs text-(--color-fg-muted)">
              <tr>
                <th scope="col"><span className="sr-only">Measure</span></th>
                <th scope="col" className="px-4 pt-3 text-right font-normal">Today</th>
                {data.last_24h && <th scope="col" className="px-4 pt-3 text-right font-normal">Last 24 hours</th>}
              </tr>
            </thead>
            <tbody>
              {ROWS.map(([label, value]) => (
                <tr key={label}>
                  <th scope="row" className="px-4 py-1.5 text-left font-normal text-(--color-fg-muted) last:pb-3">{label}</th>
                  <td className="px-4 py-1.5 text-right tabular-nums">{value(data.today!)}</td>
                  {data.last_24h && <td className="px-4 py-1.5 text-right tabular-nums">{value(data.last_24h)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </Panel>
  )
}

const ROWS: [string, (usage: UsageWindow) => string][] = [
  ['Cost', costText],
  ['Tokens in and out', tokenText],
  ['Calls to a model', usage => compact(usage.model_calls)],
  ['Agent time', usage => usage.compute_seconds === null ? '?' : uptimeText(usage.compute_seconds)],
]

import type { AgentRow, SessionRow, UsageWindow } from '../../../bindings'
import { uptimeText } from './cityMapModel'
import { compact, money } from './usageText'

export interface SessionUsageEstimate {
  session: SessionRow
  name: string
  provider: string | null
  working: boolean
  /** Share of today's city total in (0, 1]. */
  share: number
  /** Whole percentage for display. */
  percent: number
  cost_usd: number
  input_tokens: number
  output_tokens: number
  model_calls: number
  compute_seconds: number
}

const WORKING_WEIGHT = 2
const IDLE_WEIGHT = 1

const num = (value: number | null) => value ?? 0

/**
 * Estimates each live session's share of today's city usage.
 * Gas City reports aggregate totals only, so active working sessions are weighted above idle live sessions.
 */
export function estimateSessionUsage(
  usage: UsageWindow,
  agents: readonly AgentRow[],
  otherSessions: readonly SessionRow[] = [],
): SessionUsageEstimate[] {
  const cost = num(usage.cost_usd)
  const input = num(usage.input_tokens)
  const output = num(usage.output_tokens)
  const compute = num(usage.compute_seconds)
  const hasUsage = cost > 0 || usage.model_calls > 0 || input > 0 || output > 0 || compute > 0
  if (!hasUsage) return []

  const seen = new Set<string>()
  const entries: Array<{ session: SessionRow; name: string; provider: string | null; working: boolean }> = []

  for (const agent of agents) {
    if (agent.housekeeping || !agent.session || !agent.session.live) continue
    if (seen.has(agent.session.id)) continue
    seen.add(agent.session.id)
    entries.push({
      session: agent.session,
      name: agent.name,
      provider: agent.session.provider ?? agent.provider,
      working: agent.state === 'working' || agent.session.active_bead !== null,
    })
  }

  for (const session of otherSessions) {
    if (!session.live || seen.has(session.id)) continue
    seen.add(session.id)
    entries.push({
      session,
      name: session.title ?? session.agent ?? session.id,
      provider: session.provider,
      working: session.active_bead !== null,
    })
  }

  if (entries.length === 0) return []

  const totalWeight = entries.reduce((sum, entry) => sum + (entry.working ? WORKING_WEIGHT : IDLE_WEIGHT), 0)

  return entries
    .map(entry => {
      const share = (entry.working ? WORKING_WEIGHT : IDLE_WEIGHT) / totalWeight
      return {
        ...entry,
        share,
        percent: Math.round(share * 100),
        cost_usd: cost * share,
        input_tokens: input * share,
        output_tokens: output * share,
        model_calls: Math.round(usage.model_calls * share),
        compute_seconds: compute * share,
      }
    })
    .sort((a, b) => Number(b.working) - Number(a.working) || b.share - a.share || a.name.localeCompare(b.name))
}

/** Formats the estimated primary and secondary values for one session row. */
export function sessionUsageText(row: SessionUsageEstimate, usage: UsageWindow): { primary: string; secondary: string } {
  const cost = num(usage.cost_usd)
  const totalTokens = num(usage.input_tokens) + num(usage.output_tokens)
  const compute = num(usage.compute_seconds)
  const tokens = row.input_tokens + row.output_tokens
  if (cost > 0) {
    const detail = totalTokens > 0
      ? `~${compact(tokens)} tok`
      : compute > 0
        ? `~${uptimeText(row.compute_seconds)}`
        : null
    return {
      primary: `~${money(row.cost_usd)}`,
      secondary: detail ? `${row.percent}% · ${detail}` : `${row.percent}%`,
    }
  }
  if (totalTokens > 0) {
    const calls = usage.model_calls > 0 ? `~${compact(row.model_calls)} ${row.model_calls === 1 ? 'call' : 'calls'}` : null
    return {
      primary: `~${compact(tokens)} tok`,
      secondary: calls ? `${row.percent}% · ${calls}` : `${row.percent}%`,
    }
  }
  if (usage.model_calls > 0) {
    return {
      primary: `~${compact(row.model_calls)} ${row.model_calls === 1 ? 'call' : 'calls'}`,
      secondary: `${row.percent}%`,
    }
  }
  return {
    primary: `~${uptimeText(row.compute_seconds)}`,
    secondary: `${row.percent}%`,
  }
}

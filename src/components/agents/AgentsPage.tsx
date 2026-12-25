import { useState } from 'react'
import type { AgentActionResult, AgentPart, AgentPartKind, AgentPartState, AgentPlan, CodingAgent } from '../../bindings'
import { useActiveProject } from '../../hooks/useProject'
import { useApplyAgentPlan, useCodingAgents, type AgentRequest } from '../../hooks/useCodingAgents'
import { errorMessage } from '../../lib/errorMessage'
import { environmentIcon } from '../tools/labels'
import { Badge, type BadgeVariant } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { AgentPlanPanel } from './AgentPlanPanel'

const PART_LABEL: Record<AgentPartKind, string> = { skill: 'Skill', server: 'MCP tools' }

const STATE: Record<AgentPartState, { variant: BadgeVariant; label: string }> = {
  missing: { variant: 'muted', label: 'Not installed' },
  current: { variant: 'success', label: 'Ready' },
  outdated: { variant: 'info', label: 'Update available' },
  edited: { variant: 'default', label: 'Edited by you' },
  foreign: { variant: 'default', label: 'Not from BeadSpec+' },
  program_missing: { variant: 'danger', label: 'Program is missing' },
  unreadable: { variant: 'danger', label: 'File cannot be used' },
}

const badge = (part: AgentPart): { variant: BadgeVariant; label: string } =>
  part.off && part.state === 'current' ? { variant: 'default', label: 'Switched off' } : STATE[part.state]

const OUTCOME: Record<AgentActionResult['outcome'], { variant: BadgeVariant; label: string }> = {
  succeeded: { variant: 'success', label: 'Done' },
  partly: { variant: 'danger', label: 'Partly done' },
  failed: { variant: 'danger', label: 'Failed' },
}

const ACTION = { install: 'Install', update: 'Update', remove: 'Remove' }

export function AgentsPage() {
  const targetPath = useActiveProject()
  // A plan or result belongs to one computer, so another project starts afresh.
  return <AgentList key={targetPath ?? ''} targetPath={targetPath} />
}

function AgentList({ targetPath }: { targetPath: string | null }) {
  const { data: report, error, isFetching, refetch } = useCodingAgents(targetPath)
  const apply = useApplyAgentPlan(targetPath)
  const [request, setRequest] = useState<AgentRequest | null>(null)
  const [result, setResult] = useState<AgentActionResult | null>(null)

  const start = (next: AgentRequest) => {
    setResult(null)
    setRequest(next)
  }
  const confirm = async (plan: AgentPlan) => {
    if (!request) return
    const { agentId, action } = request
    try {
      setResult(await apply.mutateAsync({ ...request, token: plan.token }))
      setRequest(null)
    } catch (problem) {
      // The panel stays open, and shows the change as it would be now.
      setResult({ agent_id: agentId, action, outcome: 'failed', message: String(problem) })
    }
  }

  return (
    <div data-tour="coding-agents" className="@container flex flex-col gap-4">
      <p className="text-sm text-(--color-fg-muted)">
        Let your coding agents work with your issues and plans. Each agent gets a skill, which
        explains how to use BeadSpec+, and BeadSpec+’s tools, through its MCP server. You see every
        change before it is made.
      </p>

      {error ? (
        <ErrorState
          title="Could not look for coding agents"
          description="BeadSpec+ could not find out what is installed where this project lives."
          details={errorMessage(error, 'Could not look for coding agents.')}
          retry={() => void refetch()}
        />
      ) : !report ? (
        <div role="status" aria-label="Looking for coding agents" className="flex flex-col gap-2">
          {[0, 1, 2, 3, 4].map(index => <Skeleton key={index} className="h-16 w-full rounded-md" />)}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="gap-1.5" data-testid="agents-environment">
              <Icon name={environmentIcon(report.environment_kind)} size="sm" className="h-3.5 w-3.5" />
              {report.environment_label}
            </Badge>
            <span className="text-xs text-(--color-fg-muted)">{summary(report.agents)}</span>
            <Button
              className="ml-auto"
              variant="secondary"
              size="sm"
              loading={isFetching}
              leadingIcon={<Icon name="RefreshCw" size="sm" />}
              onClick={() => void refetch()}
            >
              Look again
            </Button>
          </div>

          {report.server.problem && (
            <div data-testid="agents-server-problem" className="flex items-start gap-2 rounded-md border border-(--color-border) bg-(--color-warning-subtle) px-3 py-2 text-xs text-(--color-warning-fg)">
              <Icon name="TriangleAlert" size="sm" className="mt-0.5 shrink-0" />
              <span><strong className="font-medium">BeadSpec+’s MCP server is missing here.</strong> {report.server.problem}</span>
            </div>
          )}

          <ul className="divide-y divide-(--color-border) overflow-hidden rounded-lg border border-(--color-border) bg-(--color-surface)">
            {report.agents.map(agent => (
              <li key={agent.id} data-testid={`agent-row-${agent.id}`} data-tour="agent-row" data-tour-item={agent.id} className="flex flex-col gap-2.5 px-4 py-3">
                <AgentRow
                  agent={agent}
                  busy={apply.isPending}
                  onAction={action => start({ agentId: agent.id, action, replaceOwn: false })}
                />
                {result?.agent_id === agent.id && (
                  <Result result={result} onDismiss={() => setResult(null)} />
                )}
                {request?.agentId === agent.id && (
                  <AgentPlanPanel
                    name={agent.name}
                    targetPath={targetPath}
                    request={request}
                    demo={report.environment_kind === 'demo'}
                    busy={apply.isPending}
                    onReplaceOwn={replaceOwn => start({ ...request, replaceOwn })}
                    onConfirm={plan => void confirm(plan)}
                    onCancel={() => setRequest(null)}
                  />
                )}
              </li>
            ))}
          </ul>

          <div className="flex flex-col gap-1.5 text-xs text-(--color-fg-muted)">
            <p>
              <strong className="font-medium text-(--color-fg)">T3 Code and Paseo</strong> start these
              same agents with their own settings, so one setup per agent is enough.
            </p>
            <p>
              The setup does not apply to an agent that is started with another settings folder. Each row shows its folder.
            </p>
          </div>
        </>
      )}
    </div>
  )
}

const isReady = (agent: CodingAgent) =>
  !agent.blocked && agent.parts.every(part => part.state === 'current' && !part.off)

function summary(agents: CodingAgent[]): string {
  const found = agents.filter(agent => agent.found)
  if (found.length === 0) return 'No coding agent found'
  return `${found.length} of ${agents.length} found · ${found.filter(isReady).length} ready`
}

function AgentRow({ agent, busy, onAction }: {
  agent: CodingAgent
  busy: boolean
  onAction: (action: AgentRequest['action']) => void
}) {
  const showParts = agent.found || agent.parts.some(part => part.state !== 'missing')
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <h3 className="text-sm font-medium text-(--color-fg)">{agent.name}</h3>
        {agent.found
          ? <span className="font-mono text-xs text-(--color-fg-muted)">{agent.version ?? 'Version unknown'}</span>
          : <Badge variant="muted">Not found</Badge>}
        <div className="ml-auto flex items-center gap-1.5">
          {agent.actions.map(action => (
            <Button
              key={action}
              variant={action === 'remove' ? 'ghost' : 'primary'}
              size="sm"
              disabled={busy}
              aria-label={action === 'remove' ? `Remove BeadSpec+ from ${agent.name}` : `${ACTION[action]} for ${agent.name}`}
              onClick={() => onAction(action)}
            >
              {ACTION[action]}
            </Button>
          ))}
        </div>
      </div>

      {showParts && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-(--color-fg-muted)">
          {agent.parts.map(part => (
            <span key={part.kind} className="flex items-center gap-1.5">
              {PART_LABEL[part.kind]}
              <Badge variant={badge(part).variant}>{badge(part).label}</Badge>
            </span>
          ))}
          <span>Settings folder <code className="break-all font-mono text-2xs">{agent.config_folder}</code></span>
        </div>
      )}

      {agent.blocked && <p className="text-xs text-(--color-fg)">{agent.blocked}</p>}

      <details className="text-xs text-(--color-fg-muted)">
        <summary className="w-fit cursor-pointer select-none hover:text-(--color-fg)">
          What works<span className="sr-only"> with {agent.name}</span>, and details
        </summary>
        <div className="mt-2 flex flex-col gap-3">
          <Points title="Works" icon="Check" points={agent.works} />
          <Points title="Good to know" icon="Info" points={agent.limits} />
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
            {agent.program_path && <Fact name="Program"><code className="break-all font-mono text-2xs">{agent.program_path}</code></Fact>}
            {agent.parts.map(part => <Fact key={part.kind} name={PART_LABEL[part.kind]}><PartFile part={part} /></Fact>)}
            <Fact name="Checked with">{agent.name} {agent.checked_with}</Fact>
          </dl>
        </div>
      </details>
    </div>
  )
}

function PartFile({ part }: { part: AgentPart }) {
  return (
    <>
      <code className="break-all font-mono text-2xs">{part.path}</code>
      {part.notes.map(note => <span key={note} className="block">{note}</span>)}
    </>
  )
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return <><dt>{name}</dt><dd className="min-w-0 text-(--color-fg)">{children}</dd></>
}

function Points({ title, icon, points }: { title: string; icon: 'Check' | 'Info'; points: string[] }) {
  return (
    <div>
      <p className="font-medium text-(--color-fg)">{title}</p>
      <ul className="mt-1 flex flex-col gap-1">
        {points.map(point => (
          <li key={point} className="flex items-start gap-1.5">
            <Icon name={icon} size="sm" className="mt-px h-3.5 w-3.5 shrink-0" />
            <span>{point}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Result({ result, onDismiss }: { result: AgentActionResult; onDismiss: () => void }) {
  const { variant, label } = OUTCOME[result.outcome]
  return (
    <div
      role={result.outcome === 'succeeded' ? 'status' : 'alert'}
      data-testid={`agent-result-${result.agent_id}`}
      className="flex items-start gap-2 rounded-md border border-(--color-border) bg-(--color-bg) px-3 py-2 text-xs text-(--color-fg)"
    >
      <Badge variant={variant}>{label}</Badge>
      <span className="min-w-0 flex-1 break-words">{result.message}</span>
      <Button variant="ghost" size="xs" aria-label="Dismiss result" onClick={onDismiss}><Icon name="X" size="sm" /></Button>
    </div>
  )
}

import { useState } from 'react'
import { useSetAppState } from '../../../contexts/HashStateContext'
import { leaveSetup } from '../../../stores/onboarding'
import { useViews } from '../../layout/useViews'
import { viewSelectionState } from '../../../lib/viewSelection'
import type { ProjectCapabilities, ToolStatus } from '../../../bindings'
import { useActiveProject, useProjectCapabilities } from '../../../hooks/useProject'
import { useToolsReport } from '../../../hooks/useTools'
import { wordingFor, type TopicId, type Wording } from '../../../lib/help'
import { errorMessage } from '../../../lib/errorMessage'
import { toolFacts, type ToolId } from '../../../lib/toolFacts'
import type { WorkspaceRole } from '../../../stores/moduleSettings'
import { HelpLink } from '../../help/HelpLink'
import { Notice } from '../../projects/Problem'
import { AutoCheckSwitch } from '../../tools/AutoCheckSwitch'
import { ToolManager } from '../../tools/ToolManager'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { StepPage } from '../StepPage'
import { useSetup } from '../setupContext'

interface ToolRow { id: string; facts: ToolId; topic: TopicId; terms?: string; usedBy: (project: ProjectCapabilities) => boolean }

const ROWS: readonly ToolRow[] = [
  { id: 'bd', facts: 'beads', topic: 'beads.what', usedBy: project => project.has_beads },
  { id: 'openspec', facts: 'openspec', topic: 'openspec.what', usedBy: project => project.has_openspec },
  { id: 'gc', facts: 'gas-city', topic: 'gas-city.what', usedBy: project => project.has_gas_city },
  { id: 'gitnexus', facts: 'gitnexus', topic: 'gitnexus.what', terms: 'Noncommercial use only', usedBy: project => project.has_gitnexus },
]

/** Managers read what a tool gives them, as in the rest of the app. */
const MANAGER_NAMES: Partial<Record<ToolId, string>> = { beads: 'Work items', openspec: 'Plans', 'gas-city': 'Agent teams' }

const rowsFor = (role: WorkspaceRole) => ROWS
  .filter(row => role === 'developer' || !toolFacts(row.facts).developerOnly)
  .map(row => {
    const { name, summary, stores, needed } = toolFacts(row.facts)
    const read = (text: Wording) => wordingFor(text, role)
    return { ...row, name: (role === 'manager' && MANAGER_NAMES[row.facts]) || read(name), summary: read(summary), stores: firstSentence(read(stores)), needed }
  })

/** The rest is one click away, in the help. */
const firstSentence = (text: string) => text.split(/(?<=\.)\s/)[0]

const showWhole = (panel: HTMLElement | null) => panel?.scrollIntoView({ block: 'nearest' })

export function ToolsStep() {
  const { role } = useSetup()
  const project = useActiveProject()
  const setState = useSetAppState()
  const { views } = useViews()
  const destination = role === 'manager' ? 'progress' : 'ready'
  const canStart = project && views.some(view => view.id === destination)
  const capabilities = useProjectCapabilities()
  const { data: report, error, refetch } = useToolsReport(project)
  const [open, setOpen] = useState<{ id: string; action: 'install' | 'update' } | null>(null)

  const rows = rowsFor(role)
  const here = !report || report.environment_kind === 'local' || (report.environment_kind === 'demo' && !project?.match(/^(ssh:|\\\\|wsl:)/))
  const beads = report?.tools.find(tool => tool.id === 'bd')
  const missing = beads !== undefined && !beads.installed
  const { title, lead } = role === 'manager' ? managerText(report !== undefined, missing, here) : developerText(project !== null, here)

  return (
    <StepPage
      title={title}
      secondary={canStart && !open && !missing && report && (
        <Button size="lg" onClick={() => { setState(viewSelectionState(destination)); leaveSetup() }}>
          {role === 'manager' ? 'Open Progress' : 'Show ready work'}
        </Button>
      )}
      lead={lead}
      context={role === 'manager'
        ? 'This check verifies whether the required helper program is ready on this computer. Optional parts can be added later.'
        : 'This check inspects which CLIs are installed where the project lives. Missing optional tools only disable their views.'}
    >
      {error && !open
        ? (
          <Notice title="Could not look for the tools" details={errorMessage(error, 'Unknown error')} actions={<Button size="sm" onClick={() => void refetch()}>Try again</Button>}>
            You can go on. Settings shows the tools later.
          </Notice>
        )
        : !report
          ? <div aria-busy="true" role="status" aria-label="Looking for the tools" className="flex flex-col gap-3 rounded-xl bg-(--color-surface) p-5">{rows.map(row => <Skeleton key={row.id} className="h-10 w-full rounded-md" />)}</div>
          : (
            <ul className="divide-y divide-(--color-border) rounded-xl bg-(--color-surface) px-5 py-1">
              {rows.map(row => {
                const tool = report.tools.find(entry => entry.id === row.id)
                if (!tool) return null
                return (
                  <li key={row.id} className="py-3">
                    {open?.id === row.id
                      ? (
                        <div ref={showWhole} className="flex flex-col items-end gap-2">
                          <div className="w-full"><ToolManager targetPath={project} only={row.id} start={open.action} /></div>
                          <Button variant="ghost" size="sm" onClick={() => setOpen(null)}>Back to the list</Button>
                        </div>
                      )
                      : <Row row={row} tool={tool} role={role} used={capabilities ? row.usedBy(capabilities) : false} onOpen={action => setOpen({ id: row.id, action })} />}
                  </li>
                )
              })}
            </ul>
          )}
      {report && rows.some(row => report.tools.some(tool => tool.id === row.id && !tool.installed)) && (
        <p className="mt-3 flex items-start gap-2 px-1 text-xs text-(--color-fg-subtle)">
          <Icon name="ShieldCheck" size="sm" className="mt-0.5 shrink-0" />
          “Add” shows the exact command first. Nothing runs until you agree.
        </p>
      )}
      <div className="mt-4 rounded-xl bg-(--color-surface) px-5"><AutoCheckSwitch /></div>
    </StepPage>
  )
}

function managerText(known: boolean, missing: boolean, here: boolean) {
  if (missing) {
    return {
      title: 'Beads is not installed',
      lead: 'BeadSpec+ needs a small program called Beads to read your team’s work. You can add it here, or continue and ask a developer to do it.',
    }
  }
  return {
    title: !known ? 'What BeadSpec+ needs' : here ? 'This computer has what you need' : 'The tools you need are installed',
    lead: 'BeadSpec+ reads the work and the plans that your team already keeps in the project. You do not have to set up anything else.',
  }
}

function developerText(project: boolean, here: boolean) {
  return {
    title: project ? 'Tools for this project' : 'Tools on this computer',
    lead: `Only Beads is needed. The others each add a part of the app, and you can add them later.${here ? '' : ' They have to be installed where the project is.'}`,
  }
}

interface RowProps { row: ReturnType<typeof rowsFor>[number]; tool: ToolStatus; role: WorkspaceRole; used: boolean; onOpen: (action: 'install' | 'update') => void }

function Row({ row, tool, role, used, onOpen }: RowProps) {
  const tooOld = tool.status === 'outdated_unsupported'
  const state = tooOld ? 'Too old' : tool.installed ? 'Ready' : 'Not installed'
  return (
    <div className="flex items-center gap-3.5">
      <Icon
        name={tooOld ? 'CircleAlert' : tool.installed ? 'CircleCheck' : 'CircleDashed'}
        size="lg"
        aria-label={state}
        className={`shrink-0 ${tooOld ? 'text-(--color-danger)' : tool.installed ? 'text-(--color-success)' : 'text-(--color-fg-subtle)'}`}
      />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-medium">{row.name}</span>
          <span className="text-xs text-(--color-fg-subtle)">{[row.needed ? 'Needed' : used ? 'Used by this project' : 'Optional', row.terms].filter(Boolean).join(' · ')}</span>
        </p>
        <p className="text-sm text-(--color-fg-muted)">{row.summary}</p>
        <p className="mt-0.5 text-xs text-(--color-fg-subtle)">
          <span className="sr-only">Stores: </span><InlineCode text={row.stores} />{' '}
          <HelpLink topic={row.topic} text="More" label={`More about ${row.name}`} />
        </p>
      </div>
      {!tool.installed
        ? <Button variant={row.needed ? 'primary' : 'secondary'} leadingIcon={<Icon name="Plus" size="sm" />} aria-label={`Add ${row.name}`} onClick={() => onOpen('install')}>Add</Button>
        : tooOld
          ? <Button variant="primary" aria-label={`Update ${row.name}`} onClick={() => onOpen('update')}>Update</Button>
          : role === 'developer' && <span className="shrink-0 text-xs text-(--color-fg-subtle) tabular-nums">{tool.installed_version ?? 'Installed'}</span>}
    </div>
  )
}

/** The texts mark names of files with backticks. */
function InlineCode({ text }: { text: string }) {
  return text.split('`').map((part, index) => index % 2 ? <code key={index} className="font-mono">{part}</code> : part)
}

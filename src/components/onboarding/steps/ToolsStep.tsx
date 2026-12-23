import { useState } from 'react'
import type { ProjectCapabilities, ToolStatus } from '../../../bindings'
import { useActiveProject, useProjectCapabilities } from '../../../hooks/useProject'
import { useToolsReport } from '../../../hooks/useTools'
import type { WorkspaceRole } from '../../../stores/moduleSettings'
import { Notice } from '../../projects/Problem'
import { ToolManager } from '../../tools/ToolManager'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { StepPage } from '../StepPage'
import { useSetup } from '../setupContext'

interface ToolRow { id: string; name: string; text: string; needed?: boolean; usedBy: (project: ProjectCapabilities) => boolean }

const ROWS: Record<WorkspaceRole, readonly ToolRow[]> = {
  manager: [
    { id: 'bd', name: 'Work items', text: 'Tasks, bugs and questions, and who has them', needed: true, usedBy: project => project.has_beads },
    { id: 'openspec', name: 'Plans', text: 'What was written down before building, and how far it is', usedBy: project => project.has_openspec },
    { id: 'gc', name: 'Agent teams', text: 'What AI workers are doing for your team', usedBy: project => project.has_gas_city },
  ],
  developer: [
    { id: 'bd', name: 'Beads', text: 'Stores issues and their history', needed: true, usedBy: project => project.has_beads },
    { id: 'openspec', name: 'OpenSpec', text: 'Keeps written plans for changes, and checks them', usedBy: project => project.has_openspec },
    { id: 'gc', name: 'Gas City', text: 'Runs teams of coding agents', usedBy: project => project.has_gas_city },
    { id: 'gitnexus', name: 'GitNexus', text: 'Shows which code an issue touches. Free for non-commercial use', usedBy: project => project.has_gitnexus },
  ],
}

const showWhole = (panel: HTMLElement | null) => panel?.scrollIntoView({ block: 'nearest' })

export function ToolsStep() {
  const { role } = useSetup()
  const project = useActiveProject()
  const capabilities = useProjectCapabilities()
  const { data: report, error, refetch } = useToolsReport(project)
  const [open, setOpen] = useState<{ id: string; action: 'install' | 'update' } | null>(null)

  const here = !report || report.environment_kind === 'local' || (report.environment_kind === 'demo' && !project?.match(/^(ssh:|\\\\|wsl:)/))
  const beads = report?.tools.find(tool => tool.id === 'bd')
  const missing = beads !== undefined && !beads.installed
  const { title, lead } = role === 'manager' ? managerText(report !== undefined, missing, here) : developerText(project !== null, here)

  return (
    <StepPage title={title} lead={lead}>
      {error
        ? (
          <Notice title="Could not look for the tools" details={String(error)} actions={<Button size="sm" onClick={() => void refetch()}>Try again</Button>}>
            You can go on. Settings shows the tools later.
          </Notice>
        )
        : !report
          ? <div aria-busy="true" role="status" aria-label="Looking for the tools" className="flex flex-col gap-3 rounded-xl bg-(--color-surface) p-5">{ROWS[role].map(row => <Skeleton key={row.id} className="h-10 w-full rounded-md" />)}</div>
          : (
            <ul className="divide-y divide-(--color-border) rounded-xl bg-(--color-surface) px-5 py-1">
              {ROWS[role].map(row => {
                const tool = report.tools.find(entry => entry.id === row.id)
                if (!tool) return null
                return (
                  <li key={row.id} className="py-3.5">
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
      {report && ROWS[role].some(row => report.tools.some(tool => tool.id === row.id && !tool.installed)) && (
        <p className="mt-3 flex items-start gap-2 px-1 text-xs text-(--color-fg-subtle)">
          <Icon name="ShieldCheck" size="sm" className="mt-0.5 shrink-0" />
          “Add” shows the exact command first. Nothing runs until you agree.
        </p>
      )}
    </StepPage>
  )
}

function managerText(known: boolean, missing: boolean, here: boolean) {
  if (missing) {
    return {
      title: 'One thing is missing',
      lead: 'BeadSpec needs a small program called Beads to read your team’s work. You can add it here, or go on and ask a developer to do it.',
    }
  }
  return {
    title: !known ? 'What BeadSpec needs' : here ? 'This computer has what you need' : 'Everything you need is there',
    lead: 'BeadSpec reads the work and the plans that your team already keeps in the project. You do not have to set up anything else.',
  }
}

function developerText(project: boolean, here: boolean) {
  return {
    title: project ? 'Tools for this project' : 'Tools on this computer',
    lead: `Only Beads is needed. The others each add a part of the app, and you can add them later.${here ? '' : ' They have to be installed where the project is.'}`,
  }
}

interface RowProps { row: ToolRow; tool: ToolStatus; role: WorkspaceRole; used: boolean; onOpen: (action: 'install' | 'update') => void }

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
          <span className="text-xs text-(--color-fg-subtle)">{row.needed ? 'Needed' : used ? 'Used by this project' : 'Optional'}</span>
        </p>
        <p className="text-sm text-(--color-fg-muted)">{row.text}</p>
      </div>
      {!tool.installed
        ? <Button variant={row.needed ? 'primary' : 'secondary'} leadingIcon={<Icon name="Plus" size="sm" />} aria-label={`Add ${row.name}`} onClick={() => onOpen('install')}>Add</Button>
        : tooOld
          ? <Button variant="primary" aria-label={`Update ${row.name}`} onClick={() => onOpen('update')}>Update</Button>
          : role === 'developer' && <span className="shrink-0 text-xs text-(--color-fg-subtle) tabular-nums">{tool.installed_version ?? 'Installed'}</span>}
    </div>
  )
}

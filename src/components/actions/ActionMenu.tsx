import { useState, type ReactNode } from 'react'
import {
  actionLabel, findAction, hasOptions, offeredActions, type Action, type ActionContext, type ActionOption, type OfferedAction,
} from '../../lib/actions/registry'
import { countIssues, type IssueInfo } from '../../lib/issueChanges'
import { shortcutLabel } from '../../lib/shortcuts'
import { Menu, MenuHeading, MenuItem, MenuSeparator } from '../ui/Menu'
import { openPalette } from './uiState'
import { useActionContext } from './useActionContext'

/** Longer lists are searched in the command palette. */
const MAX_OPTIONS = 12

interface ActionMenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  issues: readonly IssueInfo[]
  trigger?: ReactNode
  point?: { x: number; y: number } | null
  align?: 'start' | 'end'
  /** Opens straight at the values of one action, for a button such as "Status". */
  actionId?: string
  /** Leave these out, because they have a button next to the menu. */
  without?: readonly string[]
}

/** The page with the ways to link an issue to another one. */
const CONNECT = 'connect'

/** Every action for these issues, straight from the action list. */
export function ActionMenu({ issues, actionId, without, ...menu }: ActionMenuProps) {
  const getContext = useActionContext()
  const [page, setPage] = useState<string | null>(null)
  const shown = actionId ?? page
  const label = issues.length === 1 ? issues[0].id : countIssues(issues.length)

  return (
    <Menu
      {...menu}
      label={`Actions for ${label}`}
      page={shown ?? ''}
      isTall={shown === null}
      onBack={page && !actionId ? () => setPage(null) : undefined}
      onOpenChange={open => { setPage(null); menu.onOpenChange(open) }}
    >
      {menu.open && (shown === CONNECT
        ? (
          <>
            <MenuHeading>Connect {label}</MenuHeading>
            <Entries offered={offeredActions(getContext(issues), 'issue').filter(({ action }) => action.section === 'connect')} context={getContext(issues)} onPage={setPage} />
          </>
        )
        : shown ? <Options action={findAction(shown)} context={getContext(issues)} issues={issues} />
        : (
          <>
            <MenuHeading>{issues.length === 1 ? `${issues[0].id} · ${issues[0].title}` : `${label} selected`}</MenuHeading>
            <FirstPage context={getContext(issues)} without={without} onPage={setPage} />
          </>
        ))}
    </Menu>
  )
}

interface PageProps {
  context: ActionContext
  onPage: (id: string) => void
}

function FirstPage({ context, without = [], onPage }: PageProps & { without?: readonly string[] }) {
  const offered = offeredActions(context, 'issue').filter(({ action }) => !without.includes(action.id))
  const isOpen = ({ action }: OfferedAction) => action.id === 'issue.open'
  const main = offered.filter(({ action }) => !action.section || action.section === 'change')
  const reads = main.filter(({ action }) => action.undo === 'nothing')
  const connects = offered.some(({ action }) => action.section === 'connect')
  const groups = [
    reads.filter(isOpen),
    main.filter(({ action }) => action.undo !== 'nothing'),
    reads.filter(entry => !isOpen(entry)),
    offered.filter(({ action }) => action.section === 'remove'),
  ].filter(group => group.length > 0)
  return groups.map((group, i) => (
    <div key={group[0].action.id} role="group">
      {i > 0 && <MenuSeparator />}
      <Entries offered={group} context={context} onPage={onPage} />
      {connects && group.some(({ action }) => action.id === 'issue.comment') && (
        <MenuItem icon="Link2" opensPage onSelect={() => onPage(CONNECT)}>Connect to another issue</MenuItem>
      )}
    </div>
  ))
}

function Entries({ offered, context, onPage }: PageProps & { offered: readonly OfferedAction[] }) {
  return offered.map(({ action, label, reason }) => (
    <MenuItem
      key={action.id}
      icon={action.icon}
      shortcut={action.shortcut && shortcutLabel(action.shortcut)}
      reason={reason}
      danger={action.section === 'remove'}
      opensPage={hasOptions(action)}
      onSelect={() => (hasOptions(action) ? onPage(action.id) : action.run(context))}
    >
      {label}
    </MenuItem>
  ))
}

function Options({ action, context, issues }: { action: Action; context: ActionContext; issues: readonly IssueInfo[] }) {
  if (!hasOptions(action)) return null
  const options = action.options(context)
  const pick = ({ change }: ActionOption) => context.services.apply(issues, change)
  return (
    <>
      <MenuHeading>{actionLabel(action, context.audience)}</MenuHeading>
      {options.slice(0, MAX_OPTIONS).map(option => (
        <MenuItem key={option.id} checked={option.current ?? false} onSelect={() => pick(option)}>{option.label}</MenuItem>
      ))}
      {(action.typed || options.length > MAX_OPTIONS) && (
        <>
          <MenuSeparator />
          <MenuItem icon="Search" onSelect={() => openPalette({ actionId: action.id, issues })}>Search or type another…</MenuItem>
        </>
      )}
    </>
  )
}

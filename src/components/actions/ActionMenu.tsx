import { useState, type ReactNode } from 'react'
import {
  actionLabel, findAction, hasOptions, offeredActions, type Action, type ActionContext, type ActionOption,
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
      onBack={page && !actionId ? () => setPage(null) : undefined}
      onOpenChange={open => { setPage(null); menu.onOpenChange(open) }}
    >
      {menu.open && (shown
        ? <Options action={findAction(shown)} context={getContext(issues)} issues={issues} />
        : (
          <>
            <MenuHeading>{issues.length === 1 ? `${issues[0].id} · ${issues[0].title}` : `${label} selected`}</MenuHeading>
            <Entries context={getContext(issues)} without={without} onPage={setPage} />
          </>
        ))}
    </Menu>
  )
}

function Entries({ context, without = [], onPage }: { context: ActionContext; without?: readonly string[]; onPage: (id: string) => void }) {
  const entries = offeredActions(context, 'issue').filter(({ action }) => !without.includes(action.id))
  return entries.map(({ action, label, reason }, i) => (
    <div key={action.id}>
      {i > 0 && (action.undo === 'nothing') !== (entries[i - 1].action.undo === 'nothing') && <MenuSeparator />}
      <MenuItem
        icon={action.icon}
        shortcut={action.shortcut && shortcutLabel(action.shortcut)}
        reason={reason}
        opensPage={hasOptions(action)}
        onSelect={() => (hasOptions(action) ? onPage(action.id) : action.run(context))}
      >
        {label}
      </MenuItem>
    </div>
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

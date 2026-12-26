import { useMemo } from 'react'
import { useSetAppState } from '../../contexts/HashStateContext'
import {
  deserializeGroupConfig,
  parseFilterDimensions,
  serializeGroupConfig,
  type GroupConfig,
} from '../../lib/filterParser'
import { isGitContextLabel, useGitViews } from '../../stores/moduleSettings'
import type { Task } from '../../bindings'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

const STRUCTURAL_PREFIXES = new Set(['worker'])

export const GROUP_BY_FIELD_OPTIONS = [
  { value: 'field:status', label: 'Status' },
  { value: 'field:priority', label: 'Priority' },
  { value: 'field:assignee', label: 'Assignee' },
  { value: 'field:task_type', label: 'Type' },
] as const

export interface GroupByOptionsProps {
  allTasks: Task[]
  visibleTasks: Task[]
  config: GroupConfig
  close: () => void
}

/** What can be grouped by. Reads the labels of every issue, so it exists only while the menu is open. */
export function GroupByOptions({ allTasks, visibleTasks, config, close }: GroupByOptionsProps) {
  const setState = useSetAppState()

  const enableGitCodeViews = useGitViews()
  const allLabels = useMemo(
    () => allTasks.flatMap(t => enableGitCodeViews ? t.labels : t.labels.filter(l => !isGitContextLabel(l))),
    [allTasks, enableGitCodeViews],
  )
  const { dimensions: allDimensions } = useMemo(() => parseFilterDimensions(allLabels), [allLabels])
  const allLabelPrefixes = useMemo(
    () => allDimensions
      .filter(d => d.isStructured && !STRUCTURAL_PREFIXES.has(d.key))
      .map(d => d.key)
      .sort(),
    [allDimensions],
  )
  const visibleLabels = useMemo(
    () => visibleTasks.flatMap(t => enableGitCodeViews ? t.labels : t.labels.filter(l => !isGitContextLabel(l))),
    [visibleTasks, enableGitCodeViews],
  )
  const { dimensions: visibleDimensions } = useMemo(() => parseFilterDimensions(visibleLabels), [visibleLabels])
  const visibleLabelPrefixSet = useMemo(
    () => new Set(visibleDimensions.filter(d => d.isStructured && !STRUCTURAL_PREFIXES.has(d.key)).map(d => d.key)),
    [visibleDimensions],
  )

  const fieldEligibility = useMemo(() => {
    const hasAssignee = visibleTasks.some(t => t.assignee != null && t.assignee !== '')
    const taskTypes = new Set(visibleTasks.map(t => t.task_type).filter(Boolean))
    return {
      'field:status': true,
      'field:priority': true,
      'field:assignee': hasAssignee,
      'field:task_type': taskTypes.size > 1,
    } as Record<string, boolean>
  }, [visibleTasks])

  const selectConfig = (next: GroupConfig) => {
    setState({ groupBy: serializeGroupConfig(next) })
    close()
  }

  return (
    <div className="py-1.5">
      <Button
        variant="ghost"
        size="xs"
        onClick={() => selectConfig(null)}
        className={[
          'h-auto w-full justify-start gap-2 rounded-none border-0 px-3 py-1.5 font-normal',
          config === null
            ? 'bg-(--color-accent-subtle) text-(--color-fg)'
            : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi)',
        ].join(' ')}
      >
        <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${config === null ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-fg)' : 'border-(--color-border-control)'}`}>
          {config === null && <Icon name="Check" size="sm" className="h-2.5 w-2.5" />}
        </span>
        <span>None</span>
      </Button>

      <div className="mx-3 my-1 border-t border-(--color-border)" />
      <div className="px-3 pb-1">
        <span className="text-2xs font-medium text-(--color-fg-subtle)">By field</span>
      </div>
      {[...GROUP_BY_FIELD_OPTIONS].sort((a, b) => {
        const selA = config?.type === 'field' && `field:${config.field}` === a.value
        const selB = config?.type === 'field' && `field:${config.field}` === b.value
        const ea = (fieldEligibility[a.value] || selA) ? 0 : 1
        const eb = (fieldEligibility[b.value] || selB) ? 0 : 1
        return ea - eb
      }).map(opt => {
        const isSelected = config?.type === 'field' && `field:${config.field}` === opt.value
        const eligible = fieldEligibility[opt.value]
        const isDisabled = !eligible && !isSelected
        return (
          <Button
            key={opt.value}
            variant="ghost"
            size="xs"
            disabled={isDisabled}
            onClick={() => {
              if (isDisabled) return
              if (isSelected) selectConfig(null)
              else selectConfig(deserializeGroupConfig(opt.value) as GroupConfig)
            }}
            className={[
              'h-auto w-full justify-start gap-2 rounded-none border-0 px-3 py-1.5 font-normal',
              isSelected
                ? 'bg-(--color-accent-subtle) text-(--color-fg)'
                : eligible
                  ? 'text-(--color-fg-muted) hover:bg-(--color-surface-hi)'
                  : 'cursor-default text-(--color-fg-faint)',
            ].join(' ')}
          >
            <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${isSelected ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-fg)' : 'border-(--color-border-control)'}`}>
              {isSelected && <Icon name="Check" size="sm" className="h-2.5 w-2.5" />}
            </span>
            <span>{opt.label}</span>
          </Button>
        )
      })}

      <div className="mx-3 my-1 border-t border-(--color-border)" />
      <div className="px-3 pb-1">
        <span className="text-2xs font-medium text-(--color-fg-subtle)">By label prefix</span>
      </div>
      {allLabelPrefixes.length === 0 ? (
        <div className="px-3 py-1.5 text-xs text-(--color-fg-faint)">
          No label prefixes found
        </div>
      ) : (
        [...allLabelPrefixes].sort((a, b) => {
          const selA = config?.type === 'label-prefix' && config.prefix === a
          const selB = config?.type === 'label-prefix' && config.prefix === b
          const ea = (visibleLabelPrefixSet.has(a) || selA) ? 0 : 1
          const eb = (visibleLabelPrefixSet.has(b) || selB) ? 0 : 1
          return ea - eb || a.localeCompare(b)
        }).map(prefix => {
          const isSelected = config?.type === 'label-prefix' && config.prefix === prefix
          const eligible = visibleLabelPrefixSet.has(prefix)
          const isDisabled = !eligible && !isSelected
          return (
            <Button
              key={prefix}
              variant="ghost"
              size="xs"
              disabled={isDisabled}
              onClick={() => {
                if (isDisabled) return
                if (isSelected) selectConfig(null)
                else selectConfig({ type: 'label-prefix', prefix })
              }}
              className={[
                'h-auto w-full justify-start gap-2 rounded-none border-0 px-3 py-1.5 font-normal',
                isSelected
                  ? 'bg-(--color-accent-subtle) text-(--color-fg)'
                  : eligible
                    ? 'text-(--color-fg-muted) hover:bg-(--color-surface-hi)'
                    : 'cursor-default text-(--color-fg-faint)',
              ].join(' ')}
            >
              <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${isSelected ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-fg)' : 'border-(--color-border-control)'}`}>
                {isSelected && <Icon name="Check" size="sm" className="h-2.5 w-2.5" />}
              </span>
              <span className="font-mono">{prefix}</span>
            </Button>
          )
        })
      )}
    </div>
  )
}

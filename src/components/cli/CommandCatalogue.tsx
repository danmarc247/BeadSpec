import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { CliCommand, CliProgram } from '../../bindings'
import { commands, unwrap } from '../../ipc'
import { cn } from '../../lib/cn'
import { errorMessage } from '../../lib/errorMessage'
import { useCliRuns } from '../../stores/cliRuns'
import { PlainButton } from '../gas-city/shared/PlainButton'
import { SearchField } from '../gas-city/shared/SearchField'
import { Pill } from '../gas-city/shared/StatePill'
import { Notice } from '../openspec/parts'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { CommandForm } from './CommandForm'
import { RISKS, type CliPlace } from './form'
import { RunResult } from './RunResult'

export interface CommandCatalogueProps {
  program: CliProgram
  place: CliPlace
  /** Rigs that a command can be limited to. */
  rigs?: readonly string[]
  /** Opens the part of the app that offers the same with more help. */
  onOpenView?: (view: string) => void
}

const nameOf = (command: CliCommand) => command.path.join(' ')

interface IndexedCommand {
  command: CliCommand
  haystack: string
}

function buildHaystack(command: CliCommand): string {
  const flags = command.flags.map(flag => `--${flag.name} ${flag.help}`).join(' ')
  return `${nameOf(command)} ${command.title} ${command.group} ${command.description} ${flags}`.toLowerCase()
}

function matchesIndexed(entry: IndexedCommand, terms: string[]): boolean {
  if (terms.length === 0) return true
  for (const term of terms) {
    if (!entry.haystack.includes(term)) return false
  }
  return true
}

/** Every command of a program, with a form for each. */
export function CommandCatalogue({ program, place, rigs = [], onOpenView }: CommandCatalogueProps) {
  const [search, setSearch] = useState('')
  const [withAgents, setWithAgents] = useState(false)
  const [chosen, setChosen] = useState<string | null>(null)
  const list = useQuery({ queryKey: ['cli-commands', program], queryFn: () => commands.listCliCommands(program), staleTime: Infinity })
  const address = place.context ? null : place.cityPath ?? place.projectPath
  const installed = useQuery({
    queryKey: ['cli-version', program, address], queryFn: () => unwrap(commands.readCliHelp(program, [], address)),
    retry: false, staleTime: 5 * 60_000, refetchOnWindowFocus: false,
  })
  // What the packs add depends on the city, so its own gc is asked. That starts nothing.
  const city = program === 'gc' && !place.context ? place.cityPath ?? null : null
  const packs = useQuery({
    queryKey: ['pack-commands', city], queryFn: () => unwrap(commands.listPackCommands(city!)), enabled: city !== null,
    retry: false, staleTime: 5 * 60_000, refetchOnWindowFocus: false,
  })
  const every = useMemo(() => [...list.data?.commands ?? [], ...packs.data ?? []], [list.data, packs.data])
  const indexed = useMemo(
    () => every.map(command => ({ command, haystack: buildHaystack(command) })),
    [every],
  )
  const groups = useMemo(() => {
    const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const byGroup = new Map<string, CliCommand[]>()
    for (const entry of indexed) {
      if (!withAgents && entry.command.mode === 'agent') continue
      if (!matchesIndexed(entry, terms)) continue
      let bucket = byGroup.get(entry.command.group)
      if (!bucket) {
        bucket = []
        byGroup.set(entry.command.group, bucket)
      }
      bucket.push(entry.command)
    }
    return [...byGroup].sort(([a], [b]) => a.localeCompare(b))
  }, [indexed, search, withAgents])

  if (list.isError) return <ErrorState title="Could not read the list of commands" description={errorMessage(list.error)} retry={() => void list.refetch()} />
  if (!list.data) return <div role="status" aria-label="Reading the commands"><Skeleton className="h-40 w-full" /></div>

  const { version } = list.data
  const command = every.find(other => nameOf(other) === chosen)
  const count = groups.reduce((sum, [, rows]) => sum + rows.length, 0)
  const other = installed.data?.version && installed.data.version !== version ? installed.data.version : null

  return (
    <div className="@container space-y-3 text-sm" data-slot="command-catalogue">
      {installed.isError && <Notice tone="warning">{errorMessage(installed.error)}</Notice>}
      {other && <Notice tone="warning">This list was made for {program} {version}, and {other} is installed. A command or option can differ. Read the installed help of a command before you use it.</Notice>}
      {packs.isError && <Notice tone="warning">Commands of the packs are missing. {errorMessage(packs.error)}</Notice>}
      <div className="grid min-w-0 gap-4 @3xl:grid-cols-[19rem_minmax(0,1fr)]">
        <div className={cn('min-w-0 space-y-2', command && 'hidden @3xl:block')}>
          <SearchField label="Search commands and options" value={search} onChange={setSearch} />
          <div className="flex items-center justify-between gap-2 text-xs text-(--color-fg-muted)">
            <span role="status">{count} {count === 1 ? 'command' : 'commands'}</span>
            <Button size="sm" variant="ghost" aria-pressed={withAgents} onClick={() => setWithAgents(!withAgents)}>{withAgents ? 'Hide commands for agents' : 'Show commands for agents'}</Button>
          </div>
          {count === 0 && (
            <div className="space-y-2 py-4">
              <p className="text-(--color-fg-muted)">No command matches this search.</p>
              <div className="flex flex-wrap gap-2">
                {search && (
                  <Button size="xs" variant="secondary" onClick={() => setSearch('')}>
                    Clear search
                  </Button>
                )}
                {!withAgents && (
                  <Button size="xs" variant="ghost" onClick={() => setWithAgents(true)}>
                    Include agent commands
                  </Button>
                )}
              </div>
            </div>
          )}
          <div className="space-y-1 @3xl:max-h-[36rem] @3xl:overflow-y-auto @3xl:pr-1">
            {groups.map(([group, rows]) => (
              <details key={group} open={search !== '' || rows.some(row => nameOf(row) === chosen) || undefined} className="group rounded-md border border-(--color-border)">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 font-medium">
                  <Icon name="ChevronRight" size="sm" className="shrink-0 text-(--color-fg-subtle) transition-transform group-open:rotate-90 motion-reduce:transition-none" />
                  <span className="min-w-0 flex-1">{group}</span>
                  <span className="text-xs tabular-nums text-(--color-fg-muted)">{rows.length}</span>
                </summary>
                <ul className="border-t border-(--color-border) p-1">
                  {rows.map(row => (
                    <li key={nameOf(row)}>
                      <PlainButton
                        onClick={() => setChosen(nameOf(row))}
                        aria-current={nameOf(row) === chosen || undefined}
                        className="flex w-full min-w-0 flex-col items-start rounded-sm px-2 py-1.5 whitespace-normal hover:bg-(--color-surface-hi) aria-[current]:bg-(--color-accent-subtle)"
                      >
                        <span>{row.title}</span>
                        <code className="max-w-full font-mono text-xs text-(--color-fg-muted) [overflow-wrap:anywhere]">{program} {nameOf(row)}</code>
                      </PlainButton>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </div>
        {command ? (
          <section aria-label={command.title} className="min-w-0 space-y-3">
            <Button size="sm" variant="ghost" className="@3xl:hidden" leadingIcon={<Icon name="ArrowLeft" size="sm" />} onClick={() => setChosen(null)}>All commands</Button>
            <header className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold">{command.title}</h3>
                <Pill tone={RISKS[command.risk].tone} title={RISKS[command.risk].explains}>{RISKS[command.risk].label}</Pill>
              </div>
              <code className="block font-mono text-xs text-(--color-fg-muted) [overflow-wrap:anywhere]">{command.usage}</code>
            </header>
            <CommandForm key={nameOf(command)} program={program} command={command} place={place} rigs={rigs} onOpenView={onOpenView} />
          </section>
        ) : (
          <p className="hidden self-start py-8 text-(--color-fg-muted) @3xl:block">Choose a command to see what it does and which options it has. Nothing runs until you say so.</p>
        )}
      </div>
      <RecentRuns />
    </div>
  )
}

function RecentRuns() {
  const runs = useCliRuns(state => state.runs)
  if (runs.length === 0) return null
  return (
    <section aria-label="Commands you ran" className="space-y-2 border-t border-(--color-border) pt-3">
      <h3 className="font-medium">Commands you ran</h3>
      {runs.map((run, at) => <RunResult key={run.token} run={run} open={at === 0} />)}
      <p className="text-xs text-(--color-fg-muted)">This list is kept until you close BeadSpec+.</p>
    </section>
  )
}

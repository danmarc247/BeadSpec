import { useEffect, useRef, useState, type ReactNode } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import type { CitySummary, GcInstall, PackContents, PackImport, PackLookup, PackRelease } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { MarkdownView } from '../../markdown/MarkdownView'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { CopyCommand } from '../shared/CopyCommand'
import { gcCommand } from '../shared/commands'
import { addChange, canChange, commandArgs, freeScopes } from './packChange'
import type { PackRequest } from './PackChangeDialog'
import { Fold, Panel } from '../shared/Panel'
import { PlainButton } from '../shared/PlainButton'
import { Pill } from '../shared/StatePill'
import { isAutomatic, isGone, needsNewerGc, originOf, PARTS, partsOf, runGroups, runName, samePack, scopeText, updateFor, versionOf, type PackRow, type Part } from './packModel'
import { PackPicture, PRIVATE_TEXT, PROBLEM_TEXT } from './parts'
import { useBroughtIn, useOpenPack } from './usePacks'
import { GitHubSetup } from '../github/GitHubSetup'

/** Everything about one pack, before and after a city has it. */
export function PackDetails({ row, rows, city, gc, loading, onBack, onChange }: {
  row: PackRow
  rows: PackRow[]
  city: CitySummary | null
  gc: GcInstall
  loading: boolean
  onBack: () => void
  onChange: (request: PackRequest) => void
}) {
  const { pack, lookup } = row
  const contents = lookup?.contents ?? null
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { title.current?.focus() }, [])

  return (
    <article aria-labelledby="pack-title" className="space-y-5" data-tour="pack">
      <Button variant="link" size="xs" leadingIcon={<Icon name="ArrowLeft" size="sm" />} onClick={onBack}>All packs</Button>
      <header className="flex flex-wrap items-start gap-4">
        <PackPicture contents={contents} large />
        <div className="min-w-0 flex-1 basis-72 space-y-1.5">
          <h2 id="pack-title" ref={title} tabIndex={-1} className="text-xl font-semibold leading-tight outline-none [overflow-wrap:anywhere]">{pack.name}</h2>
          <p className="max-w-3xl text-sm text-(--color-fg-muted)">{pack.description}</p>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-(--color-fg-muted)">
            <span>Version {pack.releases[0].version}</span>
            <span>{originOf(pack)}</span>
            <Button variant="link" size="xs" className="h-auto" trailingIcon={<Icon name="ExternalLink" size="sm" />} onClick={() => void openUrl(pack.source)}>Source</Button>
          </p>
        </div>
      </header>

      <Notices lookup={lookup} gc={gc} contents={contents} isPublic={pack.registry === null} />
      <CityState row={row} city={city} gc={gc} loading={loading} onChange={onChange} />
      {pack.name === 'github' && row.used.length > 0 && canChange(city, gc) && <GitHubSetup />}

      {loading && !lookup && <div role="status" aria-label="Reading what is in the pack" className="space-y-3"><Skeleton className="h-28 w-full" /><Skeleton className="h-28 w-full" /></div>}
      {contents && (
        <div className="grid items-start gap-5 @4xl:grid-cols-[minmax(0,1fr)_22rem]">
          <WhatItAdds contents={contents} />
          <div className="min-w-0 space-y-5">
            <WhatRuns contents={contents} rows={rows} />
            <Needs contents={contents} rows={rows} />
            <Versions releases={pack.releases} />
          </div>
        </div>
      )}
      {!contents && !loading && <Versions releases={pack.releases} />}
      {contents?.readme && (
        <Fold summary="The full description by its makers (README)">
          <div className="px-5 py-4"><MarkdownView source={contents.readme} project={null} /></div>
        </Fold>
      )}
    </article>
  )
}

function Notice({ tone, icon, title, children }: { tone: 'neutral' | 'danger'; icon: 'Info' | 'CircleX'; title: string; children: ReactNode }) {
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cn('flex gap-3 rounded-lg border p-4 text-sm', tone === 'danger' ? 'border-(--color-danger)/40 bg-(--color-danger)/10' : 'border-(--color-border) bg-(--color-surface)')}>
      <Icon name={icon} className={cn('mt-0.5 shrink-0', tone === 'danger' ? 'text-(--color-danger)' : 'text-(--color-fg-subtle)')} />
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        <div className="mt-1 text-(--color-fg-muted)">{children}</div>
      </div>
    </div>
  )
}

/** Reasons not to add it. */
function Notices({ lookup, contents, gc, isPublic }: { lookup: PackLookup | undefined; contents: PackContents | null; gc: GcInstall; isPublic: boolean }) {
  const problem = lookup?.problem
  const words = problem && (isPublic || (problem !== 'gone' && problem !== 'unreadable') ? PROBLEM_TEXT[problem] : PRIVATE_TEXT)
  const newer = needsNewerGc(contents?.requires_gc ?? null, gc.version)
  return (
    <>
      {words && (
        <Notice tone="neutral" icon="Info" title={words.title}>
          {words.text}
          {lookup?.detail && <details className="mt-2 text-xs"><summary className="cursor-pointer">Technical details</summary><p className="mt-1 font-mono [overflow-wrap:anywhere]">{lookup.detail}</p></details>}
        </Notice>
      )}
      {contents?.hash_matches === false && (
        <Notice tone="danger" icon="CircleX" title="The files are not the ones that the registry lists">
          They were changed after this version was published. Gas City refuses such a pack.
        </Notice>
      )}
      {newer && (
        <Notice tone="neutral" icon="Info" title={`This pack needs Gas City ${newer} or newer`}>
          Version {gc.version} is installed. Gas City does not check this itself, so the pack may fail later.
        </Notice>
      )}
    </>
  )
}

/** Whether the city has it, and how to add it. */
function CityState({ row, city, gc, loading, onChange }: { row: PackRow; city: CitySummary | null; gc: GcInstall; loading: boolean; onChange: (request: PackRequest) => void }) {
  const { pack, used, lookup } = row
  const local = city && canChange(city, gc) ? city : null
  if (used.length > 0) {
    return (
      <Panel title="In this city" icon="Building">
        <ul className="divide-y divide-(--color-border)">
          {used.map(entry => {
            const update = updateFor(entry, pack)
            return (
              <li key={`${JSON.stringify(entry.scope)} ${entry.name}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
                <span className="font-medium">{scopeText(entry.scope)}</span>
                <span className="text-(--color-fg-muted)">Version {versionOf(entry, pack) ?? 'not known'}{entry.name !== pack.name && `, called ${entry.name}`}</span>
                <span className="ml-auto">{update ? <Pill tone="info">Version {update} is available</Pill> : versionOf(entry, pack) === pack.releases[0].version && <Pill tone="success">Newest version</Pill>}</span>
                {local && (
                  <span className="flex gap-2">
                    {update && entry.scope.kind !== 'new_rigs' && <Button size="sm" variant="primary" aria-label={`Update ${pack.name}, ${scopeText(entry.scope)}`} onClick={() => onChange({ kind: 'update', row, used: entry })}>Update</Button>}
                    <Button size="sm" aria-label={`Remove ${pack.name}, ${scopeText(entry.scope)}`} onClick={() => onChange({ kind: 'remove', row, used: entry })}>Remove</Button>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
        {local && freeScopes(row, local).length > 0 && !isGone(row) && (
          <div className="border-t border-(--color-border) px-4 py-3"><Button size="sm" leadingIcon={<Icon name="Plus" size="sm" />} onClick={() => onChange({ kind: 'add', row })}>Add somewhere else</Button></div>
        )}
      </Panel>
    )
  }
  if (isGone(row) || lookup?.contents?.hash_matches === false) return null
  if (local) return <Button variant="primary" disabled={loading && !lookup} leadingIcon={<Icon name="Plus" size="sm" />} onClick={() => onChange({ kind: 'add', row })}>Add to {local.name}</Button>
  const args = commandArgs(addChange(pack, { kind: 'city' }, pack.releases[0].version))
  return (
    <CopyCommand
      className="max-w-3xl"
      label={city ? `Add it to ${city.name} in a terminal` : 'Add it to a city in a terminal'}
      command={gcCommand(city?.path ?? '~/my-city', ...args)}
    />
  )
}

// ── What it adds ──────────────────────────────────────────────────────────────

function WhatItAdds({ contents }: { contents: PackContents }) {
  const groups = PARTS.map(part => ({ ...part, items: partsOf(contents, part.kind) })).filter(({ items }) => items.length > 0)
  return (
    <Panel title="What it adds" icon="Plus" tour="pack-adds">
      {groups.length === 0 && <p className="px-4 py-4 text-sm text-(--color-fg-muted)">Only settings and files that other packs and agents use. It has no agents, formulas, orders or commands of its own.</p>}
      <div className="divide-y divide-(--color-border)">
        {groups.map(({ kind, one, several, icon, meaning, items }) => (
          <section key={kind} aria-labelledby={`pack-${kind}`} className="px-4 py-4">
            <h4 id={`pack-${kind}`} className="flex items-center gap-2 text-sm font-semibold"><Icon name={icon} size="sm" className="text-(--color-fg-subtle)" />{items.length} {items.length === 1 ? one : several}</h4>
            <p className="mt-0.5 text-xs text-(--color-fg-muted)">{meaning}</p>
            <PartList items={items} several={several} />
          </section>
        ))}
      </div>
    </Panel>
  )
}

const SHOWN = 6

function PartList({ items, several }: { items: Part[]; several: string }) {
  const [all, setAll] = useState(false)
  // Hiding a single entry behind a button saves nothing.
  const shown = all || items.length <= SHOWN + 1 ? items : items.slice(0, SHOWN)
  return (
    <>
      <ul className="mt-3 space-y-2">
        {shown.map(({ name, description, note }) => (
          <li key={name} className="grid gap-x-4 text-sm @2xl:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
            <span className="[overflow-wrap:anywhere]">{name}{note && <span className="block text-xs text-(--color-fg-muted)">{note}</span>}</span>
            <span className="text-(--color-fg-muted)">{description}</span>
          </li>
        ))}
      </ul>
      {items.length > SHOWN + 1 && (
        <Button variant="link" size="xs" className="mt-3" aria-expanded={all} onClick={() => setAll(value => !value)}>{all ? 'Show fewer' : `Show all ${items.length} ${several}`}</Button>
      )}
    </>
  )
}

// ── What runs ─────────────────────────────────────────────────────────────────

function WhatRuns({ contents, rows }: { contents: PackContents; rows: PackRow[] }) {
  const { packs: broughtIn } = useBroughtIn(contents.imports)
  const groups = runGroups(contents.runs)
  const automatic = groups.filter(isAutomatic)
  const others = groups.filter(group => !isAutomatic(group))
  const more = broughtIn.filter(entry => entry.contents?.runs.some(isAutomatic))
  return (
    <Panel title="What runs on the computer" icon="Play" tour="pack-runs">
      <div className="space-y-4 px-4 py-4 text-sm">
        {automatic.length === 0 && more.length === 0 && (
          <p className="flex gap-2"><Icon name="Check" size="sm" className="mt-0.5 shrink-0 text-(--color-success)" />Nothing of this pack starts automatically.</p>
        )}
        {automatic.map(group => (
          <section key={group.moment} aria-label={group.title}>
            <h4 className="flex items-center gap-2 font-medium"><Icon name={group.icon} size="sm" className="shrink-0 text-(--color-fg-subtle)" />{group.title}</h4>
            <p className="mt-0.5 text-xs text-(--color-fg-muted)">{group.text}</p>
            <RunList group={group} />
          </section>
        ))}
        {more.map(entry => <p key={entry.name} className="text-(--color-fg-muted)">The pack {registryName(rows, entry)}, which comes along, also starts something automatically.</p>)}
        {others.map(group => (
          <details key={group.moment} className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-sm text-(--color-fg-muted) hover:text-(--color-fg)">
              <Icon name="ChevronRight" size="sm" className="shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
              {group.title} ({group.runs.length})
            </summary>
            <p className="mt-1 text-xs text-(--color-fg-muted)">{group.text}</p>
            <RunList group={group} />
          </details>
        ))}
      </div>
    </Panel>
  )
}

function RunList({ group: { runs } }: { group: { runs: PackContents['runs'] } }) {
  return (
    <ul className="mt-2 space-y-1.5">
      {runs.map((run, i) => (
        <li key={i} className="rounded-md bg-(--color-bg) px-2.5 py-1.5">
          <span className="[overflow-wrap:anywhere]">{runName(run)}</span>
          {run.moment !== 'always_on' && <code className="block font-mono text-xs text-(--color-fg-muted) [overflow-wrap:anywhere]">{run.command}</code>}
        </li>
      ))}
    </ul>
  )
}

const registryName = (rows: PackRow[], { source, name }: PackImport) => rows.find(({ pack }) => samePack(pack.source, source))?.pack.name ?? name

// ── What it needs ─────────────────────────────────────────────────────────────

function Needs({ contents, rows }: { contents: PackContents; rows: PackRow[] }) {
  const openPack = useOpenPack()
  const { imports, requires_gc, checks, hash_matches } = contents
  return (
    <Panel title="Good to know" icon="Info">
      <dl className="space-y-3 px-4 py-4 text-sm">
        <Fact title="Brings along">
          {imports.length === 0 ? 'No other packs.' : (
            <ul>
              {imports.map(entry => {
                const known = rows.find(({ pack }) => samePack(pack.source, entry.source))
                return (
                  <li key={entry.name}>
                    {known
                      ? <PlainButton onClick={() => openPack(known.pack.id)} className="rounded-sm text-(--color-accent-text) underline-offset-4 hover:underline">{known.pack.name}</PlainButton>
                      : <span className="[overflow-wrap:anywhere]">{entry.name}, from {entry.source.replace('https://', '')}</span>}
                  </li>
                )
              })}
            </ul>
          )}
        </Fact>
        {requires_gc && <Fact title="Needs Gas City">{requires_gc}</Fact>}
        {checks.length > 0 && (
          <Fact title="Checked by gc doctor">{checks.map(({ name }) => name).join(', ')}</Fact>
        )}
        {hash_matches && <Fact title="Files">They are the ones that the registry lists. This does not say whether they are good or harmless.</Fact>}
      </dl>
    </Panel>
  )
}

function Fact({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-(--color-fg-subtle)">{title}</dt>
      <dd className="mt-0.5 text-(--color-fg-muted)">{children}</dd>
    </div>
  )
}

function Versions({ releases }: { releases: PackRelease[] }) {
  const [all, setAll] = useState(false)
  const shown = all ? releases : releases.slice(0, 3)
  return (
    <Panel title="Versions" icon="History">
      <ol className="divide-y divide-(--color-border) text-sm">
        {shown.map(({ version, description }, i) => (
          <li key={version} className="px-4 py-2.5">
            <p className="font-medium">{version}{i === 0 && <span className="ml-2 text-xs font-normal text-(--color-fg-muted)">Newest</span>}</p>
            {description && <p className="mt-0.5 text-xs text-(--color-fg-muted) [overflow-wrap:anywhere]">{description}</p>}
          </li>
        ))}
      </ol>
      {releases.length > 3 && <Button variant="link" size="xs" className="px-4 pb-3" aria-expanded={all} onClick={() => setAll(value => !value)}>{all ? 'Show fewer' : `Show all ${releases.length} versions`}</Button>}
    </Panel>
  )
}

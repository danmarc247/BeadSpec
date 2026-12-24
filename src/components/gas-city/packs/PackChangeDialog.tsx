import { useId, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CityPack, CitySummary, PackChange, PackPreview, PackRun, PackScope } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { PatchView } from '../../code-changes/PatchView'
import { Button } from '../../ui/Button'
import { Choice } from '../../ui/Choice'
import { Dialog } from '../../ui/Dialog'
import { Icon } from '../../ui/Icon'
import { useToast } from '../../ui/useToast'
import { CopyCommand } from '../shared/CopyCommand'
import { gcCommand } from '../shared/commands'
import { GAS_CITY_KEY } from '../useGasCity'
import { addChange, doneText, fileHunks, freeScopes, losesComments, REFUSALS, removeChange, startsNew, updateChange } from './packChange'
import { MOMENTS, packKey, runName, samePack, scopeText, versionOf, type PackRow } from './packModel'
import { useBroughtIn, useContents, useUndoPackChange } from './usePacks'

export type PackRequest =
  | { kind: 'add'; row: PackRow }
  | { kind: 'update'; row: PackRow; used: CityPack }
  | { kind: 'remove'; row: PackRow | undefined; used: CityPack }
  | { kind: 'repair' }

interface Props {
  request: PackRequest
  city: CitySummary
  rows: PackRow[]
  onClose: () => void
}

/** Asks where a pack goes, shows what a change does, and makes it. */
export function PackChangeDialog({ request, city, rows, onClose }: Props) {
  const [scope, setScope] = useState<PackScope>({ kind: 'city' })
  const [version, setVersion] = useState(request.kind === 'add' ? request.row.pack.releases[0].version : '')
  const [step, setStep] = useState<'choose' | 'review'>(request.kind === 'add' ? 'choose' : 'review')
  const [agreed, setAgreed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const client = useQueryClient()
  const { toast } = useToast()
  const undo = useUndoPackChange(city)
  const title = useRef<HTMLHeadingElement>(null)

  const change = changeOf(request, scope, version)
  const preview = useQuery({
    // Outside the key of Gas City: news from the city must not replace what is being read.
    queryKey: ['pack-preview', city.path, change, attempt],
    queryFn: () => unwrap(commands.previewPackChange(city.path, change)),
    enabled: step === 'review', staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  const starts = useStarts(request, version)
  const apply = useMutation({
    mutationFn: (id: string) => unwrap(commands.applyPackChange(city.path, id)),
    onSettled: () => client.invalidateQueries({ queryKey: [GAS_CITY_KEY] }),
    onSuccess: ({ undone, broken }) => {
      if (undone !== null || broken !== null) return
      onClose()
      toast(doneText(change), change.kind === 'repair' ? undefined : { undoFn: () => undo.mutate(), duration: 10_000 })
    },
  })

  const running = apply.isPending
  const result = apply.data
  const shown = preview.data
  const mustAgree = starts.runs.length > 0 || starts.unknown
  const ready = shown !== undefined && shown.refused === null && !starts.loading && (!mustAgree || agreed)
  const again = () => { apply.reset(); setAgreed(false); setAttempt(count => count + 1) }

  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !running) onClose() }}>
      <Dialog.Content size="wide" data-tour="pack-change" aria-describedby={undefined} onOpenAutoFocus={event => { event.preventDefault(); title.current?.focus() }}>
        <Dialog.Header><span ref={title} tabIndex={-1} className="outline-none">{titleOf(request, city)}</span></Dialog.Header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 text-sm">
          {step === 'choose' && request.kind === 'add'
            ? <Choose row={request.row} city={city} scope={scope} version={version} onScope={setScope} onVersion={setVersion} />
            : result ? <Result city={city} undone={result.undone} broken={result.broken} />
              : apply.isError ? <Problem title="The change was not made" text={errorMessage(apply.error)} />
                : preview.isError ? <Problem title="The change could not be tried" text={errorMessage(preview.error)} />
                  : !shown ? <Trying repair={request.kind === 'repair'} />
                    : (
                      <Review request={request} preview={shown} city={city} rows={rows}>
                        {shown.refused === null && <Starts {...starts} agreed={agreed} onAgree={setAgreed} disabled={running} />}
                      </Review>
                    )}
        </div>
        <Dialog.Footer>
          {step === 'choose' && (
            <>
              <Button onClick={onClose}>Cancel</Button>
              <Button variant="primary" onClick={() => setStep('review')}>Show what changes</Button>
            </>
          )}
          {step === 'review' && (result || shown?.refused
            ? (
              <>
                {request.kind === 'add' && !result && <Button onClick={() => { setStep('choose'); again() }}>Back</Button>}
                <Button variant="primary" onClick={onClose}>Close</Button>
              </>
            )
            : (
              <>
                {request.kind === 'add' && <Button variant="ghost" disabled={running} onClick={() => { setStep('choose'); again() }}>Back</Button>}
                <Button disabled={running} onClick={onClose}>Cancel</Button>
                {apply.isError || preview.isError
                  ? <Button variant="primary" onClick={again}>Try again</Button>
                  : <Button variant={request.kind === 'remove' ? 'danger' : 'primary'} disabled={!ready} loading={running} onClick={() => apply.mutate(shown!.id)}>{verbOf(request, city)}</Button>}
              </>
            ))}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}

function changeOf(request: PackRequest, scope: PackScope, version: string): PackChange {
  switch (request.kind) {
    case 'add': return addChange(request.row.pack, scope, version)
    case 'update': return updateChange(request.used, request.row.pack)
    case 'remove': return removeChange(request.used)
    case 'repair': return { kind: 'repair' }
  }
}

const nameOf = (request: Exclude<PackRequest, { kind: 'repair' }>) => request.row?.pack.name ?? (request.kind === 'remove' ? request.used.name : '')

function titleOf(request: PackRequest, city: CitySummary): string {
  switch (request.kind) {
    case 'add': return `Add ${nameOf(request)} to ${city.name}`
    case 'update': return `Update ${nameOf(request)} in ${city.name}`
    case 'remove': return `Remove ${nameOf(request)} from ${city.name}`
    case 'repair': return `Repair the packs of ${city.name}`
  }
}

function verbOf(request: PackRequest, city: CitySummary): string {
  switch (request.kind) {
    case 'add': return `Add to ${city.name}`
    case 'update': return `Update to ${request.row.pack.releases[0].version}`
    case 'remove': return 'Remove'
    case 'repair': return 'Download again'
  }
}

// ── Where and which version ───────────────────────────────────────────────────

const LABEL = 'mb-2 text-sm font-medium'

function Choose({ row, city, scope, version, onScope, onVersion }: {
  row: PackRow
  city: CitySummary
  scope: PackScope
  version: string
  onScope: (scope: PackScope) => void
  onVersion: (version: string) => void
}) {
  const { pack, lookup } = row
  const field = useId()
  const chosen = scopeText(scope)
  return (
    <>
      <fieldset>
        <legend className={LABEL}>Where should it apply?</legend>
        <div className="space-y-2">
          {freeScopes(row, city).map(option => (
            <Choice key={scopeText(option)} name={field} value={scopeText(option)} checked={chosen === scopeText(option)} onChoose={() => onScope(option)}>
              <Answer title={scopeText(option)} text={option.kind === 'city' ? 'Its agents and formulas are there for all projects.' : 'For this project. Orders run in its folder.'} />
            </Choice>
          ))}
        </div>
        {(lookup?.contents?.services.length ?? 0) > 0 && <p className="mt-2 text-xs text-(--color-fg-muted)">This pack has a background service. Gas City allows those only for the whole city.</p>}
      </fieldset>
      {pack.releases.length > 1 && (
        <div>
          <label htmlFor={`${field}-version`} className={`block ${LABEL}`}>Version</label>
          <select
            id={`${field}-version`} value={version} onChange={event => onVersion(event.target.value)}
            className="h-9 w-full max-w-xs rounded-md border border-(--color-border-control) bg-(--color-surface) px-2.5 text-sm text-(--color-fg)"
          >
            {pack.releases.map((release, i) => <option key={release.version} value={release.version}>{release.version}{i === 0 ? ' (newest)' : ''}</option>)}
          </select>
          {version !== pack.releases[0].version && <p className="mt-2 text-xs text-(--color-fg-muted)">The city stays on this version until you update the pack.</p>}
        </div>
      )}
    </>
  )
}

function Answer({ title, text }: { title: string; text: string }) {
  return <span className="min-w-0 flex-1"><span className="block font-medium">{title}</span><span className="block text-xs text-(--color-fg-muted)">{text}</span></span>
}

// ── What it does ──────────────────────────────────────────────────────────────

function Trying({ repair }: { repair: boolean }) {
  return (
    <div role="status" className="flex items-start gap-3 py-6">
      <Icon name="LoaderCircle" className="mt-0.5 shrink-0 animate-spin text-(--color-fg-subtle) motion-reduce:animate-none" />
      <div>
        <p className="font-medium">{repair ? 'Checking the city' : 'Trying the change in a copy of the settings'}</p>
        {!repair && <p className="mt-1 text-(--color-fg-muted)">The city is not changed yet. Gas City may download the files of the pack for this, which can take a minute the first time.</p>}
      </div>
    </div>
  )
}

function Review({ request, preview, city, rows, children }: { request: PackRequest; preview: PackPreview; city: CitySummary; rows: PackRow[]; children: ReactNode }) {
  const { refused, broken, files, packs, commands: all } = preview
  const command = <Command commands={all} city={city} copy={refused !== null} />
  if (refused) {
    return (
      <>
        <Problem title={REFUSALS[refused.reason].title} text={REFUSALS[refused.reason].text} detail={refused.detail} />
        {command}
      </>
    )
  }
  const own = request.kind === 'repair' ? null : request.kind === 'add' ? request.row.pack.source : request.used.source
  const others = packs.filter(({ source }) => own === null || !samePack(source, own))
  const named = (source: string) => rows.find(({ pack }) => samePack(pack.source, source))
  return (
    <>
      <Summary request={request} city={city} />
      {broken !== null && request.kind !== 'repair' && (
        <Problem title="Something is already wrong with this city" text="Gas City cannot read its settings, also without this change. The change can still be made." detail={broken} />
      )}
      {others.length > 0 && (
        <Part title="Other packs that change with it">
          <ul className="space-y-1 text-(--color-fg-muted)">
            {others.map(({ source, from, to, from_commit, to_commit }) => {
              const pack = named(source)?.pack
              const [old, now] = [versionOf({ version: from, commit: from_commit }, pack), versionOf({ version: to, commit: to_commit }, pack)]
              return <li key={source} className="[overflow-wrap:anywhere]"><span className="text-(--color-fg)">{pack?.name ?? source.replace('https://', '')}</span> {to_commit === null ? 'is no longer used' : from_commit === null ? `comes along, version ${now}` : `changes from ${old} to ${now}`}</li>
            })}
          </ul>
        </Part>
      )}
      {children}
      {command}
      {files.length > 0 && (
        <Part title={files.length === 1 ? 'The file that changes' : `The ${files.length} files that change`}>
          <div className="space-y-2">
            {files.map(file => (
              <details key={file.name} className="group overflow-hidden rounded-md border border-(--color-border) [--gutter:0.75rem]">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 hover:bg-(--color-surface-hi)">
                  <Icon name="ChevronRight" size="sm" className="shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
                  <span className="font-mono text-xs">{file.name}</span>
                  <span className="ml-auto text-xs text-(--color-fg-muted)">{FILE_MEANING[file.name]}</span>
                </summary>
                {losesComments(file) && <p className="border-t border-(--color-border) px-3 py-2 text-xs text-(--color-fg-muted)">Gas City writes this file anew. Your comments in it are lost. Undo brings them back.</p>}
                <PatchView patch={{ hunks: fileHunks(file), shown_lines: 0, total_lines: 0, incomplete: false }} />
              </details>
            ))}
          </div>
        </Part>
      )}
    </>
  )
}

const FILE_MEANING: Record<string, string> = {
  'pack.toml': 'Settings of the city',
  'city.toml': 'Settings of the city and its rigs',
  'packs.lock': 'Exact versions',
}

function Summary({ request, city }: { request: PackRequest; city: CitySummary }) {
  const later = city.state === 'running' ? 'A running city uses the change after some seconds.' : 'The city is not running. It uses the change from its next start.'
  const text = (() => {
    switch (request.kind) {
      case 'add': return `Gas City writes the pack into the settings of the city. ${later} You can undo it afterwards.`
      case 'update': return `${scopeText(request.used.scope)}: from ${versionOf(request.used, request.row.pack) ?? 'an unknown version'} to ${request.row.pack.releases[0].version}. ${later} You can undo it afterwards.`
      case 'remove': return `${scopeText(request.used.scope)}: its agents, formulas, orders and commands are taken out of the city. Work that was done with them stays. ${later} You can undo it afterwards.`
      case 'repair': return 'Gas City downloads missing or changed files of the packs again. Changes that somebody made in the download folder are lost. All cities on this computer use that folder.'
    }
  })()
  const services = request.kind === 'remove' && (request.row?.lookup?.contents?.services.length ?? 0) > 0
  return (
    <div className="space-y-2 text-(--color-fg-muted)">
      <p>{text}</p>
      {services && <p>Data of its background service stays in <code className="font-mono text-xs">.gc/services</code> in the folder of the city, also stored access keys. Delete it there if you no longer need it.</p>}
    </div>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return <section><h3 className={LABEL}>{title}</h3>{children}</section>
}

function Command({ commands: all, city, copy }: { commands: string[][]; city: CitySummary; copy: boolean }) {
  const lines = all.map(args => gcCommand(city.path, ...args))
  return (
    <Part title={copy ? 'The command' : lines.length === 1 ? 'The command that BeadSpec+ runs' : 'The commands that BeadSpec+ runs'}>
      <div className="space-y-2">{lines.map(line => <CopyCommand key={line} command={line} />)}</div>
    </Part>
  )
}

// ── What it starts ────────────────────────────────────────────────────────────

interface StartsInfo { runs: PackRun[]; loading: boolean; unknown: boolean }

/** What runs without being asked for because of the change, also from packs that come along. */
function useStarts(request: PackRequest, version: string): StartsInfo {
  const target = request.kind === 'add' || request.kind === 'update' ? request.row.pack : null
  const release = target && (target.releases.find(entry => entry.version === version) ?? target.releases[0])
  const wanted = target && release ? { source: target.source, commit: release.commit, hash: release.hash } : null
  const old = request.kind === 'update' && request.used.commit && target ? { source: target.source, commit: request.used.commit, hash: null } : null
  const { lookups, loading } = useContents([wanted, old].filter(ref => ref !== null))
  const after = wanted ? lookups.get(packKey(wanted))?.contents ?? null : null
  const { packs, loading: more } = useBroughtIn(after?.imports ?? [])
  return {
    runs: startsNew([after, ...packs.map(({ contents }) => contents)], old ? lookups.get(packKey(old))?.contents : null),
    loading: loading || more,
    unknown: wanted !== null && !loading && !more && (after === null || packs.some(({ contents }) => contents === null)),
  }
}

function Starts({ runs, unknown, agreed, onAgree, disabled }: StartsInfo & { agreed: boolean; onAgree: (agreed: boolean) => void; disabled: boolean }) {
  if (runs.length === 0 && !unknown) return null
  return (
    <Part title="Starts without being asked">
      {runs.length > 0 && (
        <ul className="space-y-1.5">
          {runs.map((run, i) => (
            <li key={i} className="rounded-md bg-(--color-bg) px-3 py-2">
              <span className="flex flex-wrap items-baseline gap-x-3"><span className="font-medium [overflow-wrap:anywhere]">{runName(run)}</span><span className="text-xs text-(--color-fg-muted)">{MOMENTS.find(({ moment }) => moment === run.moment)!.title}</span></span>
              {run.moment === 'always_on' ? <span className="block text-xs text-(--color-fg-muted)">Uses your AI account and can cost money.</span> : <code className="block font-mono text-xs text-(--color-fg-muted) [overflow-wrap:anywhere]">{run.command}</code>}
            </li>
          ))}
        </ul>
      )}
      {unknown && <p className="mt-2 text-(--color-fg-muted)">BeadSpec+ could not read all files, so {runs.length > 0 ? 'there may be more' : 'it is not known what the pack runs'}.</p>}
      <label className="mt-3 flex items-start gap-2.5">
        <input type="checkbox" checked={agreed} disabled={disabled} onChange={event => onAgree(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-(--color-accent)" />
        <span>{runs.length > 0 ? 'These programs may run on this computer with my rights' : 'The programs of this pack may run on this computer with my rights'}</span>
      </label>
    </Part>
  )
}

// ── The end ───────────────────────────────────────────────────────────────────

function Problem({ title, text, detail }: { title: string; text: string; detail?: string }) {
  return (
    <div role="alert" className="flex gap-3 rounded-lg border border-(--color-warning)/40 bg-(--color-warning)/10 p-4">
      <Icon name="TriangleAlert" className="mt-0.5 shrink-0 text-(--color-warning)" />
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        <p className="mt-1 text-(--color-fg-muted) [overflow-wrap:anywhere]">{text}</p>
        {detail && <p className="mt-2 font-mono text-xs text-(--color-fg-muted) [overflow-wrap:anywhere]">{detail}</p>}
      </div>
    </div>
  )
}

function Result({ city, undone, broken }: { city: CitySummary; undone: string | null; broken: string | null }) {
  return undone !== null
    ? <Problem title="The change was taken back" text={`It did not work in ${city.name}. The settings of the city are the same as before.`} detail={undone} />
    : <Problem title="The change was made, but the city still has a problem" text="It was there before. Gas City cannot read the settings of the city yet." detail={broken ?? undefined} />
}

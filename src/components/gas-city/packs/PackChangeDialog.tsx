import { useId, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CityEdit, CityPack, CitySummary, PackChange, PackPreview, PackRun, PackScope } from '../../../bindings'
import { useViewOnlyProps } from '../../../hooks/useProjectPermission'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { PatchView } from '../../code-changes/PatchView'
import { Notice } from '../../openspec/parts'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Icon } from '../../ui/Icon'
import { useToast } from '../../../stores/toasts'
import { CopyCommand } from '../shared/CopyCommand'
import { gcCommand } from '../shared/commands'
import { GAS_CITY_KEY } from '../useGasCity'
import { AddAccess } from './AddAccess'
import { addChange, doneText, fileHunks, freeScopes, losesComments, readBy, REFUSALS, removeChange, startsNew, updateChange } from './packChange'
import { missingIn, NEW_SOURCE, serverOf, sourceChange, withSuggestion, type SourceDraft } from './packSource'
import { ScopeChoice } from './ScopeChoice'
import { SourceForm } from './SourceForm'
import { MOMENTS, runName, samePack, scopeText, versionOf, type PackRow } from './packModel'
import { useContents, useUndoPackChange } from './usePacks'

export type PackRequest =
  | { kind: 'add'; row: PackRow }
  /** A pack that no registry lists. */
  | { kind: 'source' }
  /** Without a row, the pack is not in a registry. */
  | { kind: 'update'; row: PackRow | undefined; used: CityPack }
  | { kind: 'remove'; row: PackRow | undefined; used: CityPack }
  | { kind: 'repair' }
  /** `title` names the settings, such as “Runtime”. `warning` has to be confirmed. */
  | { kind: 'settings'; title: string; edits: CityEdit[]; warning?: string }

interface Props {
  request: PackRequest
  city: CitySummary
  rows: PackRow[]
  onClose: () => void
  /** Back to the form that made the request. */
  onBack?: () => void
}

/** Asks where a pack goes, shows what a change of the packs or settings does, and makes it. */
export function PackChangeDialog({ request, city, rows, onClose, onBack }: Props) {
  const asks = request.kind === 'add' || request.kind === 'source'
  const [scope, setScope] = useState<PackScope>({ kind: 'city' })
  const [source, setSource] = useState(NEW_SOURCE)
  const [problem, setProblem] = useState<string | null>(null)
  const [access, setAccess] = useState<string | null>(null)
  const [version, setVersion] = useState(request.kind === 'add' ? request.row.pack.releases[0].version : '')
  const [step, setStep] = useState<'choose' | 'review'>(asks ? 'choose' : 'review')
  const [agreed, setAgreed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const client = useQueryClient()
  const { toast } = useToast()
  const undo = useUndoPackChange(city)
  const title = useRef<HTMLHeadingElement>(null)

  const change = changeOf(request, scope, version, source)
  const preview = useQuery({
    // Outside the key of Gas City: news from the city must not replace what is being read.
    queryKey: ['pack-preview', city.path, change, attempt],
    queryFn: () => unwrap(commands.previewPackChange(city.path, change)),
    enabled: step === 'review', staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  const starts = useStarts(preview.data)
  const apply = useMutation({
    mutationFn: (id: string) => unwrap(commands.applyPackChange(city.path, id)),
    onSettled: () => client.invalidateQueries({ queryKey: [GAS_CITY_KEY] }),
    onSuccess: ({ undone, broken }) => {
      if (undone !== null || broken !== null) return
      onClose()
      toast(doneText(change), change.kind === 'repair' ? undefined : { undoFn: () => undo.mutate(), duration: 10_000 })
    },
  })

  const viewOnly = useViewOnlyProps(city.path)
  const running = apply.isPending
  const result = apply.data
  const shown = preview.data
  const warning = request.kind === 'settings' ? request.warning : undefined
  const mustAgree = starts.runs.length > 0 || starts.unknown || warning !== undefined
  const isNewest = (request.kind === 'update' || request.kind === 'settings') && shown !== undefined && shown.refused === null && shown.files.length === 0
  const isOther = isOtherPack(request, version, shown)
  const ready = shown !== undefined && shown.refused === null && !starts.loading && !isOther && (!mustAgree || agreed)
  const review = () => {
    const missing = request.kind === 'source' ? missingIn(source) : null
    setProblem(missing)
    if (missing === null) setStep('review')
  }
  const again = () => { apply.reset(); setAgreed(false); setAttempt(count => count + 1) }
  const back = asks ? () => { setStep('choose'); again() } : onBack

  if (access !== null) return <AddAccess city={city} address={access} onClose={() => setAccess(null)} onDone={() => { setAccess(null); again() }} />

  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !running) onClose() }}>
      <Dialog.Content size="wide" data-tour="pack-change" aria-describedby={undefined} onOpenAutoFocus={event => { event.preventDefault(); title.current?.focus() }}>
        <Dialog.Header><span ref={title} tabIndex={-1} className="outline-none">{titleOf(request, city)}</span></Dialog.Header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 text-sm">
          {step === 'choose' && request.kind === 'source' ? (
            <>
              <SourceForm draft={source} city={city} onChange={draft => { setProblem(null); setSource(withSuggestion(draft)) }} />
              {problem && <p role="alert" className="text-(--color-danger-fg)">{problem}</p>}
            </>
          ) : step === 'choose' && request.kind === 'add'
            ? <Choose row={request.row} city={city} scope={scope} version={version} onScope={setScope} onVersion={setVersion} />
            : result ? <Result city={city} undone={result.undone} broken={result.broken} />
              : apply.isError ? <Problem title="The change was not made" text={errorMessage(apply.error)} />
                : preview.isError ? <Problem title="The change could not be tried" text={errorMessage(preview.error)} />
                  : !shown ? <Trying repair={request.kind === 'repair'} />
                    : isNewest ? <p role="status">{request.kind === 'update' ? `${request.used.name} is already at its newest version. Nothing changes.` : 'The files of the city already have these values. Nothing changes.'}</p>
                    : (
                      <Review request={request} preview={shown} city={city} rows={rows}>
                        {isOther && <Problem title="The files are not the ones that the registry lists" text="They were changed after this version was published. The change is not made." />}
                        {shown.refused === null && warning && <Warning text={warning} agreed={agreed} onAgree={setAgreed} disabled={running} />}
                        {shown.refused === null && !isOther && <Starts {...starts} agreed={agreed} onAgree={setAgreed} disabled={running} />}
                      </Review>
                    )}
        </div>
        <Dialog.Footer>
          {step === 'choose' && (
            <>
              <Button onClick={onClose}>Cancel</Button>
              <Button variant="primary" onClick={review}>Show what changes</Button>
            </>
          )}
          {step === 'review' && (result || shown?.refused || isNewest
            ? (
              <>
                {shown?.refused?.reason === 'needs_access' && 'source' in change && <Button onClick={() => setAccess(serverOf(change.source) ?? '')}>Add access…</Button>}
                {back && !result && <Button onClick={back}>Back</Button>}
                <Button variant="primary" onClick={onClose}>Close</Button>
              </>
            )
            : (
              <>
                {back && <Button variant="ghost" disabled={running} onClick={back}>Back</Button>}
                <Button disabled={running} onClick={onClose}>Cancel</Button>
                {apply.isError || preview.isError
                  ? <Button variant="primary" onClick={again}>Try again</Button>
                  : <Button variant={request.kind === 'remove' ? 'danger' : 'primary'} disabled={!ready} loading={running} onClick={() => apply.mutate(shown!.id)} {...viewOnly}>{verbOf(request, city)}</Button>}
              </>
            ))}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}

function changeOf(request: PackRequest, scope: PackScope, version: string, source: SourceDraft): PackChange {
  switch (request.kind) {
    case 'source': return sourceChange(source)
    case 'add': return addChange(request.row.pack, scope, version)
    case 'update': return updateChange(request.used, request.row?.pack)
    case 'remove': return removeChange(request.used)
    case 'repair': return { kind: 'repair' }
    case 'settings': return { kind: 'settings', title: request.title, edits: request.edits }
  }
}

const nameOf = (request: Exclude<PackRequest, { kind: 'repair' | 'source' | 'settings' }>) => request.row?.pack.name ?? (request.kind === 'add' ? '' : request.used.name)

function titleOf(request: PackRequest, city: CitySummary): string {
  switch (request.kind) {
    case 'add': return `Add ${nameOf(request)} to ${city.name}`
    case 'source': return `Add a pack from an address or folder to ${city.name}`
    case 'update': return `Update ${nameOf(request)} in ${city.name}`
    case 'remove': return `Remove ${nameOf(request)} from ${city.name}`
    case 'repair': return `Repair the packs of ${city.name}`
    case 'settings': return `${request.title} of ${city.name}`
  }
}

function verbOf(request: PackRequest, city: CitySummary): string {
  switch (request.kind) {
    case 'add':
    case 'source': return `Add to ${city.name}`
    case 'update': return request.row ? `Update to ${request.row.pack.releases[0].version}` : 'Update'
    case 'remove': return 'Remove'
    case 'repair': return 'Download again'
    case 'settings': return 'Save'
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
  return (
    <>
      <ScopeChoice
        options={freeScopes(row, city)} scope={scope} onScope={onScope}
        note={(lookup?.contents?.services.length ?? 0) > 0 ? 'This pack has a background service. Gas City allows those only for the whole city.' : undefined}
      />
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
  const own = request.kind === 'repair' || request.kind === 'settings' ? null : request.kind === 'add' ? request.row.pack.source : request.kind === 'source' ? preview.contents[0]?.source ?? null : request.used.source
  const move = packs.find(({ source }) => own !== null && samePack(source, own))
  const others = packs.filter(({ source }) => own === null || !samePack(source, own))
  const named = (source: string) => rows.find(({ pack }) => samePack(pack.source, source))
  return (
    <>
      <Summary request={request} city={city} />
      {move?.to_commit && !('row' in request && request.row) && (
        <p>{move.from_commit ? `Changes from ${versionOf({ version: move.from, commit: move.from_commit })} to ` : 'Gas City takes '}{versionOf({ version: move.to, commit: move.to_commit })}.</p>
      )}
      {request.kind === 'source' && !move && packs.every(({ from_commit }) => from_commit !== null) && <p>The files are used from the folder. Changes in it apply to the city without an update.</p>}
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
      case 'add':
      case 'source': return `Gas City writes the pack into the settings of the city. ${later} You can undo it afterwards.`
      case 'update': return request.row
        ? `${scopeText(request.used.scope)}: from ${versionOf(request.used, request.row.pack) ?? 'an unknown version'} to ${request.row.pack.releases[0].version}. ${later} You can undo it afterwards.`
        : `${scopeText(request.used.scope)}: no registry lists this pack, so Gas City looked for something newer in its repository. ${later} You can undo it afterwards.`
      case 'remove': return `${scopeText(request.used.scope)}: its agents, formulas, orders and commands are taken out of the city. Work that was done with them stays. ${later} You can undo it afterwards.`
      case 'repair': return 'Gas City downloads missing or changed files of the packs again. Changes that somebody made in the download folder are lost. All cities on this computer use that folder.'
      case 'settings': return `The change was tried in a copy of the settings. ${later} You can undo it afterwards.`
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
  if (all.length === 0) return null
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
function useStarts(preview: PackPreview | undefined): StartsInfo {
  const unread = preview?.contents.filter(entry => entry.contents === null && entry.commit !== '') ?? []
  const { lookups, loading } = useContents(unread.map(({ source, commit }) => ({ source, commit, hash: null })))
  const { before, after } = preview ? readBy(preview, lookups) : { before: [], after: [] }
  return {
    runs: startsNew(after.map(({ contents }) => contents), before.map(({ contents }) => contents)),
    loading,
    unknown: !loading && after.some(({ contents }) => contents === null),
  }
}

/** Files of a repository that BeadSpec+ could not compare with the registry before Gas City downloaded them. */
function isOtherPack(request: PackRequest, version: string, preview: PackPreview | undefined): boolean {
  if ((request.kind !== 'add' && request.kind !== 'update') || !request.row || request.row.lookup?.contents) return false
  const { releases } = request.row.pack
  const { hash } = releases.find(entry => entry.version === version) ?? releases[0]
  const found = preview?.contents[0]?.contents?.hash
  return hash !== null && found !== undefined && found !== hash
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

function Warning({ text, agreed, onAgree, disabled }: { text: string; agreed: boolean; onAgree: (agreed: boolean) => void; disabled: boolean }) {
  return (
    <Notice tone="warning">
      <p>{text}</p>
      <label className="mt-3 flex items-start gap-2.5">
        <input type="checkbox" checked={agreed} disabled={disabled} onChange={event => onAgree(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-(--color-accent)" />
        <span>I have read this</span>
      </label>
    </Notice>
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

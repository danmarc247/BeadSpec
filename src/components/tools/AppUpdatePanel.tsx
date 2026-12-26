import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { UpdateProblem } from '../../bindings'
import { listRunningWork } from '../../ipc'
import { useRunningCommands } from '../../lib/runningCommands'
import { unsavedTexts, type UnsavedText } from '../../lib/unsavedTexts'
import { cancelDownload, installDownload, useAppUpdate } from '../../stores/appUpdate'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useToastStore } from '../../stores/toasts'

/** How often the lists of open texts and running work are read while the install button is there. */
const LOOK_AGAIN_MS = 1_000

const megabytes = (bytes: number) => (bytes / 1_000_000).toFixed(1)
const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path

function Downloading() {
  const stage = useAppUpdate(state => state.stage)
  const [stopping, setStopping] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  // The button that had the focus is gone.
  useEffect(() => { button.current?.focus() }, [])
  const progress = stage.kind === 'downloading' ? stage.progress : null
  const received = progress?.received ?? 0
  const total = progress?.total ?? null
  const percent = progress && total ? Math.min(100, Math.floor((received / total) * 100)) : null
  const text = !progress ? 'Connecting…'
    : percent === null || total === null ? `${megabytes(received)} MB`
      : percent === 100 ? 'Checking the signature…'
        : `${megabytes(received)} of ${megabytes(total)} MB`
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="mb-1.5 text-xs text-(--color-fg-muted)">{text}</p>
        <div
          role="progressbar" aria-label="Downloading BeadSpec+" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined} aria-valuetext={text}
          className="h-1.5 overflow-hidden rounded-full bg-(--color-surface-active)"
        >
          <div className="h-full bg-(--color-accent)" style={{ width: `${percent ?? 0}%` }} />
        </div>
      </div>
      <Button ref={button} size="sm" aria-disabled={stopping || undefined} onClick={() => { if (!stopping) { setStopping(true); cancelDownload() } }}>
        {stopping ? 'Cancelling…' : 'Cancel'}
      </Button>
    </div>
  )
}

/** What a restart would interrupt or lose. Read again and again, because it changes elsewhere. */
function useOpenWork() {
  const [texts, setTexts] = useState(unsavedTexts)
  useEffect(() => {
    const timer = setInterval(() => setTexts(unsavedTexts()), LOOK_AGAIN_MS)
    return () => clearInterval(timer)
  }, [])
  const inWindow = useRunningCommands(state => state.running)
  const { data: inBackend, isPending, error } = useQuery({
    queryKey: ['running-work'], queryFn: listRunningWork, refetchInterval: LOOK_AGAIN_MS, gcTime: 0, retry: false,
  })
  return {
    texts,
    running: [...new Set([...inWindow, ...inBackend ?? []])],
    isKnown: !isPending && !error,
    lookAgain: () => setTexts(unsavedTexts()),
  }
}

function OpenText({ item, onChange }: { item: UnsavedText; onChange: () => void }) {
  const { place, project, text, discard } = item
  const add = useToastStore(state => state.add)
  return (
    <li className="flex items-center gap-3 px-3 py-1.5">
      <div className="min-w-0 flex-1">
        <p className="text-(--color-fg) [overflow-wrap:anywhere]">{place}{project && <span className="text-(--color-fg-subtle)"> · {folderName(project)}</span>}</p>
        <p className="truncate text-(--color-fg-muted)" title={text}>{text}</p>
      </div>
      {discard
        ? (
          <Button
            variant="ghost" size="xs" aria-label={`Discard: ${place}`}
            onClick={() => {
              const undo = discard()
              onChange()
              add({ message: `Discarded: ${place}`, undoFn: () => { undo(); onChange() } })
            }}
          >
            Discard
          </Button>
        )
        : <span className="shrink-0 text-(--color-fg-subtle)">Save or clear it there</span>}
    </li>
  )
}

function Ready({ version }: { version: string }) {
  const { texts, running, isKnown, lookAgain } = useOpenWork()
  const isInstalling = useAppUpdate(state => state.stage.kind === 'installing')
  const heading = useRef<HTMLParagraphElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const install = () => {
    // The list can be a second old.
    if (unsavedTexts().length > 0) lookAgain()
    else void installDownload()
  }
  const isFree = isKnown && texts.length === 0 && running.length === 0
  return (
    <div className="flex flex-col gap-3 text-xs text-(--color-fg-muted)">
      <p ref={heading} tabIndex={-1} className="outline-none">
        BeadSpec+ {version} is downloaded, and its signature is correct. The installation closes BeadSpec+ and opens the new version.
      </p>
      {running.length > 0 && (
        <div role="status">
          <p className="mb-1 font-medium text-(--color-fg)">Still running</p>
          <ul className="list-disc pl-4">{running.map(work => <li key={work}>{work}</li>)}</ul>
        </div>
      )}
      {texts.length > 0 && (
        <div>
          <p className="mb-1 font-medium text-(--color-fg)">Not saved yet. Save, send or discard these texts first</p>
          <ul aria-label="Unsaved texts" className="max-h-48 divide-y divide-(--color-border) overflow-y-auto rounded-md border border-(--color-border)">
            {texts.map(item => <OpenText key={item.key} item={item} onChange={lookAgain} />)}
          </ul>
        </div>
      )}
      <div>
        <Button variant="primary" size="sm" disabled={!isFree} loading={isInstalling} onClick={install}>
          {isInstalling ? 'Installing…' : 'Install and restart'}
        </Button>
      </div>
    </div>
  )
}

function Problem({ problem }: { problem: UpdateProblem }) {
  return (
    <div role="alert" className="text-xs text-(--color-danger-fg)">
      <p className="flex items-start gap-1.5"><Icon name="TriangleAlert" size="sm" className="mt-px shrink-0" />{problem.message}</p>
      {problem.detail && (
        <details className="mt-1 text-(--color-fg-muted)">
          <summary className="cursor-pointer">Technical details</summary>
          <p className="mt-1 font-mono [overflow-wrap:anywhere]">{problem.detail}</p>
        </details>
      )}
    </div>
  )
}

/** Download, confirmation and problems of the update of BeadSpec+ itself. */
export function AppUpdatePanel({ version }: { version: string }) {
  const { version: mine, stage, problem } = useAppUpdate()
  if (mine !== version || (stage.kind === 'idle' && !problem)) return null
  return (
    <div data-testid="app-update" className="flex flex-col gap-3 border-t border-(--color-border) pt-3">
      {problem && <Problem problem={problem} />}
      {stage.kind === 'downloading' && <Downloading />}
      {(stage.kind === 'ready' || stage.kind === 'installing') && <Ready version={version} />}
    </div>
  )
}

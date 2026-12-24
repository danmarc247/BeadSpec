import { listen } from '@tauri-apps/api/event'
import { create } from 'zustand'
import type { AppUpdateProgress, UpdateProblem } from '../bindings'
import { cancelAppUpdate, downloadAppUpdate, installAppUpdate } from '../ipc'
import { errorMessage } from '../lib/errorMessage'
import { isRecord } from '../lib/isRecord'

/** How far the update of BeadSpec+ is. It goes on when Settings is closed. */
export type AppUpdateStage =
  | { kind: 'idle' }
  | { kind: 'downloading'; progress: AppUpdateProgress | null }
  | { kind: 'ready' }
  | { kind: 'installing' }

interface AppUpdateState {
  version: string | null
  stage: AppUpdateStage
  problem: UpdateProblem | null
}

const START: AppUpdateState = { version: null, stage: { kind: 'idle' }, problem: null }

export const useAppUpdate = create<AppUpdateState>()(() => START)
export const resetAppUpdate = () => useAppUpdate.setState(START)

const isProblem = (error: unknown): error is UpdateProblem => isRecord(error) && typeof error.message === 'string' && typeof error.kind === 'string'
const problemOf = (error: unknown): UpdateProblem => isProblem(error) ? error : { kind: 'other', message: errorMessage(error), detail: null }

/** Downloads a version and checks its signature. Installs nothing. */
export async function startDownload(version: string) {
  const { kind } = useAppUpdate.getState().stage
  if (kind === 'downloading' || kind === 'installing') return
  useAppUpdate.setState({ version, stage: { kind: 'downloading', progress: null }, problem: null })
  const listening = listen<AppUpdateProgress>('app_update_progress', ({ payload }) => {
    if (useAppUpdate.getState().stage.kind === 'downloading') useAppUpdate.setState({ stage: { kind: 'downloading', progress: payload } })
  }).catch(() => () => {})
  try {
    await listening
    const isReady = await downloadAppUpdate(version)
    useAppUpdate.setState({ stage: { kind: isReady ? 'ready' : 'idle' } })
  } catch (error) {
    useAppUpdate.setState({ stage: { kind: 'idle' }, problem: problemOf(error) })
  } finally {
    void listening.then(unlisten => unlisten())
  }
}

export const cancelDownload = () => void cancelAppUpdate().catch(() => {})

/** Installs the downloaded version and restarts. Only for a click of the user. */
export async function installDownload() {
  const { version, stage } = useAppUpdate.getState()
  if (!version || stage.kind !== 'ready') return
  useAppUpdate.setState({ stage: { kind: 'installing' }, problem: null })
  try {
    // The app ends while it waits here.
    await installAppUpdate(version)
  } catch (error) {
    useAppUpdate.setState({ stage: { kind: 'ready' }, problem: problemOf(error) })
  }
}

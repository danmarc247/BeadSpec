import { spawn, spawnSync, type SpawnOptions } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

export type ShutdownSignal = 'SIGINT' | 'SIGTERM' | 'SIGHUP' | 'SIGBREAK'

export interface SignalSource {
  on(event: ShutdownSignal, listener: (signal: ShutdownSignal) => void): unknown
  off(event: ShutdownSignal, listener: (signal: ShutdownSignal) => void): unknown
}

export interface ManagedChildOptions extends SpawnOptions {
  /** Milliseconds to wait after a graceful stop signal before forcing termination. */
  graceMs?: number
  /** Where to listen for shutdown signals. Defaults to `process`. */
  signalSource?: SignalSource
}

function isGroupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0)
    return true
  } catch (error) {
    // EPERM means a process in the group exists even if signalling it is denied; ESRCH means none exist.
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
  }
}

function killWindowsTree(pid: number, force: boolean): boolean {
  const result = spawnSync(
    'taskkill',
    ['/PID', String(pid), '/T', ...(force ? ['/F'] : [])],
    { stdio: 'ignore', windowsHide: true },
  )
  return result.status === 0
}

async function waitForGroupExit(pid: number, deadline: number, shouldForce: () => boolean): Promise<boolean> {
  while (isGroupAlive(pid)) {
    if (shouldForce() || Date.now() >= deadline) return false
    await delay(50)
  }
  return true
}

/**
 * Runs a child command and ensures its entire process tree is stopped cleanly
 * when this process receives SIGINT, SIGTERM, or SIGHUP (and SIGBREAK on Windows),
 * or if any grandchild lingers after the direct child exits.
 */
export async function runManagedChild(
  command: string,
  args: string[],
  options: ManagedChildOptions = {},
): Promise<number> {
  const isWindows = process.platform === 'win32'
  const { graceMs = 5_000, signalSource = process, ...spawnOptions } = options
  const signals: ShutdownSignal[] = isWindows
    ? ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']
    : ['SIGINT', 'SIGTERM', 'SIGHUP']

  const child = spawn(command, args, {
    ...spawnOptions,
    detached: !isWindows,
  })
  const pid = child.pid

  let stoppedBySignal = false
  let forceRequested = false
  let stopDeadline: number | null = null
  let escalateTimer: ReturnType<typeof setTimeout> | null = null

  const sendStop = (force: boolean) => {
    if (pid === undefined) return
    if (isWindows) {
      if (force || !killWindowsTree(pid, false)) killWindowsTree(pid, true)
    } else {
      signalGroup(pid, force ? 'SIGKILL' : 'SIGTERM')
    }
  }

  const onSignal = () => {
    if (stoppedBySignal) {
      forceRequested = true
      if (escalateTimer) clearTimeout(escalateTimer)
      sendStop(true)
      return
    }
    stoppedBySignal = true
    stopDeadline = Date.now() + graceMs
    sendStop(false)
    escalateTimer = setTimeout(() => {
      forceRequested = true
      sendStop(true)
    }, graceMs)
    escalateTimer.unref()
  }

  for (const signal of signals) signalSource.on(signal, onSignal)

  try {
    const exit = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
      child.once('error', reject)
      child.once('exit', (code, signal) => resolve({ code, signal }))
    })

    if (!isWindows && pid !== undefined && isGroupAlive(pid)) {
      if (!stoppedBySignal) signalGroup(pid, 'SIGTERM')
      const deadline = stopDeadline ?? Date.now() + graceMs
      const drained = await waitForGroupExit(pid, deadline, () => forceRequested)
      if (!drained && isGroupAlive(pid)) {
        signalGroup(pid, 'SIGKILL')
        await waitForGroupExit(pid, Date.now() + 2_000, () => false)
      }
    }

    if (stoppedBySignal) return 0
    return exit.code ?? 1
  } finally {
    if (escalateTimer) clearTimeout(escalateTimer)
    for (const signal of signals) signalSource.off(signal, onSignal)
  }
}

import { useCallback, useRef, useState } from 'react'
import type { EnvironmentLook, LocationProblem, ProjectLocation } from '../../bindings'
import { commands, unwrap } from '../../ipc'
import { toProblem } from './problems'
import { expandHome } from './address'

export interface LocationState {
  busy: 'look' | 'check' | null
  /** The answer of the last look at another computer. */
  look: EnvironmentLook | null
  found: ProjectLocation | null
  problem: LocationProblem | null
  /** What to do again after a problem. */
  failed: 'look' | 'check' | null
}

const NOTHING: LocationState = { busy: null, look: null, found: null, problem: null, failed: null }

/** Asks the backend about a folder. An answer for something that was changed since is thrown away. */
export function useLocation() {
  const [state, setState] = useState(NOTHING)
  const latest = useRef(0)

  const run = useCallback(async (busy: 'look' | 'check', ask: () => Promise<Partial<LocationState>>, keep: Partial<LocationState> = {}) => {
    const turn = ++latest.current
    setState({ ...NOTHING, ...keep, busy })
    let answer: Partial<LocationState>
    try {
      answer = await ask()
    } catch (error) {
      answer = { problem: toProblem(error), failed: busy }
    }
    if (turn === latest.current) setState({ ...NOTHING, ...keep, ...answer })
  }, [])

  /** Forget the answer about the folder, and with `all` also what is known about the computer. */
  const reset = useCallback((all = false) => {
    latest.current++
    setState(before => ({ ...NOTHING, look: all ? null : before.look }))
  }, [])

  const lookAt = useCallback((computer: string) =>
    run('look', async () => ({ look: await unwrap(commands.lookAtEnvironment(`${computer}/`)) })), [run])

  const check = useCallback((address: string, look: EnvironmentLook | null = null) =>
    run('check', async () => ({ found: await unwrap(commands.checkProjectLocation(address)) }), { look }), [run])

  /** Check a folder on another computer. Only that computer knows what `~` means. */
  const checkOn = useCallback((computer: string, folder: string, known: EnvironmentLook | null) =>
    run('check', async () => {
      let look = known
      let path = expandHome(folder, look?.home ?? null)
      if (path === null) {
        look = await unwrap(commands.lookAtEnvironment(`${computer}/`))
        path = expandHome(folder, look.home ?? '')
      }
      return { look, found: await unwrap(commands.checkProjectLocation(`${computer}${path}`)) }
    }, { look: known }), [run])

  const choose = useCallback((found: ProjectLocation) => {
    latest.current++
    setState(before => ({ ...NOTHING, look: before.look, found }))
  }, [])

  return { ...state, reset, lookAt, check, checkOn, choose }
}

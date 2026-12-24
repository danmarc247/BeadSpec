import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { connectProjectWithContext, useProjectStore } from '../../hooks/useProject'
import { toolsQueryKey } from '../../hooks/useTools'
import { commands, unwrap } from '../../ipc'

/** What the open project has now. A work list that is new has to be opened as well. */
async function readProjectAgain(project: string) {
  const found = await unwrap(commands.detectProjectCapabilities(project))
  const store = useProjectStore.getState()
  if (store.activeProject !== project) return
  if (found.has_beads && store.capabilities?.has_beads === false) await connectProjectWithContext(project)
  else store.setCapabilities(found)
}

/** For a tool that was installed or set up outside BeadSpec. It contacts no other computer than the project's. */
export function useLookAgain(project: string | null) {
  const client = useQueryClient()
  const [state, setState] = useState<'idle' | 'looking' | 'done' | 'failed'>('idle')

  const look = async () => {
    setState('looking')
    const [read] = await Promise.allSettled([
      project ? readProjectAgain(project) : Promise.resolve(),
      ...[toolsQueryKey(project), ['gitnexus-status'], ['gas-city'], ['ruflo-available'], ['ruflo-sessions']].map(queryKey => client.invalidateQueries({ queryKey })),
    ])
    setState(read.status === 'rejected' ? 'failed' : 'done')
  }
  return { state, look }
}

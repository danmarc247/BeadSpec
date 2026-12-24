import { create } from 'zustand'

/** The project the import of a code scan is open for. Fixed when it opens. */
export const useCodeScan = create<{ openFor: string | null }>(() => ({ openFor: null }))

export function openCodeScan(project: string | null) {
  if (project) useCodeScan.setState({ openFor: project })
}

export const closeCodeScan = () => useCodeScan.setState({ openFor: null })

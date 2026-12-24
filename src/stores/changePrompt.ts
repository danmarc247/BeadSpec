import { create } from 'zustand'

/** The change whose prompt is on screen, with the project it was opened in. */
export const useChangePrompt = create<{ about: { project: string; change: string } | null }>(() => ({ about: null }))

export const openChangePrompt = (project: string, change: string) => useChangePrompt.setState({ about: { project, change } })
export const closeChangePrompt = () => useChangePrompt.setState({ about: null })

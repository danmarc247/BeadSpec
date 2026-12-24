import { create } from 'zustand'

/** Whether the sample project covers the window. Not saved: BeadSpec+ always starts with the own project. */
export const useSampleProject = create<{ open: boolean }>(() => ({ open: false }))

export const openSampleProject = () => useSampleProject.setState({ open: true })
export const closeSampleProject = () => useSampleProject.setState({ open: false })

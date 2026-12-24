import { create } from 'zustand'
import type { SampleProjectId } from '../lib/learn/sample'

/** Whether the sample project covers the window. Not saved: BeadSpec+ always starts with the own project. */
export const useSampleProject = create<{ open: boolean; sample: SampleProjectId }>(() => ({ open: false, sample: 'harbor' }))

export const openSampleProject = (sample?: SampleProjectId | unknown) =>
  useSampleProject.setState(state => ({
    open: true,
    sample: sample === 'harbor' || sample === 'zipbox' ? sample : state.sample,
  }))
export const setSampleProject = (sample: SampleProjectId) =>
  useSampleProject.setState({ sample })
export const closeSampleProject = () => useSampleProject.setState({ open: false })

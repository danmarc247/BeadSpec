import { create } from 'zustand'
import type { ProjectPromptKind, PromptKind } from '../lib/openspec/prompt'

export type PromptSubjectOnScreen =
  /** `refusal` is what OpenSpec said when it refused to archive the change. */
  | { project: string; change: string; kind?: PromptKind; refusal?: string }
  | { project: string; change: null; kind: ProjectPromptKind; changes: readonly string[] }

/** What the prompt on screen is about, with the project it was opened in. */
export const useChangePrompt = create<{ about: PromptSubjectOnScreen | null }>(() => ({ about: null }))

export const openChangePrompt = (project: string, change: string, about: { kind?: PromptKind; refusal?: string } = {}) =>
  useChangePrompt.setState({ about: { project, change, ...about } })
/** A prompt about the project: a new idea, a question, or several changes to archive. */
export const openProjectPrompt = (project: string, kind: ProjectPromptKind = 'propose', changes: readonly string[] = []) =>
  useChangePrompt.setState({ about: { project, change: null, kind, changes } })
export const closeChangePrompt = () => useChangePrompt.setState({ about: null })

export type TopLevelView = 'all' | 'focus' | 'ready' | 'progress' | 'health' | 'changes' | 'activity' | 'processes' | 'memory' | 'gascity'

export function viewSelectionState(view: TopLevelView): { view: TopLevelView; memoryNamespace?: string } {
  if (view === 'memory') {
    return { view, memoryNamespace: undefined }
  }
  return { view }
}

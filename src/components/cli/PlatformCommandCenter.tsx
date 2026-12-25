import { useState } from 'react'
import type { CliProgram } from '../../bindings'
import { useActiveProject } from '../../hooks/useProject'
import { Button } from '../ui/Button'
import { CommandCatalogue } from './CommandCatalogue'

const PLATFORMS: ReadonlyArray<{ id: CliProgram; label: string; summary: string }> = [
  { id: 'bd', label: 'Beads (bd)', summary: 'Issues, dependencies, Dolt sync, trackers (Linear, Jira, GitHub, GitLab), formulas, worktrees' },
  { id: 'openspec', label: 'OpenSpec', summary: 'Specs, change proposals, validation, schemas, workflows, presets' },
  { id: 'gc', label: 'Gas City (gc)', summary: 'Rigs, sessions, convoys, orders, packs, remote cities, formulas' },
  { id: 'gitnexus', label: 'GitNexus', summary: 'Code graph indexing, execution flows, impact analysis, Cypher queries' },
  { id: 'ruflo', label: 'Ruflo', summary: 'Shared AgentDB memory, swarms, workflows, hooks, diagnostics' },
  { id: 'cass', label: 'CASS (opt-in)', summary: 'Local past coding-agent session search and indexing' },
]

/** Unified browser for every command and option of every supported external platform. */
export function PlatformCommandCenter() {
  const projectPath = useActiveProject()
  const [program, setProgram] = useState<CliProgram>('bd')
  const current = PLATFORMS.find(p => p.id === program) ?? PLATFORMS[0]

  return (
    <div className="flex flex-col gap-4 py-3">
      <div role="tablist" aria-label="Supported platforms" className="flex flex-wrap gap-2">
        {PLATFORMS.map(item => {
          const active = item.id === program
          return (
            <Button
              key={item.id}
              role="tab"
              size="sm"
              variant={active ? 'primary' : 'secondary'}
              aria-selected={active}
              onClick={() => setProgram(item.id)}
            >
              {item.label}
            </Button>
          )
        })}
      </div>
      <p className="text-xs text-(--color-fg-subtle)">{current.summary}</p>
      <CommandCatalogue
        key={program}
        program={program}
        place={{ projectPath }}
      />
    </div>
  )
}

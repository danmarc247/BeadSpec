import { useQuery } from '@tanstack/react-query'
import { useSettings } from '../../../contexts/SettingsContext'
import { useDebounced } from '../../../hooks/useIssueSearch'
import { commands } from '../../../ipc'
import { useGitViews } from '../../../stores/moduleSettings'
import type { BinaryPaths } from '../../../stores/settingsStore'
import { TextInput } from '../../ui/Field'
import { SettingRow, SettingsGroup } from '../parts'
import { DiagnosticsSection } from './DiagnosticsSection'

const PROGRAMS: ReadonlyArray<{ id: keyof BinaryPaths; text: string }> = [
  { id: 'bd', text: 'Beads, which stores the issues' },
  { id: 'openspec', text: 'OpenSpec, which keeps the plans' },
  { id: 'ruflo', text: 'Ruflo (ruvnet/ruflo), claude-flow, or any compatible memory CLI/adapter script' },
  { id: 'gitnexus', text: 'GitNexus, which maps the code' },
]

/** What is wrong with a path, a moment after typing stops. Null while that is unknown. */
function usePathProblem(tool: keyof BinaryPaths, path: string): string | null {
  const settled = useDebounced(path, 400)
  const { data } = useQuery({
    queryKey: ['program-path', tool, settled],
    queryFn: async () => {
      const result = await commands.validateBinaryPath(tool, settled)
      return result.status === 'error' ? result.error : null
    },
    enabled: settled === path && path.trim() !== '',
    // A program can be installed or removed at any time.
    staleTime: 0,
    gcTime: 0,
  })
  return settled === path ? data ?? null : null
}

export function PathRow({ id, text }: { id: keyof BinaryPaths; text: string }) {
  const { settings: { binaryPaths }, updateSettings } = useSettings()
  const path = binaryPaths[id]
  const problem = usePathProblem(id, path)
  const field = `settings-path-${id}`
  return (
    <div>
      <SettingRow label={id} htmlFor={field} description={text}>
        <TextInput
          id={field}
          value={path}
          onChange={event => updateSettings({ binaryPaths: { ...binaryPaths, [id]: event.target.value } })}
          placeholder="Found automatically"
          spellCheck={false}
          invalid={problem !== null}
          aria-describedby={problem ? `${field}-error` : undefined}
          className="font-mono @compact:w-72 @compact:shrink-0"
        />
      </SettingRow>
      {problem && <p id={`${field}-error`} role="alert" className="pb-3 text-xs text-(--color-danger-fg)">{problem}</p>}
    </div>
  )
}

export function BinaryPathsPage() {
  const gitViews = useGitViews()
  return (
    <>
      <SettingsGroup>
        {PROGRAMS.filter(({ id }) => gitViews || id !== 'gitnexus').map(program => <PathRow key={program.id} {...program} />)}
      </SettingsGroup>
      <DiagnosticsSection />
    </>
  )
}

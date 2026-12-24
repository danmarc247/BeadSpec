import { useQuery } from '@tanstack/react-query'
import type { PresetLink } from '../../bindings'
import { commands, unwrap } from '../../ipc'
import { usePlanningFolder } from '../../hooks/usePlanningHome'
import { errorMessage } from '../../lib/errorMessage'
import { isSshProject, isWslProject } from '../../lib/projectPath'
import { CommandAction } from '../cli/CommandAction'
import { Button } from '../ui/Button'
import { Skeleton } from '../ui/Skeleton'
import { Chip, Notice } from './parts'

export const useLinkedPresets = (project: string) => useQuery({
  queryKey: ['openspec-presets', project], queryFn: () => unwrap(commands.listPresets(project)), retry: false,
})

/** The presets that the project links, with the ways to add, update and extract them. */
export function Presets({ project }: { project: string }) {
  const { data, error, refetch } = useLinkedPresets(project)
  const action = { program: 'openspec', place: { projectPath: usePlanningFolder(project) } } as const
  // The dialog for folders shows those of this computer.
  const isHere = !isSshProject(project) && !isWslProject(project)
  const repositories = data?.links.filter(link => link.commit !== null) ?? []
  return (
    <div className="space-y-4">
      <p>A preset is a collection of settings that several projects share: a workflow, context, rules and lifecycle actions. The project links it and keeps its own settings.</p>
      {error ? (
        <Notice tone="danger" role="alert" action={<Button size="xs" onClick={() => void refetch()}>Try again</Button>}>{errorMessage(error)}</Notice>
      ) : !data ? <Skeleton className="h-16 w-full" /> : (
        <>
          {data.problem && (
            <Notice tone="danger" role="alert">
              <p className="font-medium">OpenSpec cannot use the linked presets.</p>
              <p className="mt-1 whitespace-pre-wrap">{[data.problem.message, data.problem.fix].filter(Boolean).join('\n')}</p>
            </Notice>
          )}
          {data.links.length === 0 ? <p className="text-(--color-fg)">This project links no presets.</p> : (
            <ul aria-label="Linked presets" className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">
              {data.links.map((link, at) => (
                <li key={`${link.source} ${link.commit}`} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-2">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="flex flex-wrap items-center gap-2 font-medium text-(--color-fg)">
                      {link.presets.join(', ')}{at === 0 && <Chip tone="info">{link.presets.length > 1 ? `New changes use ${link.presets[0]}` : 'Used by new changes'}</Chip>}
                    </p>
                    <p className="text-xs [overflow-wrap:anywhere]">{whereFrom(link)}</p>
                  </div>
                  {link.commit !== null && (
                    <CommandAction
                      {...action} size="xs" command="preset update" preset={{ args: { repo: link.source }, flags: {} }}
                      intro={<UpdateNote />}
                    >
                      Update…
                    </CommandAction>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <CommandAction
              {...action} variant="primary" command="preset add" fields={['preset', 'repo-or-path']} folders={isHere ? ['repo-or-path'] : []}
              intro={(
                <div className="space-y-2">
                  <p>Enter the names of the presets, one per line, and the Git repository or folder they are in. HTTPS and SSH addresses work, for example git@host:team/presets.git. A relative folder starts at the project.</p>
                  <p>Link only presets that you trust. They change the instructions of your agents and can bring actions that an agent runs without asking.</p>
                </div>
              )}
            >
              Link presets…
            </CommandAction>
            {repositories.length > 1 && <CommandAction {...action} command="preset update" intro={<UpdateNote />}>Update all…</CommandAction>}
            <CommandAction
              {...action} variant="ghost" command="preset extract" fields={['preset', 'path']} folders={isHere ? ['path'] : []}
              intro={<p>Moves the settings and the default workflow of this project into a new preset, and links it. Enter a name and a folder for presets, for example ./openspec-presets. Commit your work first.</p>}
            >
              Make a preset from this project…
            </CommandAction>
          </div>
        </>
      )}
    </div>
  )
}

const whereFrom = ({ source, commit }: PresetLink) =>
  commit === null ? `Folder ${source}. Changes in the folder apply at once.` : `${source} at commit ${commit.slice(0, 10)}`

const UpdateNote = () => (
  <p>OpenSpec downloads the latest commit and links it. Look at the changes before an agent works with them, because they can contain new instructions and actions.</p>
)

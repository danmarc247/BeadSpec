import type { ProjectCapabilities } from '../../bindings'
import { projectOriginTag } from '../../lib/projectPath'
import { useGitViews } from '../../stores/moduleSettings'
import { Choice } from '../ui/Choice'
import { Icon } from '../ui/Icon'

/** What a folder has, in the order it is useful. Git is only named to people who see code. */
function partsOf(has: ProjectCapabilities, git: boolean): string[] {
  return [has.has_beads && 'Beads', has.has_openspec && 'OpenSpec', has.has_gas_city && 'Gas City', git && has.has_git && 'Git']
    .filter(part => part !== false)
}

export function Parts({ capabilities }: { capabilities: ProjectCapabilities }) {
  const parts = partsOf(capabilities, useGitViews())
  return (
    <ul aria-label="Found there" className="flex flex-wrap gap-1.5">
      {parts.map(part => (
        <li key={part} className="flex items-center gap-1 rounded-sm bg-(--color-success-subtle) px-1.5 py-0.5 text-xs text-(--color-success-fg)">
          <Icon name="Check" size="sm" />{part}
        </li>
      ))}
    </ul>
  )
}

export interface ProjectChoice {
  address: string
  name: string
  /** Said next to the name, such as "Open now". */
  note?: string
}

interface Props {
  label: string
  name: string
  projects: readonly ProjectChoice[]
  chosen: string | null
  onChoose: (address: string) => void
}

export function ProjectChoices({ label, name, projects, chosen, onChoose }: Props) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-1.5">
      {projects.map(project => (
        <Choice key={project.address} name={name} value={project.address} checked={project.address === chosen} onChoose={onChoose}>
          <Icon name="Folder" className="shrink-0 text-(--color-fg-subtle)" />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="truncate font-medium">{project.name}</span>
              <span className="shrink-0 text-xs text-(--color-fg-subtle)">
                {[projectOriginTag(project.address), project.note].filter(Boolean).join(' · ')}
              </span>
            </span>
            <span className="block truncate text-xs text-(--color-fg-subtle)" title={project.address}>{project.address}</span>
          </span>
        </Choice>
      ))}
    </div>
  )
}

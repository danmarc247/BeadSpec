import { join } from '@tauri-apps/api/path'
import { revealItemInDir } from '@tauri-apps/plugin-opener'
import { useActiveProject } from '../../hooks/useProject'
import { OpenInEditor } from '../editor/OpenInEditor'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { useToast } from '../../stores/toasts'

const BUTTON_CLASS = 'inline-flex h-7 w-7 items-center justify-center rounded-md text-(--color-fg-subtle) hover:bg-(--color-surface-hi) hover:text-(--color-fg)'

/** "src/a.rs:12", or just the file when the line is unknown. */
export function sourceLocation(file: string, line: number | null): string {
  return line ? `${file}:${line}` : file
}

/** Actions for a source file. `root` is the repository `file` is relative to. */
export function PathActions({ root, file, line }: { root: string; file: string; line: number | null }) {
  const { toast } = useToast()
  const project = useActiveProject()
  const location = sourceLocation(file, line)

  async function copy() {
    try {
      await navigator.clipboard.writeText(location)
      toast(`Copied ${location}`)
    } catch {
      toast('Could not copy the path')
    }
  }

  async function reveal() {
    try {
      await revealItemInDir(await join(root, file))
    } catch {
      toast(`Could not find ${file}. It may have moved since the last index.`)
    }
  }

  return (
    <div className="flex shrink-0 items-center">
      {project && <OpenInEditor project={project} root="repository" path={file} line={line} className={BUTTON_CLASS} />}
      <IconButton label={`Copy path of ${location}`} onClick={copy} className={BUTTON_CLASS}>
        <Icon name="Copy" size="sm" />
      </IconButton>
      <IconButton label={`Show ${file} in its folder`} onClick={reveal} className={BUTTON_CLASS}>
        <Icon name="FolderOpen" size="sm" />
      </IconButton>
    </div>
  )
}

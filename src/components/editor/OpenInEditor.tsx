import { useState } from 'react'
import type { EditorFile } from '../../bindings'
import { visibleText } from '../../lib/visibleText'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { useOpenInEditor } from './useOpenInEditor'

interface OpenInEditorProps {
  project: string
  /** The folder that `path` starts from. */
  root: EditorFile['root']
  path: string
  /** From 1. */
  line?: number | null
  /** Show the text next to the icon. */
  labelled?: boolean
  className?: string
}

export function OpenInEditor({ project, root, path, line = null, labelled = false, className }: OpenInEditorProps) {
  const open = useOpenInEditor()
  const [isOpening, setOpening] = useState(false)
  const start = async () => {
    // A file on another computer is looked up there first.
    if (isOpening) return
    setOpening(true)
    await open({ project_path: project, root, path, line })
    setOpening(false)
  }
  const label = `Open ${visibleText(path)} in editor`
  return labelled ? (
    <Button variant="ghost" size="xs" aria-busy={isOpening} className={className} leadingIcon={<Icon name="SquarePen" size="sm" />} onClick={() => void start()}>
      Open in editor
    </Button>
  ) : (
    <IconButton size="sm" label={label} aria-busy={isOpening} className={className} onClick={() => void start()}>
      <Icon name="SquarePen" size="sm" />
    </IconButton>
  )
}

import { useActiveProject } from '../../hooks/useProject'
import { MarkdownView } from '../markdown/MarkdownView'

export function ReviewMarkdownViewer({ body }: { body: string }) {
  const project = useActiveProject()
  return (
    <div className="max-h-96 overflow-auto border-t border-(--color-border) p-3">
      <MarkdownView source={body} project={project} />
    </div>
  )
}

import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useOpenIn } from './useEnvironments'

/** All the text that leaves BeadSpec, before it does. */
export function PromptPreview({ prompt, repository }: { prompt: string; repository: string | null }) {
  const { copy } = useOpenIn()
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-(--color-fg-subtle)">Prompt</span>
        <Button size="sm" variant="ghost" leadingIcon={<Icon name="Copy" size="sm" />} onClick={() => void copy(prompt, 'prompt')}>
          Copy prompt
        </Button>
      </div>
      <p data-testid="prompt-preview" className="max-h-40 overflow-y-auto rounded-md bg-(--color-surface-hi) px-2.5 py-2 text-xs break-words whitespace-pre-wrap text-(--color-fg)">
        {prompt}
      </p>
      {repository && <p className="text-xs text-(--color-fg-subtle)">T3 Code also gets the name of the repository: {repository}</p>}
    </div>
  )
}

import { useRef } from 'react'
import { closeLearn, openLearn, readLearnAs, useLearnStore, type LearnPage } from '../../stores/learn'
import type { HelpAudience } from '../../lib/help'
import { isSample } from '../../lib/learn/sample'
import { useHelpAudience } from '../help/useHelp'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Tabs } from '../ui/Tabs'
import { ToolsPage } from './ToolsPage'

const READERS: { audience: HelpAudience; label: string }[] = [
  { audience: 'manager', label: 'Project manager' },
  { audience: 'developer', label: 'Developer' },
]

const PAGES: { kind: LearnPage['kind']; label: string }[] = [
  { kind: 'tools', label: 'What each tool does' },
]

/** The Learn page. It lies over the app, so that the reader comes back to where they were. */
export function LearnDialog() {
  const open = useLearnStore(state => state.open)
  if (isSample()) return null
  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) closeLearn() }}>
      {open && <LearnContent />}
    </Dialog.Root>
  )
}

function LearnContent() {
  const page = useLearnStore(state => state.page)
  const role = useHelpAudience()
  const audience = useLearnStore(state => state.audience) ?? role
  const content = useRef<HTMLDivElement>(null)

  return (
    <Dialog.Content
      ref={content}
      tabIndex={-1}
      aria-describedby={undefined}
      data-tour="learn"
      className="h-[calc(100dvh-2rem)] max-h-none max-w-7xl outline-none"
      onOpenAutoFocus={event => { event.preventDefault(); content.current?.focus() }}
    >
      <Tabs.Root value={page.kind} onValueChange={kind => openLearn({ kind } as LearnPage)} className="@container flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-(--color-border) px-5 pt-3">
          <Dialog.Header className="border-0 p-0 pb-3">Learn</Dialog.Header>
          <Tabs.List aria-label="Learn" className="order-last w-full border-0 @regular:order-none @regular:w-auto @regular:self-end">
            {PAGES.map(({ kind, label }) => <Tabs.Trigger key={kind} value={kind}>{label}</Tabs.Trigger>)}
          </Tabs.List>
          <div className="ml-auto flex items-center gap-1 pb-3">
            <div role="group" aria-label="Wording for" className="flex gap-1">
              {READERS.map(reader => (
                <Button key={reader.audience} size="sm" variant="ghost" aria-pressed={audience === reader.audience} onClick={() => readLearnAs(reader.audience)}>
                  {reader.label}
                </Button>
              ))}
            </div>
            <Dialog.Close asChild>
              <IconButton size="sm" label="Close"><Icon name="X" /></IconButton>
            </Dialog.Close>
          </div>
        </div>
        <Tabs.Content value="tools" className="min-h-0 flex-1 overflow-y-auto"><ToolsPage audience={audience} /></Tabs.Content>
      </Tabs.Root>
    </Dialog.Content>
  )
}

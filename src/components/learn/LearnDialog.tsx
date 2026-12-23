import { useRef } from 'react'
import { closeLearn, openLearn, readLearnAs, useLearnStore, type LearnPage } from '../../stores/learn'
import type { HelpAudience } from '../../lib/help'
import { introductionsFor } from '../../lib/learn'
import { isSample } from '../../lib/learn/sample'
import { cn } from '../../lib/cn'
import { useHelpAudience } from '../help/useHelp'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Tabs } from '../ui/Tabs'
import { IntroductionPlayer } from './IntroductionPlayer'
import { IntroductionsPage } from './IntroductionsPage'
import { ToolsPage } from './ToolsPage'

const READERS: { audience: HelpAudience; label: string }[] = [
  { audience: 'manager', label: 'Project manager' },
  { audience: 'developer', label: 'Developer' },
]

const PAGES: { kind: LearnPage['kind']; label: string }[] = [
  { kind: 'tools', label: 'What each tool does' },
  { kind: 'introductions', label: 'Introductions' },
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
  // A manager may have been sent here by a developer's link, or changed the wording on the way.
  const chosen = page.kind === 'introductions' ? introductionsFor(audience).find(intro => intro.id === page.id) : undefined
  const content = useRef<HTMLDivElement>(null)

  return (
    <Dialog.Content
      ref={content}
      tabIndex={-1}
      aria-describedby={undefined}
      data-tour="learn"
      className={cn('h-[calc(100dvh-2rem)] max-h-none outline-none', chosen ? 'max-w-none' : 'max-w-7xl')}
      onOpenAutoFocus={event => { event.preventDefault(); content.current?.focus() }}
    >
      <Tabs.Root value={page.kind} onValueChange={kind => openLearn({ kind } as LearnPage)} className="@container flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-1 border-b border-(--color-border) px-5 pt-2">
          <Dialog.Header className="border-0 p-0 pb-2">Learn</Dialog.Header>
          <Tabs.List aria-label="Learn" className="order-last w-full border-0 @regular:order-none @regular:w-auto @regular:self-end">
            {PAGES.map(({ kind, label }) => <Tabs.Trigger key={kind} value={kind}>{label}</Tabs.Trigger>)}
          </Tabs.List>
          <div className="ml-auto flex items-center gap-1 pb-2">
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
        <Tabs.Content value="introductions" className={cn('min-h-0 flex-1', chosen ? 'flex flex-col data-[state=inactive]:hidden' : 'overflow-y-auto')}>
          {chosen ? <IntroductionPlayer key={chosen.id} id={chosen.id} audience={audience} /> : <IntroductionsPage audience={audience} />}
        </Tabs.Content>
      </Tabs.Root>
    </Dialog.Content>
  )
}

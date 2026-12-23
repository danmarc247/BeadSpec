import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { TrackerKind } from '../../bindings'
import { cn } from '../../lib/cn'
import {
  COMPARED, completePlace, COPY_INTRO, COPY_VARIABLES, copyTokenText, enterToken, GUIDE_CHECKED, GUIDES, guideVariant, NETWORK, SYSTEMS, TEST_STEPS, TOKEN_KEPT, tokenPage,
  type GuidePlace, type GuideVariant, type SystemId, type TrackerGuide as Guide,
} from '../../lib/trackers/guide'
import { isMac } from '../../lib/shortcuts'
import { isTrackerKind, TRACKER_KINDS, TRACKERS } from '../../lib/trackers/trackers'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { MarkdownView } from '../markdown/MarkdownView'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field, TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { Tabs } from '../ui/Tabs'
import { useReturnFocus } from '../ui/useReturnFocus'
import { useTrackerGuide, type GuideStart } from './guideStore'
import { OpenPage } from './OpenPage'
import { VariantPicker } from './VariantPicker'

const bullets = (items: readonly string[]) => items.map(item => `- ${item}`).join('\n')
const numbers = (items: readonly string[]) => items.map((item, index) => `${index + 1}. ${item}`).join('\n')

function Text({ children, className }: { children: string; className?: string }) {
  return <MarkdownView source={children} project={null} className={cn('learn-text text-(--color-fg)', className)} />
}

/** How to connect each tracker, with the steps for one kind of server at a time. It contacts nothing. */
export function TrackerGuide() {
  const { start, close } = useTrackerGuide()
  return (
    <Dialog.Root open={start !== null} onOpenChange={open => { if (!open) close() }}>
      {start && <Pages start={start} close={close} />}
    </Dialog.Root>
  )
}

function Pages({ start, close }: { start: GuideStart; close: () => void }) {
  const [kind, setKind] = useState<TrackerKind>(start.kind)
  const [variants, setVariants] = useState({ [start.kind]: start.variant } as Partial<Record<TrackerKind, GuideVariant['id']>>)
  const [address, setAddress] = useState(start.place.address)
  const { remember, giveBack } = useReturnFocus()
  const guide = GUIDES[kind]
  const variant = guideVariant(kind, variants[kind] ?? 'cloud')
  // What was entered belongs to one tracker only.
  const place = kind === start.kind ? { ...start.place, address } : { address, project: '', account: '' }

  function choose(next: string) {
    if (!isTrackerKind(next)) return
    setKind(next)
    setAddress(next === start.kind ? start.place.address : '')
  }

  return (
    <Dialog.Content size="wide" className="h-[85vh]" data-tour="tracker-guide" onOpenAutoFocus={remember} onCloseAutoFocus={giveBack}>
      <Dialog.Header>Connect an issue tracker</Dialog.Header>
      <Tabs.Root value={kind} onValueChange={choose} className="flex min-h-0 flex-1 flex-col">
        <Tabs.List aria-label="Tracker" className="shrink-0 px-5">
          {TRACKER_KINDS.map(entry => <Tabs.Trigger key={entry} value={entry}>{TRACKERS[entry].name}</Tabs.Trigger>)}
        </Tabs.List>
        <Tabs.Content value={kind} className="flex min-h-0 flex-1 flex-col">
          <Dialog.Body key={`${kind}:${variant.id}`} className="@container space-y-7">
            {guide.question
              ? <VariantPicker guide={guide} value={variant.id} onChange={id => setVariants({ ...variants, [kind]: id })} />
              : <p>{variant.hint}.</p>}
            <Steps
              guide={guide} variant={variant} place={place} onAddress={setAddress}
              showProblems={start.showProblems && kind === start.kind}
            />
          </Dialog.Body>
        </Tabs.Content>
      </Tabs.Root>
      <Dialog.Footer><Button onClick={close}>Close</Button></Dialog.Footer>
    </Dialog.Content>
  )
}

function Steps({ guide, variant, place, onAddress, showProblems }: {
  guide: Guide
  variant: GuideVariant
  place: GuidePlace
  onAddress: (address: string) => void
  showProblems: boolean
}) {
  const id = useId()
  const { token } = variant
  const variable = TRACKERS[guide.kind].tokenVariable
  const page = tokenPage(guide.kind, variant, place)
  const hasAddress = variant.fields.some(field => field.label === 'Address')
  return (
    <>
      <Step title="1. What you need"><Text>{bullets(variant.needs)}</Text></Step>

      <Step title="2. Create the token">
        {hasAddress && (
          <Field id={`${id}-address`} label={`Address of your ${guide.name}`} helper="For the links and commands in this guide. BeadSpec does not contact it." className="mb-3">
            <TextInput
              id={`${id}-address`} aria-describedby={`${id}-address-helper`} spellCheck={false} autoComplete="off"
              placeholder={variant.exampleAddress} value={place.address} onChange={event => onAddress(event.target.value)}
            />
          </Field>
        )}
        <OpenPage url={page}>{token.pageLabel}</OpenPage>
        <Text className="mt-3">{numbers(token.steps)}</Text>
        <Text className="mt-3">{`**Rights:** ${token.rights}\n\n**Expiry:** ${token.expires}`}</Text>
      </Step>

      <Step title="3. Enter it in BeadSpec">
        <dl className="divide-y divide-(--color-border) border-y border-(--color-border) text-(--color-fg)">
          {variant.fields.map(field => (
            <div key={field.label} className="grid gap-x-4 gap-y-1 py-2.5 @regular:grid-cols-[13rem_minmax(0,1fr)]">
              <dt className="font-medium">
                {field.label}
                <code className="mt-0.5 block font-mono text-xs font-normal text-(--color-fg-muted) [overflow-wrap:anywhere]">{field.example}</code>
              </dt>
              <dd><Text>{field.where}</Text></dd>
            </div>
          ))}
        </dl>
      </Step>

      <Step title="4. Test the connection">
        <Text>{numbers(TEST_STEPS.map(step => step.replace('{tracker}', guide.name)))}</Text>
      </Step>

      <div className="divide-y divide-(--color-border) border-y border-(--color-border)">
        <More title="Keep the token for the next start"><KeepToken variable={variable} /></More>
        <More title="Errors and how to fix them" open={showProblems}><Problems variant={variant} /></More>
        <More title="What is compared"><Text>{bullets([...COMPARED, ...guide.compared])}</Text></More>
        <More title="Copy issues with bd"><Copying variant={variant} place={completePlace(guide.kind, variant, place)} /></More>
        <More title="Addresses, certificates and proxies"><Text>{bullets(NETWORK)}</Text></More>
        <More title="Documentation">
          <Text>{bullets(variant.sources.map(({ label, url }) => `[${label}](${url})`))}</Text>
          <p className="mt-3 text-xs">Menus, permissions and limits were checked in this documentation on {GUIDE_CHECKED}.</p>
        </More>
      </div>
    </>
  )
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-2 font-semibold text-(--color-fg)">{title}</h3>
      {children}
    </section>
  )
}

function More({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) {
  const details = useRef<HTMLDetailsElement>(null)
  useEffect(() => { if (open) details.current?.scrollIntoView?.({ block: 'start' }) }, [open])
  return (
    <details ref={details} open={open} className="group">
      <summary className="flex cursor-pointer list-none items-center gap-2 py-3 font-medium text-(--color-fg)">
        <Icon name="ChevronRight" size="sm" className="shrink-0 text-(--color-fg-subtle) transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        {title}
      </summary>
      <div className="pb-5 pl-6">{children}</div>
    </details>
  )
}

const thisSystem = (): SystemId => (isMac() ? 'macos' : /Win/.test(navigator.userAgent) ? 'windows' : 'linux')

function KeepToken({ variable }: { variable: string }) {
  const fill = (text: string) => text.replace(/\{variable\}/g, variable)
  return (
    <>
      <Text>{TOKEN_KEPT}</Text>
      <CopyCommand className="mt-3" label="Name of the variable" command={variable} />
      <Tabs.Root defaultValue={thisSystem()} className="mt-3">
        <Tabs.List aria-label="Operating system">
          {SYSTEMS.map(({ id, name }) => <Tabs.Trigger key={id} value={id}>{name}</Tabs.Trigger>)}
        </Tabs.List>
        {SYSTEMS.map(({ id, steps, command, note }) => (
          <Tabs.Content key={id} value={id} className="space-y-3 pt-3">
            <Text>{fill(numbers(steps))}</Text>
            {command && <CopyCommand command={command(variable)} />}
            <Text className="text-(--color-fg-muted)">{fill(note)}</Text>
          </Tabs.Content>
        ))}
      </Tabs.Root>
    </>
  )
}

function Problems({ variant }: { variant: GuideVariant }) {
  return (
    <dl className="space-y-4">
      {variant.problems.map(({ message, status, causes }) => (
        <div key={message}>
          <dt className="font-medium text-(--color-fg)">
            {message}
            {status && <span className="ml-2 text-xs font-normal text-(--color-fg-muted)">Status {status}</span>}
          </dt>
          <dd className="mt-1"><Text>{causes.length > 1 ? bullets(causes) : causes[0]}</Text></dd>
        </div>
      ))}
    </dl>
  )
}

function Copying({ variant, place }: { variant: GuideVariant; place: GuidePlace }) {
  const { rights, variables, commands, cautions } = variant.copy(place)
  const addresses = variables.flatMap(({ name: key, value }) => (value ? [`- \`${key}\`: \`${value}\``] : []))
  return (
    <div className="space-y-4">
      <Text>{`${COPY_INTRO}\n\n${rights}`}</Text>
      <Text>{`**Before you copy:**\n\n${bullets(cautions)}`}</Text>
      <div>
        <Text>{copyTokenText(variables[0].name)}</Text>
        <CopyCommand className="mt-2" command={enterToken(variables[0].name)} />
      </div>
      {addresses.length > 0 && <Text>{`${COPY_VARIABLES}\n\n${addresses.join('\n')}`}</Text>}
      <ul className="space-y-3">
        {commands.map(({ command, does, changes }) => (
          <li key={command}>
            <CopyCommand command={command} />
            <Text className="mt-1 text-xs text-(--color-fg-muted)">{`${does} ${changes ? `**Changes data:** ${changes}` : 'Only reads.'}`}</Text>
          </li>
        ))}
      </ul>
    </div>
  )
}

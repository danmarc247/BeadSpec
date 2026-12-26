import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { Badge, type BadgeVariant } from '../../components/ui/Badge'
import { Button, type ButtonVariant } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Chip } from '../../components/ui/Chip'
import { Choice } from '../../components/ui/Choice'
import { Dialog } from '../../components/ui/Dialog'
import { EmptyState } from '../../components/ui/EmptyState'
import { ErrorState } from '../../components/ui/ErrorState'
import { Field, TextInput } from '../../components/ui/Field'
import { Icon, type IconName } from '../../components/ui/Icon'
import { IconButton } from '../../components/ui/IconButton'
import * as icons from '../../components/ui/icons'
import { Kbd } from '../../components/ui/Kbd'
import { Logo } from '../../components/ui/Logo'
import { Menu, MenuHeading, MenuItem, MenuSeparator } from '../../components/ui/Menu'
import { Panel } from '../../components/ui/Panel'
import { Popover } from '../../components/ui/Popover'
import { PriorityChip } from '../../components/ui/PriorityChip'
import { Section } from '../../components/ui/Section'
import { DetailPanelSkeleton, TaskListSkeleton } from '../../components/ui/Skeleton'
import { Stack } from '../../components/ui/Stack'
import { Status } from '../../components/ui/Status'
import { StatusDot } from '../../components/ui/StatusDot'
import { StatusPill } from '../../components/ui/StatusPill'
import { Switch } from '../../components/ui/Switch'
import { OverflowTabs, type OverflowTab } from '../../components/ui/OverflowTabs'
import { Tabs } from '../../components/ui/Tabs'
import { ToastContainer } from '../../components/ui/Toast'
import { Toolbar } from '../../components/ui/Toolbar'
import { AppTooltipProvider } from '../../components/ui/Tooltip'
import { useToast } from '../../components/ui/useToast'
import { ViewHeader } from '../../components/ui/ViewHeader'
import { TOKENS } from './tokens'

const THEMES = ['dark', 'oled', 'light', 'cream'] as const
const DENSITIES = ['compact', 'default', 'comfortable'] as const
type Theme = (typeof THEMES)[number]
type Density = (typeof DENSITIES)[number]

const STATUSES = ['open', 'in_progress', 'blocked', 'deferred', 'closed']
const BUTTONS: ButtonVariant[] = ['primary', 'secondary', 'ghost', 'danger', 'link']
const BADGES: BadgeVariant[] = ['default', 'info', 'success', 'warning', 'danger', 'muted']
/** Whole class names, so that Tailwind finds them. */
const TEXT_CLASSES: Record<(typeof TOKENS.text)[number], string> = {
  '2xs': 'text-2xs', xs: 'text-xs', sm: 'text-sm', base: 'text-base', lg: 'text-lg', xl: 'text-xl', '2xl': 'text-2xl', '3xl': 'text-3xl',
}

/** Every token and shared part, in each theme and density. Part of the browser demo only. */
export function DesignPage({ theme: firstTheme, density: firstDensity }: { theme: Theme; density: Density }) {
  const [theme, setTheme] = useState(firstTheme)
  const [density, setDensity] = useState(firstDensity)
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.dataset.density = density
  }, [theme, density])

  return (
    <AppTooltipProvider>
      <main className="flex h-screen flex-col bg-(--color-bg) text-(--color-fg)">
        <ViewHeader title="Design system" description="Tokens from src/index.css and shared parts from src/components/ui." />
        <Toolbar
          label="Appearance"
          end={<Switcher label="Density" values={DENSITIES} value={density} onChange={setDensity} />}
        >
          <Switcher label="Theme" values={THEMES} value={theme} onChange={setTheme} />
        </Toolbar>
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrolls with the keyboard */}
        <div tabIndex={0} role="region" aria-label="Tokens and parts" className="min-h-0 flex-1 overflow-auto px-(--space-page-x) py-(--space-page-y) focus-visible:outline-offset-[-2px]">
          <Stack gap="section" className="max-w-(--width-wide)">
            <Colours />
            <Type />
            <Measures key={`${theme} ${density}`} />
            <Controls />
            <Labels />
            <Layout />
            <States />
            <Floating />
            <Icons />
          </Stack>
        </div>
      </main>
      <ToastContainer />
    </AppTooltipProvider>
  )
}

function Switcher<T extends string>({ label, values, value, onChange }: { label: string; values: readonly T[]; value: T; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-(--space-inline)">
      <span className="text-xs text-(--color-fg-muted)">{label}</span>
      {values.map(entry => (
        <Button key={entry} aria-pressed={entry === value} onClick={() => onChange(entry)}>{entry}</Button>
      ))}
    </div>
  )
}

/** One part with its name. */
function Example({ name, children }: { name: string; children: ReactNode }) {
  return (
    <Stack gap="tight">
      <span className="text-xs text-(--color-fg-muted)">{name}</span>
      <Stack row>{children}</Stack>
    </Stack>
  )
}

function Colours() {
  return (
    <Section title="Colours">
      {Object.entries(TOKENS.colours).map(([group, names]) => (
        <Example key={group} name={group}>
          {names.map(name => (
            <Stack key={name} gap="tight" className="w-28">
              <span className="block h-(--control-h) rounded-md border border-(--color-border-strong)" style={{ background: `var(--color-${name})` }} />
              <span className="truncate text-2xs">{name}</span>
            </Stack>
          ))}
        </Example>
      ))}
    </Section>
  )
}

function Type() {
  return (
    <Section title="Type">
      {TOKENS.text.map(size => <p key={size} className={TEXT_CLASSES[size]}>text-{size}: Reserve a berth</p>)}
    </Section>
  )
}

/** Distances and sizes with their present values in pixels. */
function Measures() {
  return (
    <Section title="Space and size">
      <Scale names={TOKENS.space} />
      <Scale names={TOKENS.size} />
      <Scale names={TOKENS.width} />
      <Scale names={TOKENS.line} />
      <Example name="Corners">
        {Object.entries(TOKENS.radius).map(([name, use]) => (
          <div key={name} className="flex h-16 w-40 flex-col justify-center border border-(--color-border-control) px-(--space-panel) text-2xs" style={{ borderRadius: `var(${name})` }}>
            <span>{name}</span><span className="truncate text-(--color-fg-muted)">{use}</span>
          </div>
        ))}
      </Example>
      <Example name="Shadows">
        <Stack row className="gap-(--space-section) py-(--space-stack)">
          {Object.entries(TOKENS.shadow).map(([name, use]) => (
            <div key={name} className="flex h-16 w-40 flex-col justify-center rounded-lg bg-(--color-surface-raised) px-(--space-panel) text-2xs" style={{ boxShadow: `var(${name})` }}>
              <span>{name}</span><span className="text-(--color-fg-muted)">{use}</span>
            </div>
          ))}
        </Stack>
      </Example>
    </Section>
  )
}

function Scale({ names }: { names: Record<string, string> }) {
  return (
    <ul className="grid grid-cols-[max-content_3rem_max-content_1fr] items-center gap-x-(--space-panel) gap-y-(--space-stack-tight) text-xs">
      {Object.entries(names).map(([name, use]) => <Measure key={name} name={name} use={use} />)}
    </ul>
  )
}

function Measure({ name, use }: { name: string; use: string }) {
  const [bar, setBar] = useState<HTMLElement | null>(null)
  const [pixels, setPixels] = useState<number | null>(null)
  useEffect(() => { if (bar) setPixels(parseFloat(getComputedStyle(bar).width)) }, [bar])
  return (
    <li data-token={name} className="col-span-4 grid grid-cols-subgrid items-center">
      <code className="font-mono">{name}</code>
      <span className="text-right tabular-nums">{pixels === null ? '' : Math.round(pixels * 10) / 10}</span>
      <span className="text-(--color-fg-muted)">{use}</span>
      <span className="block min-w-0 overflow-hidden">
        <span ref={setBar} className="block h-2 bg-(--color-accent)" style={{ width: `var(${name})` }} />
      </span>
    </li>
  )
}

function Controls() {
  const [on, setOn] = useState(true)
  const [choice, setChoice] = useState('list')
  return (
    <Section title="Controls">
      {BUTTONS.map(variant => (
        <Example key={variant} name={`Button, ${variant}`}>
          <Button variant={variant} size="sm">Small</Button>
          <Button variant={variant}>Usual</Button>
          <Button variant={variant} size="lg">Large</Button>
          <Button variant={variant} leadingIcon={<Icon name="Plus" size="sm" />}>With icon</Button>
          <Button variant={variant} disabled>Disabled</Button>
          <Button variant={variant} loading>Busy</Button>
        </Example>
      ))}
      <Example name="IconButton">
        <IconButton label="Refresh"><Icon name="RefreshCw" size="sm" /></IconButton>
        <IconButton label="Close" size="sm"><Icon name="X" size="sm" /></IconButton>
        <IconButton label="Print" disabled><Icon name="Printer" size="sm" /></IconButton>
      </Example>
      <Example name="Switch">
        <Switch label="Live" checked={on} onChange={setOn} />
        <Switch label="Off" checked={false} onChange={() => {}} />
        <Switch label="Locked" checked locked onChange={() => {}} />
      </Example>
      <Example name="One row">
        <TextInput aria-label="Search" placeholder="Search issues…" className="w-60" />
        <Button>Status</Button>
        <IconButton label="More"><Icon name="Ellipsis" size="sm" /></IconButton>
      </Example>
      <div className="grid max-w-(--width-narrow) grid-cols-2 gap-(--space-stack)">
        <Field id="design-host" label="Host" helper="As in your SSH settings"><TextInput id="design-host" aria-describedby="design-host-helper" defaultValue="build-box" /></Field>
        <Field id="design-folder" label="Folder" error="This folder does not exist"><TextInput id="design-folder" aria-describedby="design-folder-error" invalid defaultValue="~/harbor" /></Field>
      </div>
      <fieldset className="grid max-w-(--width-narrow) grid-cols-2 gap-(--space-stack)">
        <legend className="sr-only">Layout</legend>
        {['list', 'board'].map(value => (
          <Choice key={value} name="design-layout" value={value} checked={choice === value} onChoose={setChoice}><span className="flex-1">Show as {value}</span></Choice>
        ))}
      </fieldset>
      <Tabs.Root defaultValue="details">
        <Tabs.List aria-label="Example tabs">
          {['details', 'activity', 'dependencies'].map(tab => <Tabs.Trigger key={tab} value={tab}>{tab}</Tabs.Trigger>)}
        </Tabs.List>
        {['details', 'activity', 'dependencies'].map(tab => (
          <Tabs.Content key={tab} value={tab} className="pt-(--space-stack) text-sm text-(--color-fg-muted)">Content of {tab}</Tabs.Content>
        ))}
      </Tabs.Root>
      <ManyTabs />
    </Section>
  )
}

const MANY_TABS: OverflowTab[] = [
  ...['Agents', 'Rigs', 'Convoys', 'Orders', 'Formulas', 'Mail'].map(label => ({ id: label, label, icon: 'Bot' as const })),
  { id: 'help', label: 'Always in view', icon: 'CircleHelp', pinned: true },
]

/** More tabs than fit: the rest is in the menu. */
function ManyTabs() {
  const [tab, setTab] = useState('Agents')
  return (
    <Tabs.Root value={tab} onValueChange={setTab} className="max-w-md">
      <OverflowTabs label="Many tabs" tabs={MANY_TABS} active={tab} onOpen={setTab} />
      {MANY_TABS.map(({ id, label }) => <Tabs.Content key={id} value={id} className="pt-(--space-stack) text-sm text-(--color-fg-muted)">Content of {label}</Tabs.Content>)}
    </Tabs.Root>
  )
}

function Labels() {
  return (
    <Section title="Labels">
      <Example name="Badge">{BADGES.map(variant => <Badge key={variant} variant={variant}>{variant}</Badge>)}</Example>
      <Example name="Chip">
        <Chip label="area:booking" /><Chip label="area:booking" dense /><Chip name="Status" label="Blocked" onRemove={() => {}} />
      </Example>
      <Example name="PriorityChip">{[0, 1, 2, 3, 4].map(value => <PriorityChip key={value} value={value} />)}</Example>
      <Example name="Status">{STATUSES.map(status => <Status key={status} status={status} />)}</Example>
      <Example name="StatusPill">{STATUSES.map(status => <StatusPill key={status} status={status} />)}</Example>
      <Example name="StatusDot">{STATUSES.map(status => <StatusDot key={status} status={status} size="md" />)}</Example>
      <Example name="Kbd"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></Example>
    </Section>
  )
}

function Layout() {
  return (
    <Section title="Layout">
      <Example name="ViewHeader, Toolbar and content share one left edge">
        <div data-example="view" className="w-full rounded-lg border border-(--color-border)">
          <ViewHeader title="Memory" description="Notes that agents keep between sessions" actions={<Button variant="primary">Add note</Button>} />
          <Toolbar label="Example filters" end={<Button>Newest first</Button>}>
            <TextInput aria-label="Search notes" placeholder="Search notes…" className="w-60" />
            <Button>Type</Button>
          </Toolbar>
          <Stack gap="section" className="px-(--space-page-x) py-(--space-page-y)">
            <Section title="This project" description="3 notes" actions={<Button size="sm">Select</Button>}>
              <p className="text-sm">Tide tables come from the harbour office.</p>
            </Section>
            <Section title="All projects"><p className="text-sm">Dates are written as day, month, year.</p></Section>
          </Stack>
        </div>
      </Example>
      <div className="grid grid-cols-2 gap-(--space-stack)">
        <Panel title="Panel" actions={<Button size="sm">Open</Button>}><p className="text-sm text-(--color-fg-muted)">Two agents are working.</p></Panel>
        <Panel title="Panel with rows" flush>
          <ul>
            {['Import tide tables', 'Reserve a berth'].map(row => (
              <li key={row} className="flex h-(--row-h) items-center gap-(--space-inline) border-t border-(--color-border) px-(--space-panel) text-sm">
                <Icon name="Circle" />{row}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <Example name="Card">
        <Card className="p-(--space-panel) text-sm">A card</Card>
        <Card interactive role="button" className="p-(--space-panel) text-sm">A card that can be pressed</Card>
      </Example>
    </Section>
  )
}

function States() {
  return (
    <Section title="States">
      <div className="grid grid-cols-2 gap-(--space-stack)">
        <EmptyState icon={<Icon name="Inbox" />} title="No notes" description="Agents have not saved anything yet." action={<Button>Add note</Button>} />
        <ErrorState title="The notes could not be read" description="Ruflo did not answer." details="exit code 1" retry={() => {}} />
        <TaskListSkeleton count={3} />
        <DetailPanelSkeleton />
      </div>
    </Section>
  )
}

function Floating() {
  const [menuOpen, setMenuOpen] = useState(false)
  const { toast } = useToast()
  return (
    <Section title="Menus, dialogs and messages">
      <Stack row>
        <Menu open={menuOpen} onOpenChange={setMenuOpen} label="Example menu" trigger={<Button>Open menu</Button>}>
          <MenuHeading>harbor-9k2</MenuHeading>
          <MenuItem icon="Copy" shortcut="Ctrl C" onSelect={() => {}}>Copy ID</MenuItem>
          <MenuItem icon="Send" reason="No city is running" onSelect={() => {}}>Send to an agent</MenuItem>
          <MenuSeparator />
          <MenuItem icon="Trash2" onSelect={() => {}}>Delete</MenuItem>
        </Menu>
        <Popover.Root>
          <Popover.Trigger asChild><Button>Open popover</Button></Popover.Trigger>
          <Popover.Content aria-label="Example popover" className="p-(--space-panel) text-sm">Content of a popover</Popover.Content>
        </Popover.Root>
        <Dialog.Root>
          <Dialog.Trigger asChild><Button>Open dialog</Button></Dialog.Trigger>
          <Dialog.Content size="confirm">
            <Dialog.Header>Delete this note?</Dialog.Header>
            <Dialog.Body>This cannot be undone.</Dialog.Body>
            <Dialog.Footer>
              <Dialog.Close asChild><Button>Cancel</Button></Dialog.Close>
              <Dialog.Close asChild><Button variant="danger">Delete</Button></Dialog.Close>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Root>
        <Button onClick={() => toast('Note saved', { undoFn: () => {} })}>Show message</Button>
      </Stack>
    </Section>
  )
}

function Icons() {
  return (
    <Section title="Icons">
      <p className="mb-3 flex items-center gap-3 text-sm"><Logo className="size-6" /><Logo className="size-10" />The app’s own icon</p>
      <ul className="flex flex-wrap gap-(--space-stack)">
        {(Object.keys(icons) as IconName[]).map(name => <li key={name} title={name}><Icon name={name} aria-label={name} role="img" /></li>)}
      </ul>
    </Section>
  )
}

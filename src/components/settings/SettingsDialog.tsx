import { useState, useEffect, useCallback, useRef } from 'react'
import { commands, unwrap } from '../../ipc'
import { useSettings } from '../../contexts/SettingsContext'
import { NotificationPrefsPanel } from '../notifications/NotificationPrefs'
import { ToolManager } from '../tools/ToolManager'
import type { AppSettings } from '../../stores/settingsStore'
import {
  useGitViews,
  useModuleSettingsStore,
  type UpstreamTracker,
} from '../../stores/moduleSettings'
import { snapToStep } from '../../stores/zoomStore'
import { Dialog } from '../ui/Dialog'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { useShortcut } from '../shortcuts/useShortcut'
import { SETTINGS_PAGES, type SettingsPageId } from './pages'

// Global open-state managed via a module-level setter so SettingsButton can open it
// without prop drilling.
type Place = 'closed' | 'all' | SettingsPageId
let _show: ((place: Place) => void) | null = null
export function openSettingsDialog() { _show?.('all') }
export function openSettingsPage(page: SettingsPageId) { _show?.(page) }

export function SettingsDialog() {
  const [place, setPlace] = useState<Place>('closed')
  const close = () => setPlace('closed')

  useEffect(() => {
    _show = setPlace
    return () => { _show = null }
  }, [])

  useShortcut('settings', () => setPlace('all'))

  return (
    <Dialog.Root open={place !== 'closed'} onOpenChange={open => { if (!open) close() }}>
      <Dialog.Content className="top-24 max-w-2xl -translate-y-0 rounded-lg p-0 max-h-[70vh] overflow-y-auto">
        <Dialog.Header className="sr-only">{place === 'closed' || place === 'all' ? 'Settings' : SETTINGS_PAGES[place].title}</Dialog.Header>
        {place === 'all' && <SettingsContent onClose={close} onOpenPage={setPlace} />}
        {place !== 'all' && place !== 'closed' && <SettingsSubpage key={place} id={place} onBack={() => setPlace('all')} onClose={close} />}
      </Dialog.Content>
    </Dialog.Root>
  )
}

function SettingsSubpage({ id, onBack, onClose }: { id: SettingsPageId; onBack: () => void; onClose: () => void }) {
  const { title, Page } = SETTINGS_PAGES[id]
  // The button that led here is gone, so the keyboard starts at the title.
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <div className="flex flex-col">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-(--color-border) bg-(--color-surface-raised) px-4 py-3">
        <IconButton label="Back to all settings" onClick={onBack}><Icon name="ArrowLeft" size="sm" /></IconButton>
        <h2 ref={heading} tabIndex={-1} className="flex-1 text-base font-semibold text-(--color-fg) outline-none">{title}</h2>
        <IconButton label="Close settings" onClick={onClose}><Icon name="X" size="sm" /></IconButton>
      </div>
      <Page />
    </div>
  )
}

function PagesSection({ onOpenPage }: { onOpenPage: (page: SettingsPageId) => void }) {
  return (
    <div>
      <SectionHeader title="Agents & Environments" />
      {(Object.keys(SETTINGS_PAGES) as SettingsPageId[]).map(id => {
        const { title, summary, open } = SETTINGS_PAGES[id]
        return (
          <div key={id} className="flex items-center justify-between gap-4 px-6 py-3">
            <div>
              <div className="text-sm text-(--color-fg)">{title}</div>
              <div className="mt-0.5 text-xs text-(--color-fg-subtle)">{summary}</div>
            </div>
            <Button variant="secondary" size="sm" aria-label={`${open}: ${title}`} onClick={() => onOpenPage(id)}>{open}</Button>
          </div>
        )
      })}
    </div>
  )
}

function SettingsContent({ onClose, onOpenPage }: { onClose: () => void; onOpenPage: (page: SettingsPageId) => void }) {
  const { settings, updateSettings } = useSettings()

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between px-6 py-4 border-b border-(--color-border) flex-shrink-0">
        <h2 className="text-base font-semibold text-(--color-fg)">Settings</h2>
        <Button
          variant="ghost"
          size="xs"
          onClick={onClose}
          className="h-auto border-0 px-1 text-(--color-fg-subtle) hover:text-(--color-fg-muted)"
          aria-label="Close settings"
        >
          <Icon name="X" size="sm" />
        </Button>
      </div>

      <ModulesAndWorkspaceModeSection settings={settings} updateSettings={updateSettings} />
      <FeaturesSection settings={settings} updateSettings={updateSettings} />
      <PagesSection onOpenPage={onOpenPage} />
      <ToolsSection />
      <BinaryPathsSection settings={settings} updateSettings={updateSettings} />
      <IdentitySection settings={settings} updateSettings={updateSettings} />
      <QuickCaptureSection settings={settings} updateSettings={updateSettings} />
      <AppearanceSection settings={settings} updateSettings={updateSettings} />
      <TooltipsSection settings={settings} updateSettings={updateSettings} />
      <NotificationsSection />
    </div>
  )
}

function SectionHeader({ title }: { title: string }) {
  return (
    <div data-settings-section={title} className="px-6 py-3 border-b border-(--color-border)">
      <h3 className="text-xs font-semibold uppercase tracking-widest text-(--color-fg-subtle)">{title}</h3>
    </div>
  )
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: { label: string; description?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between px-6 py-3">
      <div>
        <div className="text-sm text-(--color-fg)">{label}</div>
        {description && <div className="text-xs text-(--color-fg-subtle) mt-0.5">{description}</div>}
      </div>
      <Button
        variant="ghost"
        size="sm"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={[
          'w-10 h-6 justify-start rounded-full p-0 transition-colors flex-shrink-0',
          checked ? 'border-(--color-accent) bg-(--color-accent) hover:bg-(--color-accent-hover)' : 'border-(--color-border-control)',
        ].join(' ')}
      >
        <span
          className={[
            'block w-4 h-4 rounded-full mx-0.5 transition-transform motion-reduce:transition-none',
            checked ? 'translate-x-4 bg-(--color-accent-fg)' : 'translate-x-0 bg-(--color-fg-subtle)',
          ].join(' ')}
        />
      </Button>
    </div>
  )
}

interface SectionProps {
  settings: AppSettings
  updateSettings: (patch: Partial<AppSettings>) => void
}

const UPSTREAM_TRACKER_OPTIONS: Array<{ value: UpstreamTracker; label: string; hint?: string }> = [
  { value: 'none', label: 'None', hint: 'Always works' },
  { value: 'linear', label: 'Linear' },
  { value: 'jira', label: 'Jira' },
  { value: 'github', label: 'GitHub Issues' },
  { value: 'gitlab', label: 'GitLab Issues' },
]

function ModulesAndWorkspaceModeSection({ settings, updateSettings }: SectionProps) {
  const enableOpenSpec = useModuleSettingsStore(s => s.enableOpenSpec)
  const enableGasCity = useModuleSettingsStore(s => s.enableGasCity)
  const enableGitCodeViews = useModuleSettingsStore(s => s.enableGitCodeViews)
  const upstreamTracker = useModuleSettingsStore(s => s.upstreamTracker)
  const setEnableOpenSpec = useModuleSettingsStore(s => s.setEnableOpenSpec)
  const setEnableGasCity = useModuleSettingsStore(s => s.setEnableGasCity)
  const setEnableGitCodeViews = useModuleSettingsStore(s => s.setEnableGitCodeViews)
  const setUpstreamTracker = useModuleSettingsStore(s => s.setUpstreamTracker)
  const applyPreset = useModuleSettingsStore(s => s.applyPreset)

  const openspecChecked = enableOpenSpec && settings.features.openspec
  // Both presets switch OpenSpec on, but an older version may have saved it as off.
  const savedPreset = useModuleSettingsStore(s => s.preset)
  const preset = openspecChecked ? savedPreset : 'custom'
  const role = useModuleSettingsStore(s => s.role)

  const tracker = upstreamTracker === 'none' ? null : UPSTREAM_TRACKER_OPTIONS.find(o => o.value === upstreamTracker)?.label

  const handleOpenSpecToggle = (next: boolean) => {
    setEnableOpenSpec(next)
    if (next && !settings.features.openspec) {
      updateSettings({ features: { ...settings.features, openspec: true } })
    }
  }

  const handleApplyPreset = (nextPreset: 'developer' | 'pm') => {
    applyPreset(nextPreset)
    if (!settings.features.openspec) {
      updateSettings({ features: { ...settings.features, openspec: true } })
    }
  }

  return (
    <div>
      <SectionHeader title="Modules & Workspace Mode" />

      {/* Workspace mode presets */}
      <div className="px-6 py-4 flex flex-col gap-2.5 border-b border-(--color-border)">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-(--color-fg-muted)">Workspace preset</span>
          {preset === 'custom' && (
            <span className="rounded-sm border border-(--color-border-strong) bg-(--color-surface-hi) px-1.5 py-0.5 text-2xs text-(--color-fg-muted)">
              Custom, based on {role === 'manager' ? 'PM Mode' : 'Developer'}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <Button
            variant="secondary"
            size="sm"
            aria-pressed={preset === 'developer'}
            onClick={() => handleApplyPreset('developer')}
            className={[
              'h-auto min-w-0 flex-col items-start justify-start gap-1 whitespace-normal rounded-md p-3 text-left font-normal',
              preset === 'developer'
                ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-fg)'
                : 'border-(--color-border-strong) bg-(--color-surface-hi) text-(--color-fg-muted) hover:text-(--color-fg)',
            ].join(' ')}
          >
            <span className="text-xs font-semibold text-(--color-fg)">Developer</span>
            <span className="text-2xs leading-snug text-(--color-fg-subtle)">
              All modules enabled, including Git, Code flows, and Impact analysis.
            </span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            aria-pressed={preset === 'pm'}
            onClick={() => handleApplyPreset('pm')}
            className={[
              'h-auto min-w-0 flex-col items-start justify-start gap-1 whitespace-normal rounded-md p-3 text-left font-normal',
              preset === 'pm'
                ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-fg)'
                : 'border-(--color-border-strong) bg-(--color-surface-hi) text-(--color-fg-muted) hover:text-(--color-fg)',
            ].join(' ')}
          >
            <span className="flex items-center gap-1.5 text-xs font-semibold text-(--color-fg)">
              <span>PM Mode</span>
              <span className="rounded-sm bg-(--color-surface-active) px-1.5 py-0.5 text-2xs font-medium text-(--color-fg)">
                Recommended
              </span>
            </span>
            <span className="text-2xs leading-snug text-(--color-fg-subtle)">
              Recommended for project managers — hides Git/code-level views. Customize any switch below.
            </span>
          </Button>
        </div>
      </div>

      {/* Individual global module toggles */}
      <ToggleRow
        label="OpenSpec"
        description="Show OpenSpec changes browser, specs, and task panels"
        checked={openspecChecked}
        onChange={handleOpenSpecToggle}
      />
      <ToggleRow
        label="Gas City"
        description="Show Gas City agent teams, rigs, and top-bar city badge"
        checked={enableGasCity}
        onChange={setEnableGasCity}
      />
      <ToggleRow
        label="Git & PR / Code views"
        description="Show code flows, the Code changes and Impact tabs, pull request reviews, and branch labels"
        checked={enableGitCodeViews}
        onChange={setEnableGitCodeViews}
      />

      {/* Upstream Task Source */}
      <div className="px-6 py-4 border-t border-(--color-border) flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm text-(--color-fg)">Upstream Task Source</span>
          <span className="text-2xs text-(--color-fg-subtle)">
            {tracker ? 'Not connected' : 'This project only'}
          </span>
        </div>
        <p className="text-xs text-(--color-fg-subtle)">
          {tracker
            ? `BeadSpec does not sync with ${tracker} yet. Your choice is saved for when it does; until then tasks come from the project itself.`
            : 'Tasks come from the project itself. Nothing to set up.'}
        </p>
        <div className="flex flex-wrap items-center gap-1.5 pt-1" role="radiogroup" aria-label="Upstream Task Source">
          {UPSTREAM_TRACKER_OPTIONS.map(opt => {
            const active = upstreamTracker === opt.value
            return (
              <Button
                key={opt.value}
                variant="secondary"
                size="xs"
                role="radio"
                aria-checked={active}
                onClick={() => setUpstreamTracker(opt.value)}
                className={[
                  'h-auto px-2.5 py-1.5 text-xs',
                  active
                    ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-accent-text)'
                    : 'border-(--color-border-strong) bg-(--color-surface-hi) text-(--color-fg-muted) hover:text-(--color-fg)',
                ].join(' ')}
              >
                <span>{opt.label}</span>
                {opt.hint && (
                  <span className="text-2xs text-(--color-fg-subtle)">· {opt.hint}</span>
                )}
              </Button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function FeaturesSection({ settings, updateSettings }: SectionProps) {
  return (
    <div>
      <SectionHeader title="Integrations" />
      <ToggleRow
        label="Ruflo integration"
        description="Enable Ruflo memory panels and filter chips"
        checked={settings.features.ruflo}
        onChange={v => updateSettings({ features: { ...settings.features, ruflo: v } })}
      />
      <ToggleRow
        label="Follow MCP context"
        description="Let a coding agent on this computer choose which issue, change or view this window shows"
        checked={settings.followMcp}
        onChange={v => updateSettings({ followMcp: v })}
      />
    </div>
  )
}

const INPUT_CLASS = 'w-full bg-(--color-surface-hi) border border-(--color-border-control) rounded px-3 py-1.5 text-sm text-(--color-fg) font-mono placeholder:text-(--color-fg-subtle) focus:border-(--color-accent-text) transition-colors'

const BINARIES = ['bd', 'openspec', 'ruflo', 'gitnexus'] as const

function BinaryPathsSection({ settings, updateSettings }: SectionProps) {
  const gitViews = useGitViews()
  const { binaryPaths } = settings
  const set = (key: keyof typeof binaryPaths, value: string) =>
    updateSettings({ binaryPaths: { ...binaryPaths, [key]: value } })

  return (
    <div>
      <SectionHeader title="Binary Paths" />
      <div className="px-6 py-4 grid grid-cols-2 gap-4">
        {(gitViews ? BINARIES : BINARIES.filter(name => name !== 'gitnexus')).map(key => (
          <label key={key} className="flex flex-col gap-1">
            <span className="text-xs text-(--color-fg-muted) font-mono">{key}</span>
            <input
              type="text"
              value={binaryPaths[key]}
              onChange={e => set(key, e.target.value)}
              placeholder="auto-detect"
              className={INPUT_CLASS}
            />
          </label>
        ))}
        <label className="flex flex-col gap-1">
          <span className="text-xs text-(--color-fg-muted) font-mono">dolt</span>
          <input
            type="text"
            value={binaryPaths.dolt}
            onChange={e => set('dolt', e.target.value)}
            placeholder="auto-detect"
            className={INPUT_CLASS}
          />
          <span className="text-xs text-(--color-fg-subtle)">Path changes require app restart</span>
        </label>
      </div>
    </div>
  )
}

function IdentitySection({ settings, updateSettings }: SectionProps) {
  return (
    <div>
      <SectionHeader title="Identity" />
      <div className="px-6 py-4">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-(--color-fg-muted)">Actor (your username)</span>
          <input
            type="text"
            value={settings.actor}
            onChange={e => updateSettings({ actor: e.target.value })}
            placeholder="me"
            className={INPUT_CLASS}
          />
        </label>
      </div>
    </div>
  )
}

function QuickCaptureSection({ settings, updateSettings }: SectionProps) {
  const [shortcut, setShortcut] = useState(settings.quickCaptureShortcut)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { setShortcut(settings.quickCaptureShortcut) }, [settings.quickCaptureShortcut])

  const save = useCallback(async () => {
    if (shortcut === settings.quickCaptureShortcut) return
    setError(null)
    try {
      await unwrap(commands.registerQuickCaptureShortcut(shortcut))
      updateSettings({ quickCaptureShortcut: shortcut })
    } catch (e) {
      setError(String(e))
    }
  }, [shortcut, settings.quickCaptureShortcut, updateSettings])

  return (
    <div>
      <SectionHeader title="Quick Capture" />
      <div className="px-6 py-4 flex flex-col gap-1">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-(--color-fg-muted)">Shortcut</span>
          <input
            type="text"
            value={shortcut}
            onChange={e => setShortcut(e.target.value)}
            onBlur={save}
            placeholder="CmdOrCtrl+Shift+N"
            className={INPUT_CLASS}
          />
        </label>
        {error && <span className="text-xs text-(--color-danger-fg)">{error}</span>}
      </div>
    </div>
  )
}

const DENSITY_OPTIONS: { value: AppSettings['density']; label: string }[] = [
  { value: 'compact',     label: 'Compact' },
  { value: 'default',     label: 'Default' },
  { value: 'comfortable', label: 'Comfortable' },
]

const THEME_OPTIONS: { value: AppSettings['theme']; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light',  label: 'Light' },
  { value: 'dark',   label: 'Dark' },
]

function AppearanceSection({ settings, updateSettings }: SectionProps) {
  return (
    <div>
      <SectionHeader title="Appearance" />
      <div className="px-6 py-4 flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <span className="text-xs text-(--color-fg-muted)">Theme</span>
          <div className="flex items-center gap-2">
            {THEME_OPTIONS.map(opt => (
              <Button
                variant="secondary"
                size="sm"
                key={opt.value}
                onClick={() => updateSettings({ theme: opt.value })}
                className={[
                  'h-auto flex-1 py-1.5 text-xs',
                  settings.theme === opt.value
                    ? 'bg-(--color-accent-subtle) border-(--color-accent) font-semibold text-(--color-fg)'
                    : 'border-(--color-border-strong) text-(--color-fg-muted) hover:text-(--color-fg)',
                ].join(' ')}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-xs text-(--color-fg-muted)">Density</span>
          <div className="flex items-center gap-2">
            {DENSITY_OPTIONS.map(opt => (
              <Button
                variant="secondary"
                size="sm"
                key={opt.value}
                onClick={() => updateSettings({ density: opt.value })}
                className={[
                  'h-auto flex-1 py-1.5 text-xs',
                  settings.density === opt.value
                    ? 'bg-(--color-accent-subtle) border-(--color-accent) font-semibold text-(--color-fg)'
                    : 'border-(--color-border-strong) text-(--color-fg-muted) hover:text-(--color-fg)',
                ].join(' ')}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        </div>
        <label className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-(--color-fg-muted)">Zoom</span>
            <span className="text-xs text-(--color-fg-subtle) font-mono">{settings.zoom.toFixed(1)}x</span>
          </div>
          <input
            type="range"
            min={0.5}
            max={2}
            step={0.1}
            value={settings.zoom}
            onChange={e => updateSettings({ zoom: snapToStep(parseFloat(e.target.value)) })}
            className="w-full accent-(--color-accent)"
          />
        </label>
      </div>
    </div>
  )
}

const DELAY_OPTIONS: { value: number; label: string }[] = [
  { value: 0,    label: 'Instant' },
  { value: 250,  label: '250 ms' },
  { value: 500,  label: '500 ms' },
  { value: 1000, label: '1 s' },
]

function TooltipsSection({ settings, updateSettings }: SectionProps) {
  const { tooltips } = settings
  return (
    <div>
      <SectionHeader title="Tooltips" />
      <ToggleRow
        label="Show tooltips"
        description="Hover help for icon buttons throughout the app"
        checked={tooltips.enabled}
        onChange={v => updateSettings({ tooltips: { ...tooltips, enabled: v } })}
      />
      {tooltips.enabled && (
        <div className="px-6 py-3 flex flex-col gap-2">
          <span className="text-xs text-(--color-fg-muted)">Hover delay</span>
          <div className="flex items-center gap-2">
            {DELAY_OPTIONS.map(opt => (
              <Button
                variant="secondary"
                size="sm"
                key={opt.value}
                onClick={() => updateSettings({ tooltips: { ...tooltips, delayMs: opt.value } })}
                className={[
                  'h-auto flex-1 py-1.5 text-xs',
                  tooltips.delayMs === opt.value
                    ? 'bg-(--color-accent-subtle) border-(--color-accent) font-semibold text-(--color-fg)'
                    : 'border-(--color-border-strong) text-(--color-fg-muted) hover:text-(--color-fg)',
                ].join(' ')}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function ToolsSection() {
  return (
    <div>
      <SectionHeader title="Tools & Updates" />
      <ToolManager />
    </div>
  )
}

function NotificationsSection() {
  return (
    <div>
      <SectionHeader title="Notifications" />
      <NotificationPrefsPanel />
    </div>
  )
}

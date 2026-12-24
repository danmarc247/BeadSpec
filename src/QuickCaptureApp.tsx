import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { emitTo, listen } from '@tauri-apps/api/event'
import { load } from '@tauri-apps/plugin-store'
import { commands, unwrap } from './ipc'
import { contextLabels, describeSaveProblem, useIssueForm } from './hooks/useIssueForm'
import { ACTIVE_PROJECT_EVENT } from './hooks/useProject'
import type { ActiveProjectChangedPayload } from './hooks/useProject'
import { useSimilarIssues } from './hooks/useSimilarIssues'
import { SimilarIssues } from './components/new-issue/SimilarIssues'
import { Button } from './components/ui/Button'
import { Icon } from './components/ui/Icon'
import { TextInput } from './components/ui/Field'
import { projectBaseName, projectOriginTag } from './lib/projectPath'
import { EMPTY_DRAFT } from './stores/newIssue'
import { setQuickCaptureTitle, useQuickCaptureTitle } from './stores/quickCaptureTitle'
import { DEFAULT_SETTINGS, type AppSettings } from './stores/settingsStore'
import { isGitContextLabel, readPersistedModuleSettings } from './stores/moduleSettings'
import { useThemeEffect } from './lib/theme'
import { OPEN_ISSUE_EVENT, type OpenIssuePayload } from './lib/quickCapture'
import './index.css'

/** The window is small and its size is fixed. */
const MAX_SIMILAR = 3

export default function QuickCaptureApp() {
  const [theme, setTheme] = useState<AppSettings['theme']>(DEFAULT_SETTINGS.theme)
  const title = useQuickCaptureTitle(state => state.title)
  const [chips, setChips] = useState<string[]>([])
  const [projectPath, setProjectPath] = useState<string | null>(null)
  const [hasBeads, setHasBeads] = useState(true)
  // Another window owns this setting, so it is read again whenever this one is shown.
  const [gitViews, setGitViews] = useState(() => readPersistedModuleSettings().enableGitCodeViews)
  const [loadingProject, setLoadingProject] = useState(true)
  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const loadSeqRef = useRef(0)
  const appWindow = useMemo(() => getCurrentWindow(), [])

  useThemeEffect(theme)

  useEffect(() => {
    let cancelled = false

    load('settings.json', { defaults: {}, autoSave: false })
      .then(store => store.get<Partial<AppSettings>>('settings'))
      .then(settings => {
        if (!cancelled) setTheme(settings?.theme ?? DEFAULT_SETTINGS.theme)
      })
      .catch(() => {
        if (!cancelled) setTheme(DEFAULT_SETTINGS.theme)
      })

    return () => { cancelled = true }
  }, [])

  const loadActiveProject = useCallback(async (pathOverride?: string | null) => {
    const seq = ++loadSeqRef.current
    try {
      let path = pathOverride
      if (path === undefined) {
        const store = await load('app.json')
        path = await store.get<string>('last-active-project') ?? null
      }
      if (seq !== loadSeqRef.current) return
      setProjectPath(path)
      if (path) {
        const [ctx, beads] = await Promise.all([
          unwrap(commands.getWorkspaceContext(path)),
          unwrap(commands.detectProjectCapabilities(path)).then(found => found.has_beads, () => true),
        ])
        if (seq !== loadSeqRef.current) return
        setChips(contextLabels(ctx))
        setHasBeads(beads)
      } else {
        setChips([])
      }
    } catch {
      if (seq !== loadSeqRef.current) return
      setProjectPath(null)
      setChips([])
    } finally {
      if (seq === loadSeqRef.current) setLoadingProject(false)
    }
  }, [])

  // Load on mount and keep in sync when main window changes the active project
  useEffect(() => {
    void loadActiveProject()
    const unlisten = listen<ActiveProjectChangedPayload>(
      ACTIVE_PROJECT_EVENT,
      (e) => { void loadActiveProject(e.payload.path) },
    )
    return () => { void unlisten.then(fn => fn()).catch(() => {}) }
  }, [loadActiveProject])

  // Auto-focus input when window becomes visible
  useEffect(() => {
    let focusTimer: ReturnType<typeof setTimeout> | undefined
    const focusInput = () => {
      clearTimeout(focusTimer)
      focusTimer = setTimeout(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      }, 50)
    }
    // Focus immediately on mount (window was just shown)
    focusInput()

    // Also listen for future window focus events
    const unlisten = appWindow.onFocusChanged(({ payload: focused }) => {
      if (!focused) return
      setGitViews(readPersistedModuleSettings().enableGitCodeViews)
      focusInput()
    })
    return () => {
      clearTimeout(focusTimer)
      void unlisten.then(fn => fn()).catch(() => {})
    }
  }, [appWindow])

  const form = useIssueForm(hasBeads ? projectPath : null, { ...EMPTY_DRAFT, title, labels: chips })

  const similar = useSimilarIssues(hasBeads ? projectPath : null, title)

  // The text stays, so that a slip on Escape costs nothing.
  const hide = useCallback(() => {
    appWindow.hide().catch(e => console.error('[QuickCapture] hide failed:', e))
  }, [appWindow])

  // Blur-to-close: hide when window loses focus
  useEffect(() => {
    const unlisten = appWindow.onFocusChanged(({ payload: focused }) => {
      if (!focused) appWindow.hide().catch(() => {})
    })
    return () => { void unlisten.then(fn => fn()).catch(() => {}) }
  }, [appWindow])

  const handleSubmit = async () => {
    const id = await form.submit()
    if (id === null) return inputRef.current?.focus()
    setQuickCaptureTitle('')
    form.reset()
    // Only a message in the main window; the issue is there already.
    emitTo('main', 'quick-capture://issue-created', { id }).catch(e => console.error('[QuickCapture] notify failed:', e))
    hide()
  }

  const openInMainWindow = async (id: string) => {
    try {
      await unwrap(commands.showMainWindow())
      await emitTo('main', OPEN_ISSUE_EVENT, { id, project: projectPath } satisfies OpenIssuePayload)
      hide()
    } catch (e) {
      console.error('[QuickCapture] open failed:', e)
    }
  }

  // Escape closes the window wherever the focus is.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.key !== 'Escape') return
      e.preventDefault()
      hide()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [hide])

  const submitOnEnter = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.key !== 'Enter' || e.shiftKey) return
    e.preventDefault()
    void handleSubmit()
  }

  // The labels are still added: they tell developers where the issue came from.
  const shownChips = gitViews ? chips : chips.filter(chip => !isGitContextLabel(chip))

  const removeChip = (chip: string) => {
    setChips(cs => cs.filter(c => c !== chip))
  }

  const origin = projectPath && projectOriginTag(projectPath)

  return (
    <div
      ref={containerRef}
      className="flex flex-col gap-0 bg-(--color-surface) border border-(--color-border) rounded-xl h-full overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-(--color-border)">
        <span className="min-w-0 truncate text-sm font-semibold text-(--color-fg)">
          Quick Capture{projectPath && <span className="font-normal text-(--color-fg-subtle)"> in {projectBaseName(projectPath)}{origin && ` (${origin})`}</span>}
        </span>
        <Button
          variant="ghost"
          size="xs"
          onClick={hide}
          aria-label="Close"
          className="h-auto border-0 p-0.5 text-(--color-fg-subtle) hover:text-(--color-fg-muted)"
          tabIndex={-1}
        >
          <Icon name="X" size="sm" />
        </Button>
      </div>

      {/* Body */}
      {loadingProject ? (
        <div className="flex flex-col flex-1 items-center justify-center px-5 py-4">
          <span className="text-(--color-fg-subtle) text-sm">Loading…</span>
        </div>
      ) : !projectPath ? (
        <div className="flex flex-col flex-1 items-center justify-center gap-1.5 px-5 py-4 text-center">
          <span className="text-(--color-fg-muted) text-sm font-medium">No active project</span>
          <span className="text-(--color-fg-subtle) text-xs">Open a project in BeadSpec+ to use Quick Capture.</span>
        </div>
      ) : !hasBeads ? (
        <div className="flex flex-col flex-1 items-center justify-center gap-1.5 px-5 py-4 text-center">
          <span className="text-(--color-fg-muted) text-sm font-medium">This project has no Beads</span>
          <span className="text-(--color-fg-subtle) text-xs">Quick Capture can only add issues to a project with Beads.</span>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
          {/* Title input */}
          <div className="flex flex-col gap-1">
            <TextInput
              ref={inputRef}
              value={title}
              invalid={form.titleError !== null}
              onChange={e => setQuickCaptureTitle(e.target.value)}
              onKeyDown={submitOnEnter}
              placeholder="Issue title…"
              aria-label="Title"
              aria-describedby={form.titleError ? 'title-error' : undefined}
              className="h-10 px-3"
              autoComplete="off"
              spellCheck={false}
            />
            {form.titleError && (
              <span id="title-error" role="alert" className="text-xs text-(--color-danger-fg)">{form.titleError}</span>
            )}
          </div>

          <SimilarIssues issues={similar.slice(0, MAX_SIMILAR)} onOpen={id => void openInMainWindow(id)} />

          {/* Label chips */}
          {shownChips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {shownChips.map(chip => (
                <span
                  key={chip}
                  className="flex items-center gap-1 bg-(--color-surface-hi) text-(--color-fg-muted) text-xs px-2 py-0.5 rounded-full border border-(--color-border-strong)"
                >
                  {chip}
                  <Button
                    variant="ghost"
                    size="xs"
                    type="button"
                    aria-label={`Remove ${chip}`}
                    onClick={() => removeChip(chip)}
                    className="h-auto border-0 px-0 text-(--color-fg-subtle) hover:text-(--color-fg)"
                    tabIndex={-1}
                  >
                    <Icon name="X" size="sm" />
                  </Button>
                </span>
              ))}
            </div>
          )}

          {/* Submit error */}
          {form.failure && (
            <div role="alert" className="max-h-16 overflow-y-auto rounded-md border border-(--color-danger)/40 bg-(--color-danger-subtle) px-3 py-2 text-xs break-words text-(--color-danger-fg)">
              {describeSaveProblem(form.failure)}
            </div>
          )}
        </div>
      )}

      {/* Footer / actions */}
      <div className="flex items-center justify-between px-5 py-3 border-t border-(--color-border)">
        <span className="text-(--color-fg-subtle) text-xs">
          <kbd className="font-sans">Esc</kbd> closes, your text is kept
        </span>
        {projectPath && hasBeads && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => void handleSubmit()}
            loading={form.saving}
          >
            Create issue
          </Button>
        )}
      </div>
    </div>
  )
}

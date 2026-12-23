import { useModules } from '../../../hooks/useModules'
import { TASK_SOURCES, taskSourceNote } from '../../../lib/taskSources'
import type { TopicId } from '../../../lib/help'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { HelpLink } from '../../help/HelpLink'
import { Choice } from '../../ui/Choice'
import { Icon, type IconName } from '../../ui/Icon'
import { Switch } from '../../ui/Switch'
import { StepPage } from '../StepPage'
import { useSetup } from '../setupContext'

export function PartsStep() {
  const { role } = useSetup()
  const { openspec, setOpenSpec } = useModules()
  const { enableGasCity, setEnableGasCity, enableGitCodeViews, setEnableGitCodeViews, upstreamTracker, setUpstreamTracker } = useModuleSettingsStore()
  const manager = role === 'manager'

  return (
    <StepPage
      title={manager ? 'What do you want to see?' : 'What do you want to use?'}
      lead="Each part has its own page. Switching one off only hides it: no data is lost, and Settings brings it back."
    >
      <div className="flex flex-col gap-6">
        <ul className="divide-y divide-(--color-border) rounded-xl bg-(--color-surface) px-5 py-1">
          <Part icon="FileText" topic="openspec.what" name={manager ? 'Plans' : 'OpenSpec'} checked={openspec} onChange={setOpenSpec}
            text={manager ? 'What was agreed before the work started, and how far each plan is.' : 'Written plans and requirements next to the work that follows from them.'} />
          <Part icon="Building2" topic="gas-city.what" name={manager ? 'Agent teams' : 'Gas City'} checked={enableGasCity} onChange={setEnableGasCity}
            text={manager ? 'What AI workers are doing, and which of them need an answer.' : 'Teams of coding agents: who works on what, and who is stuck.'} />
          {!manager && (
            <Part icon="GitBranch" name="Git and code" checked={enableGitCodeViews} onChange={setEnableGitCodeViews}
              text="Commits, pull requests and the code behind each issue." />
          )}
        </ul>
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="text-sm font-medium">Does your team track work anywhere else?</h2>
            <p role="status" className="mt-1 text-sm text-(--color-fg-muted)">{taskSourceNote(upstreamTracker)}</p>
          </div>
          <div role="radiogroup" aria-label="Task source" className="flex flex-wrap gap-2">
            {TASK_SOURCES.map(({ value, label }) => (
              <Choice key={value} name="setup-task-source" value={value} checked={upstreamTracker === value} mark={false} onChoose={() => setUpstreamTracker(value)} className="rounded-md px-3.5 py-2">
                {label}
              </Choice>
            ))}
          </div>
        </section>
      </div>
    </StepPage>
  )
}

function Part({ icon, name, text, topic, checked, onChange }: { icon: IconName; name: string; text: string; topic?: TopicId; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <li className="flex items-center gap-3.5 py-3.5">
      <Icon name={icon} size="lg" className="shrink-0 text-(--color-fg-muted)" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{name}</p>
        <p className="text-sm text-(--color-fg-muted)">{text}{topic && <>{' '}<HelpLink topic={topic} text="More" label={`More about ${name}`} /></>}</p>
      </div>
      <Switch label={name} checked={checked} onChange={onChange} />
    </li>
  )
}

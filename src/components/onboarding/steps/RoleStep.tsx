import { useState, type ReactNode } from 'react'
import { cn } from '../../../lib/cn'
import { useModules } from '../../../hooks/useModules'
import { useModuleSettingsStore, type WorkspaceRole } from '../../../stores/moduleSettings'
import { rememberRole, useOnboarding } from '../../../stores/onboarding'
import { Choice, RadioMark } from '../../ui/Choice'
import { Icon } from '../../ui/Icon'
import { StepPage } from '../StepPage'
import { useSetup } from '../setupContext'

const ROLES: ReadonlyArray<{ role: WorkspaceRole; title: string; text: string; who: string; picture: ReactNode }> = [
  {
    role: 'manager', title: 'I plan and follow progress', who: 'For project managers',
    text: 'See how far plans are, what is stuck and which decisions wait for you.', picture: <PlansPicture />,
  },
  {
    role: 'developer', title: 'I write code', who: 'For developers',
    text: 'Pick up ready work, read the plan behind it and see the code it touches.', picture: <WorkPicture />,
  },
]

export function RoleStep() {
  const { next } = useSetup()
  const { applyRole } = useModules()
  const role = useOnboarding(state => state.role)
  const [missing, setMissing] = useState(false)

  const choose = (chosen: WorkspaceRole) => {
    setMissing(false)
    // The parts chosen on a later page stay when the same role is chosen again.
    if (role === null || useModuleSettingsStore.getState().role !== chosen) applyRole(chosen)
    rememberRole(chosen)
  }

  return (
    <StepPage
      title="How will you use BeadSpec+?"
      lead="This sets your first page and the wording of the app. You can change it in Settings at any time."
      context="Your choice adjusts default views and labels for your role. All views remain available and can be switched later."
      note={missing
        ? <span role="alert" className="text-sm text-(--color-fg)">Choose one to go on. You can change it later.</span>
        : 'No account needed. Your projects stay where they are.'}
      primary={{ label: 'Continue', onClick: () => { if (role) next(); else setMissing(true) } }}
    >
      <div role="radiogroup" aria-label="How will you use BeadSpec+?" className="@container">
        <div className="grid gap-3 @compact:grid-cols-2">
          {ROLES.map(option => (
            <Choice
              key={option.role}
              name="setup-role"
              value={option.role}
              checked={role === option.role}
              mark={false}
              onChoose={() => choose(option.role)}
              className={cn(
                'flex-col items-stretch gap-0 rounded-xl p-2.5',
                role === option.role && 'bg-(--color-surface-hi) ring-2 ring-(--color-accent)',
              )}
            >
              <span aria-hidden className="hidden h-36 rounded-md [@media(max-height:660px)]:h-30 bg-(--color-bg) p-3 @compact:block [@media(max-height:560px)]:hidden">{option.picture}</span>
              <span className="flex flex-1 gap-3 px-3 pt-4 pb-3">
                <span className="flex-1">
                  <span className="block text-lg font-medium">{option.title}</span>
                  <span className="mt-1 block text-sm text-pretty text-(--color-fg-muted)">{option.text}</span>
                  <span className="mt-3 block text-xs text-(--color-fg-subtle)">{option.who}</span>
                </span>
                <span className="mt-0.5"><RadioMark checked={role === option.role} /></span>
              </span>
            </Choice>
          ))}
        </div>
      </div>
    </StepPage>
  )
}

/** Finished and active share of a few plans, in percent. */
const PLANS = [{ width: 'flex-[1.5]', done: 60, active: 31 }, { width: 'flex-1', done: 24, active: 15 }, { width: 'flex-1', done: 60, active: 14 }, { width: 'flex-[0.7]', done: 40, active: 0 }, { width: 'flex-[0.7]', done: 100, active: 0 }]

function PlansPicture() {
  return (
    <span className="flex h-full gap-2 px-1">
      {PLANS.map(({ width, done, active }, i) => (
        <span key={i} className={cn('flex flex-col justify-end overflow-hidden rounded-sm bg-(--color-chart-rest)', width)}>
          <span className="block bg-(--color-chart-active)/60" style={{ height: `${active}%` }} />
          <span className="block bg-(--color-chart-done)/60" style={{ height: `${done}%` }} />
        </span>
      ))}
    </span>
  )
}

const WORK = [{ title: 'Reject overlapping bookings', priority: 'P0' }, { title: 'Search for free berths', priority: 'P1' }, { title: 'Renew the signing key', priority: 'P1' }, { title: 'Remember vessel names', priority: 'P2' }]

function WorkPicture() {
  return (
    <span className="flex h-full flex-col justify-between">
      {WORK.map(({ title, priority }, i) => (
        <span key={title} className={cn('flex items-center gap-2 rounded-sm px-2 py-1.5 text-xs [@media(max-height:660px)]:py-0.5', i === 0 ? 'bg-(--color-accent-subtle) text-(--color-fg)' : 'text-(--color-fg-muted)')}>
          <Icon name={i === 0 ? 'CircleDot' : 'Circle'} size="sm" className={cn('shrink-0', i === 0 && 'text-(--color-info)')} />
          <span className="min-w-0 flex-1 truncate">{title}</span>
          <span className={cn('font-medium', i === 0 && 'text-(--color-danger-fg)')}>{priority}</span>
        </span>
      ))}
    </span>
  )
}

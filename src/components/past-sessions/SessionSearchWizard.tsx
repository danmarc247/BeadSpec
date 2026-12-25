import { useState, type ReactNode } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useActiveProject } from '../../hooks/useProject'
import { useCassStatus } from '../../hooks/useSessionSearch'
import { CASS_LICENCE, CASS_SITE, INSTALL, systemOf } from '../../lib/sessions/cass'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { useSessionSearchStore } from '../../stores/sessionSearch'
import { FactList } from '../explainer/parts'
import { Flow, FlowLine } from '../explainer/Flow'
import { placeOf } from '../setup/place'
import { SetupCommand } from '../setup/SetupPage'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field, TextInput } from '../ui/Field'
import { Icon, type IconName } from '../ui/Icon'
import { BuildIndex, LookAgain, whereOf } from './parts'

const STEPS = ['what', 'use', 'reads', 'licence', 'install', 'index', 'try'] as const
type Step = (typeof STEPS)[number]
const TITLES: Record<Step, string> = {
  what: 'Search past sessions', use: 'When it helps', reads: 'What CASS reads', licence: 'The licence of CASS',
  install: 'Install CASS', index: 'Build the index', try: 'Try a search',
}

/** Explains CASS and sets the search up. CASS is not called before its licence was confirmed. */
export function SessionSearchWizard() {
  const { wizard, setWizard } = useSessionSearchStore()
  return (
    <Dialog.Root open={wizard} onOpenChange={setWizard}>
      {wizard && <Steps close={() => setWizard(false)} />}
    </Dialog.Root>
  )
}

function Steps({ close }: { close: () => void }) {
  const project = useActiveProject()
  const { enabled, acceptLicence } = useSessionSearchStore()
  const [step, setStep] = useState<Step>('what')
  const [agreed, setAgreed] = useState(enabled)
  const [text, setText] = useState('')
  const setState = useSetAppState()
  const { data } = useCassStatus(project)
  const at = STEPS.indexOf(step)
  const isReady = data !== undefined && data.index !== 'missing'

  const canContinue = step === 'install' ? data !== undefined : step === 'index' ? isReady : step === 'licence' ? agreed : true
  function next() {
    if (step === 'licence') acceptLicence()
    setStep(STEPS[at + 1])
  }
  function search() {
    setState({ view: 'past-sessions', sessions: text.trim() ? { text: text.trim() } : undefined })
    close()
  }

  return (
    <Dialog.Content size="wide" data-tour="sessions-wizard" aria-describedby={undefined}>
      <Dialog.Header>{TITLES[step]}</Dialog.Header>
      <Dialog.Body key={step} className="@container space-y-4">
        <p className="text-xs">Step {at + 1} of {STEPS.length}</p>
        {step === 'what' && <What />}
        {step === 'use' && <Use />}
        {step === 'reads' && <Reads where={whereOf(project)} />}
        {step === 'licence' && <Licence where={whereOf(project)} agreed={agreed} onAgree={setAgreed} />}
        {step === 'install' && <Install project={project} />}
        {step === 'index' && (data && isReady
          ? <Done>CASS has an index. {data.index === 'old' ? 'Newer sessions may be missing. Past sessions has a button to read them.' : 'Nothing has to be done here.'}</Done>
          : <BuildIndex project={project} />)}
        {step === 'try' && (
          <form id="try-sessions" onSubmit={event => { event.preventDefault(); search() }} className="space-y-4">
            <p>The search is in the tab Past sessions. At first it shows sessions of the open project. An issue and a plan have a section Past sessions with the sessions that name them.</p>
            <Field id="try-sessions-text" label="Search for" helper="For example the ID of an issue, an error message or the name of a file.">
              <TextInput id="try-sessions-text" value={text} maxLength={500} onChange={event => setText(event.target.value)} />
            </Field>
            <GasCityNote />
          </form>
        )}
      </Dialog.Body>
      <Dialog.Footer>
        {at > 0 && <Button variant="ghost" className="mr-auto" onClick={() => setStep(STEPS[at - 1])}>Back</Button>}
        <Button onClick={close}>{enabled ? 'Close' : 'Do not use it'}</Button>
        {step === 'try'
          ? <Button key="open" variant="primary" type="submit" form="try-sessions">Open Past sessions</Button>
          : <Button key="next" variant="primary" disabled={!canContinue} onClick={next}>{step === 'licence' && !enabled ? 'Switch on the search' : 'Continue'}</Button>}
      </Dialog.Footer>
    </Dialog.Content>
  )
}

function Part({ icon, name, children }: { icon: IconName; name: string; children: string }) {
  return (
    <div className="min-w-0 rounded-md border border-(--color-border-strong) bg-(--color-bg) p-3">
      <p className="flex items-center gap-1.5 text-sm font-medium text-(--color-fg)"><Icon name={icon} size="sm" className="shrink-0" />{name}</p>
      <p className="mt-1 text-xs text-(--color-fg-muted)">{children}</p>
    </div>
  )
}

function What() {
  const developer = useModuleSettingsStore(s => s.role === 'developer')
  return (
    <>
      <p>
        Each coding agent keeps a history of its sessions: what it was asked, what it answered and what it did.
        CASS is a separate program that searches the histories of all these agents. Its name stands for Coding Agent Session Search.
      </p>
      <Flow>
        <div className="grid items-center gap-2 @sm:grid-cols-[1fr_3rem_1fr_3rem_1fr]">
          <Part icon="Bot" name="Histories">One per agent, such as Claude Code, Codex or Cursor</Part>
          <FlowLine step={0} className="@sm:flow-right" />
          <Part icon="Database" name="Index of CASS">Built from all histories, on the same computer</Part>
          <FlowLine step={1} className="@sm:flow-right" />
          <Part icon="TextSearch" name="Search">In BeadSpec+, or directly in CASS</Part>
        </div>
      </Flow>
      <p>It adds something that the other tools do not keep:</p>
      <FactList facts={[
        { name: 'Beads', text: 'The work, who does it and what it waits for' },
        { name: 'OpenSpec', text: 'What was agreed' },
        ...(developer ? [{ name: 'GitNexus', text: 'How the code is connected' }] : []),
        { name: 'CASS', text: 'What was said and tried on the way' },
      ]} />
      <Button variant="link" className="text-sm" trailingIcon={<Icon name="ExternalLink" size="sm" />} onClick={() => void openUrl(CASS_SITE)}>Website of CASS</Button>
    </>
  )
}

function Use() {
  return (
    <>
      <p>
        <strong className="font-medium text-(--color-fg)">Example:</strong> The harbour office asks why two reservations may touch.
        The issue only says that they may. A search for “touching reservations” finds the session in which an agent tried the stricter rule,
        and the answer that ferries arrive in the minute in which another boat leaves.
      </p>
      <ul className="list-disc space-y-1 pl-5">
        <li>Find out how a similar problem was solved earlier.</li>
        <li>See what an agent tried before its work stopped.</li>
        <li>Go from an issue or a plan to the sessions that name it, and from a session back to the issues it names.</li>
      </ul>
      <p>It is optional. With one agent and a short history, the history of the agent itself is usually enough.</p>
    </>
  )
}

function Reads({ where }: { where: string }) {
  const developer = useModuleSettingsStore(s => s.role === 'developer')
  return (
    <FactList facts={[
      { name: 'All projects', text: `CASS reads the sessions of all agents it supports ${where}. This includes projects that are not in BeadSpec+.` },
      {
        name: 'Private texts and secrets',
        text: 'Sessions can contain everything that was typed, pasted or printed in them, such as names, customer data, passwords and keys. CASS normally replaces secrets of known kinds in its index. Other secrets stay readable there, and all of them in the original sessions and in the copies that CASS keeps.',
      },
      {
        name: 'Place of the index',
        text: <>In a folder of CASS {where}{developer && <>, on Linux <code className="font-mono text-xs">~/.local/share/coding-agent-search</code></>}. The search works without the internet.</>,
      },
      { name: 'BeadSpec+', text: 'Shows what CASS finds. It does not store texts of sessions, does not write them to its log, and does not offer them to coding agents.' },
    ]} />
  )
}

function Licence({ where, agreed, onAgree }: { where: string; agreed: boolean; onAgree: (agreed: boolean) => void }) {
  return (
    <>
      <p>
        CASS has the MIT licence with an added restriction: <strong className="font-medium text-(--color-fg)">OpenAI, Anthropic, their affiliates and everyone
        acting for them have no right to use it.</strong> This includes employees, contractors and service providers. Giving them access to CASS also breaks the licence.
      </p>
      <p>
        The licence does not say whether it covers a coding agent of these companies, such as Claude Code or Codex, that runs CASS for you.
        BeadSpec+ cannot answer this. If your organisation has rules for licences, ask there first.
      </p>
      <Button variant="link" className="text-sm" trailingIcon={<Icon name="ExternalLink" size="sm" />} onClick={() => void openUrl(CASS_LICENCE)}>Read the licence</Button>
      <label className="flex items-start gap-2.5 rounded-lg bg-(--color-surface) p-3 text-sm text-(--color-fg)">
        <input type="checkbox" checked={agreed} onChange={event => onAgree(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-(--color-accent)" />
        I have read the licence, and it allows my use.
      </label>
      <p>The search was tested only with a simulated CASS. The real program has not been run, so some parts may work differently.</p>
      <p>After this step, BeadSpec+ looks for CASS {where}. It does not download or install it.</p>
    </>
  )
}

function Install({ project }: { project: string | null }) {
  const { data, error: problem, isFetching } = useCassStatus(project)
  if (!project) return <p>Open a project first. BeadSpec+ looks for CASS where the project is.</p>
  if (data) return <Done>CASS{data.version && ` ${data.version}`} was found {whereOf(project)}.</Done>
  const place = placeOf(project)
  return (
    <>
      <p>
        BeadSpec+ does not install CASS. These are the commands of its makers. Run one of them in a terminal {place.where}, and then choose Look again.
      </p>
      {INSTALL[systemOf(place)].map(({ name, command, note }) => (
        <div key={name} className="space-y-1.5">
          <h3 className="text-sm font-medium text-(--color-fg)">{name}</h3>
          <SetupCommand command={command} />
          {note && <p className="text-xs">{note}</p>}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <LookAgain project={project} />
        <span role="status">
          {isFetching ? 'Looking for CASS…' : problem?.kind === 'not_installed' ? `CASS was not found ${place.where}.` : problem && `CASS was found, but it does not work: ${problem.message}`}
        </span>
      </div>
    </>
  )
}

function Done({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-start gap-2 text-(--color-fg)">
      <Icon name="CircleCheck" className="mt-0.5 shrink-0 text-(--color-success)" />
      <span>{children}</span>
    </p>
  )
}

/** The pack adds instructions only. BeadSpec+ does not add it to a city. */
function GasCityNote() {
  const gasCity = useModuleSettingsStore(s => s.enableGasCity)
  if (!gasCity) return null
  return (
    <details className="text-sm">
      <summary className="cursor-pointer">For Gas City agents</summary>
      <p className="mt-2">
        Gas City has a pack named “cass” in its registry. It gives the agents of a city instructions for searching with CASS, and does not contain CASS itself.
        The agents then run CASS on their own, so its licence matters there as well. BeadSpec+ does not add the pack.
      </p>
    </details>
  )
}

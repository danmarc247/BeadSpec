import { useId, useState, type ReactNode } from 'react'
import { HelpLink } from '../../help/HelpLink'
import { Field } from '../../ui/Field'
import { CityDialog, SELECT } from './CityDialog'

const TEMPLATES = {
  gascity: { label: 'Plan and build (gascity)', explains: 'One agent for the city, and roles in each project that plan, build and review. They come from the public gascity pack, which is downloaded.' },
  minimal: { label: 'One coding agent (minimal)', explains: 'One agent and nothing else. Agents, orders and packs can be added later.' },
  gastown: { label: 'A team of agents (gastown)', explains: 'Several agents with fixed roles that work without being asked, which costs more. The team comes from the public gastown pack, which is downloaded.' },
  empty: { label: 'Empty (empty)', explains: 'No agent and no coding tool. For people who write the settings themselves.' },
} as const
type Template = keyof typeof TEMPLATES

/** The coding tools whose sign-in gc can check. */
const PROVIDERS = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', antigravity: 'Antigravity', mimocode: 'MiMo Code', pi: 'Pi', zcode: 'ZCode' }

/** That it can also interrupt the other cities is a note of the command. */
export function StartsService() {
  return <p>This also installs and starts the background service, which all cities on the computer share.</p>
}

function Choice({ checked, onChange, label, children }: { checked: boolean; onChange: (on: boolean) => void; label: string; children: ReactNode }) {
  const id = useId()
  return (
    <div className="flex items-start gap-2">
      <input id={id} type="checkbox" className="mt-1" aria-describedby={`${id}-helper`} checked={checked} onChange={event => onChange(event.target.checked)} />
      <div className="min-w-0">
        <label htmlFor={id} className="font-medium">{label}</label>
        <p id={`${id}-helper`} className="text-xs text-(--color-fg-muted)">{children}</p>
      </div>
    </div>
  )
}

interface Props { project: string | null; onClose: () => void; onDone: (address: string) => void }

/** `gc init` as a form. Files that are already in the folder are always kept. */
export function CreateCity(props: Props) {
  const id = useId()
  const [template, setTemplate] = useState<Template>('gascity')
  const [provider, setProvider] = useState('claude')
  const [starts, setStarts] = useState(true)
  const [checks, setChecks] = useState(true)
  const hasAgents = template !== 'empty'
  const on = (value: boolean) => (value ? 'true' : '')
  return (
    <CityDialog
      {...props} title="Create a city" command="init"
      about={<p>A city is a folder with the settings of a team of agents. Projects are added to it afterwards, as rigs.</p>}
      folderHelper="A folder of its own, outside your projects. It is created if it does not exist. Files that are already in it are kept."
      flags={{
        template, 'default-provider': hasAgents ? provider : '', 'preserve-existing': 'true',
        'no-start': on(!starts), 'skip-provider-readiness': on(hasAgents && !checks),
      }}
      intro={(
        <div className="space-y-2">
          <p>Gas City creates the folder with its settings. Files that are already there are kept.</p>
          {starts ? (
            <>
              <StartsService />
              {hasAgents && <p>The agents use your account with the coding tool and can cost money while they work. Unless you change it, they run commands without asking. <HelpLink topic="gas-city.sandbox" text="What agents may do" /></p>}
            </>
          ) : <p>The city does not start and is not on the list yet. Use <strong>Add an existing city</strong> when it should start.</p>}
        </div>
      )}
    >
      <Field id={`${id}-template`} label="Start with" helper={TEMPLATES[template].explains}>
        <select id={`${id}-template`} aria-describedby={`${id}-template-helper`} className={SELECT} value={template} onChange={event => setTemplate(event.target.value as Template)}>
          {Object.entries(TEMPLATES).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </Field>
      {hasAgents && (
        <>
          <Field id={`${id}-provider`} label="Coding tool" helper="It has to be installed and signed in on that computer. Others can be added later in Health, under Providers.">
            <select id={`${id}-provider`} aria-describedby={`${id}-provider-helper`} className={SELECT} value={provider} onChange={event => setProvider(event.target.value)}>
              {Object.entries(PROVIDERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
          <Choice checked={checks} onChange={setChecks} label="Check the sign-in first">Gas City stops if the tool is missing or not signed in. Turn this off if the tool uses an API key, which the check does not accept.</Choice>
        </>
      )}
      <Choice checked={starts} onChange={setStarts} label="Start the city now">It then also starts together with the computer.</Choice>
    </CityDialog>
  )
}

/** `gc register`: puts the folder of a city on the list and starts it. */
export function AddCity(props: Props) {
  return (
    <CityDialog
      {...props} title="Add an existing city" command="register"
      about={<p>For the folder of a city that was copied here, taken off the list or created without a start.</p>}
      folderHelper="The folder with the file city.toml"
      intro={(
        <div className="space-y-2">
          <p>Gas City puts the city on its list and starts it. Its agents take waiting work without asking again. They use your accounts and can cost money.</p>
          <StartsService />
        </div>
      )}
    />
  )
}

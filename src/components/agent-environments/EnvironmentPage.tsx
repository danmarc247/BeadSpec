import { useState, type ReactNode } from 'react'
import type { AgentAppFinding, AgentAppsReport } from '../../bindings'
import { useActiveProject } from '../../hooks/useProject'
import { CHECKED_ON } from '../../lib/agentEnvironments/facts'
import { openAction, projectPrompt } from '../../lib/agentEnvironments/open'
import type { Environment, Product } from '../../lib/agentEnvironments/types'
import { openSettingsPage } from '../settings/SettingsDialog'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Skeleton } from '../ui/Skeleton'
import { AddOns } from './AddOns'
import { EnvironmentSwitch } from './EnvironmentSwitch'
import { PromptPreview } from './PromptPreview'
import { ExternalLink, SupportTable } from './SupportTable'
import { useAgentApps, useEnvironmentSwitches, useGithubRepository, useOpenIn } from './useEnvironments'

const MCP_GUIDE = 'https://boardthatpowder.github.io/BeadSpec/guide/mcp-server'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-sm font-semibold text-(--color-fg)">{title}</h4>
      {children}
    </section>
  )
}

function List({ items }: { items: readonly string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-(--color-fg-muted)">
      {items.map(item => <li key={item}>{item}</li>)}
    </ul>
  )
}

/** Everything about one environment. */
export function EnvironmentPage({ environment }: { environment: Environment }) {
  const [app, setApp] = useState(environment.products[0].app)
  const product = environment.products.find(product => product.app === app) ?? environment.products[0]
  const project = useActiveProject()
  const isOn = useEnvironmentSwitches().on.includes(environment.id)
  const look = useAgentApps(environment, project, isOn)

  return (
    <article className="flex max-w-3xl flex-col gap-6" data-testid={`environment-${environment.id}`}>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-xl font-semibold text-(--color-fg)">{environment.name}</h3>
          <EnvironmentSwitch environment={environment} label="I use this" />
        </div>
        <p className="text-sm text-(--color-fg)">{environment.summary}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-(--color-fg-subtle)">
          <span>{environment.platforms}. Licence: {environment.license}.</span>
          <span><ExternalLink label="Website and download" url={environment.homepage} /></span>
        </div>
      </header>

      {environment.products.length > 1 && (
        <div role="group" aria-label={`Which ${environment.name} do you use?`} className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-(--color-fg)">Which {environment.name} do you use?</span>
          {environment.products.map(({ app: other, name }) => (
            <Button key={other} size="md" aria-pressed={other === app} onClick={() => setApp(other)}>
              {name}
            </Button>
          ))}
        </div>
      )}

      <Section title="How it works">
        <p className="text-sm text-(--color-fg-muted)">{environment.connection}</p>
      </Section>

      <Section title="Is it here?">
        <Findings look={look} isOn={isOn} environment={environment} />
      </Section>

      <Section title="Set it up">
        <Steps product={product} mcpProgram={look.data?.mcp_program ?? null} />
      </Section>

      <Section title="What works, and what does not">
        <p className="text-xs text-(--color-fg-muted)">
          Checked on {CHECKED_ON} for {product.name} {product.version}, by reading {environment.closedSource ? 'docs, because its source code is closed' : 'docs and source code'}. BeadSpec did not try it in a running copy.
          Newer versions can differ.
        </p>
        <SupportTable product={product} />
      </Section>

      <Section title="Tools and skills for your agents">
        <p className="text-sm text-(--color-fg-muted)">
          MCP servers and skills belong to the coding agent, not to {environment.name}. {environment.agentSetup}
        </p>
        <List items={environment.agentExceptions} />
        <div><Button onClick={() => openSettingsPage('agents')}>Set up coding agents</Button></div>
      </Section>

      <Section title="Good to know">
        <List items={environment.goodToKnow} />
      </Section>

      <Section title={`Open your work in ${environment.name}`}>
        <p className="text-sm text-(--color-fg-muted)">{environment.open}</p>
        {isOn
          ? project && <OpenProject product={product} project={project} />
          : <p className="text-xs text-(--color-fg-subtle)">Switch on “I use this” to see “Open in” here and next to each issue.</p>}
      </Section>

      <Section title="Add-ons by other people">
        <AddOns product={product} />
      </Section>
    </article>
  )
}

function OpenProject({ product, project }: { product: Product; project: string }) {
  const { open } = useOpenIn()
  const { data: repository = null, isLoading } = useGithubRepository(project, product.app === 't3code')
  const prompt = projectPrompt()
  const action = openAction(product, { project, prompt, repository })
  return (
    <div className="flex flex-col gap-2">
      <PromptPreview prompt={prompt} repository={product.app === 't3code' ? repository : null} />
      {action && (
        <div>
          <Button loading={isLoading} onClick={() => void open(action)}>
            {action.request.kind === 'draft' ? `Open a draft in ${product.name}` : `Open this project in ${product.name}`}
          </Button>
        </div>
      )}
    </div>
  )
}

function Steps({ product, mcpProgram }: { product: Product; mcpProgram: string | null }) {
  const { copy } = useOpenIn()
  const program = mcpProgram ?? 'beadspec-mcp'
  // The entry for OpenCode is JSON, where a Windows path needs its backslashes doubled.
  const fill = (text: string) =>
    text.replace('{beadspec-mcp}', () => (text.startsWith('{ ') ? JSON.stringify(program).slice(1, -1) : program))
  const usesProgram = product.setup.some(step => step.commands?.some(command => command.text.includes('{beadspec-mcp}')))
  return (
    <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm text-(--color-fg-muted) marker:text-(--color-fg-subtle)">
      {product.setup.map(step => (
        <li key={step.text}>
          {step.text}
          {step.commands?.map(({ where, text }) => (
            <div key={where} className="mt-1.5">
              <div className="text-xs text-(--color-fg-subtle)">{where}</div>
              <div className="flex items-start gap-1 rounded-md bg-(--color-surface-hi) py-1 pr-1 pl-2.5">
                <code className="min-w-0 flex-1 py-0.5 font-mono text-xs break-words text-(--color-fg)">{fill(text)}</code>
                <IconButton label={`Copy: ${where}`} onClick={() => void copy(fill(text), 'text')} className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-(--color-fg-subtle) hover:text-(--color-fg)">
                  <Icon name="Copy" size="sm" />
                </IconButton>
              </div>
            </div>
          ))}
        </li>
      ))}
      {usesProgram && !mcpProgram && (
        <li className="list-none text-xs">
          Replace beadspec-mcp with its full path. <ExternalLink label="Where to find it" url={MCP_GUIDE} />
        </li>
      )}
    </ol>
  )
}

const APP_NAMES: Partial<Record<AgentAppFinding['app'], string>> = {
  herdr_terminal: 'Herdr in the terminal',
  herdr_desktop: 'Herdr desktop app',
  herdr_core: 'herdr-core, which serves the desktop app',
}

function findingText(finding: AgentAppFinding, environment: Environment): string {
  const name = APP_NAMES[finding.app] ?? environment.name
  switch (finding.state) {
    case 'found':
      return `${name} ${finding.version ?? '(version not known)'}`
    case 'used_before':
      return `Only settings of ${name}. It was used here once.`
    case 'not_recognised':
      return finding.app === 'paradev'
        ? 'A folder of Paradev under its old name, Superset, or of Apache Superset, which is another program.'
        : `A program with this name that BeadSpec does not recognise as ${name}.`
  }
}

interface Look {
  data: AgentAppsReport | undefined
  error: unknown
  isFetching: boolean
  refetch: () => Promise<unknown>
}

function Findings({ look, isOn, environment }: { look: Look; isOn: boolean; environment: Environment }) {
  const { data: report, error, isFetching } = look
  const again = () => void look.refetch()
  if (!report && isFetching) return <Skeleton className="h-10 w-full rounded-md" />
  if (error) {
    return <ErrorState title={`Could not look for ${environment.name}`} description="BeadSpec could not search for its programs." details={String(error)} retry={again} />
  }
  return (
    <div className="flex flex-col gap-2 text-sm text-(--color-fg-muted)">
      {report?.places.map(place => (
        <div key={place.label}>
          <div className="text-xs text-(--color-fg-subtle)">{place.label}</div>
          {place.error && <p className="text-(--color-danger-fg)">{place.error}</p>}
          {!place.error && place.apps.length === 0 && <p className="text-(--color-fg)">Not found</p>}
          <ul>
            {place.apps.map(finding => (
              <li key={`${finding.app}:${finding.path}`} className="text-(--color-fg)">
                {findingText(finding, environment)}
                <code className="block font-mono text-xs break-all text-(--color-fg-subtle)">{finding.path}</code>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!report && !isOn && <p>BeadSpec has not looked for it. Looking does not start it, and changes nothing.</p>}
      <div>
        <Button size="md" loading={isFetching} leadingIcon={<Icon name="Search" size="sm" />} onClick={again}>
          {report ? 'Look again' : `Look for ${environment.name}`}
        </Button>
      </div>
    </div>
  )
}

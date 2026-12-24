import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import type { ChatAction, GitHubRepository, GitHubService } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { isWslProject } from '../../../lib/projectPath'
import { Notice } from '../../openspec/parts'
import { SetupStep } from '../../setup/SetupPage'
import { OpenPage } from '../../trackers/OpenPage'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Skeleton } from '../../ui/Skeleton'
import { ChatActionDialog } from '../chat/ChatAction'
import { chatKey } from '../chat/useChat'
import { useCity } from '../shared/cityContext'
import { CopyCommand } from '../shared/CopyCommand'
import { Panel } from '../shared/Panel'
import { GitHubRepositoryForm } from './GitHubRepositoryForm'

const RESTART: ChatAction = { kind: 'github', change: { kind: 'restart' } }
/** The services start and the App is created on another page, so the state is read again. */
const POLL_MS = 30_000

function ServiceState({ title, service }: { title: string; service: GitHubService | null }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>{title}</span>
      <Badge variant={service?.ready ? 'success' : 'muted'}>{service?.ready ? 'Running' : 'Not running'}</Badge>
      {service?.reason && <span className="min-w-0 text-xs [overflow-wrap:anywhere]">{service.reason}</span>}
    </li>
  )
}

/** The steps after the pack `github` was added: its services, the GitHub App and the repositories. */
export function GitHubSetup() {
  const { city } = useCity()
  const query = useQuery({
    queryKey: [...chatKey(city.path), 'github'],
    queryFn: () => unwrap(commands.inspectCityGithub(city.path)),
    refetchInterval: POLL_MS,
    retry: false,
  })
  const [open, setOpen] = useState<string | null>(null)
  const [asked, setAsked] = useState<'restart' | GitHubRepository | null>(null)
  const place = isWslProject(city.path) ? 'WSL' : 'This computer'
  const github = query.data
  const works = Boolean(github?.running && github.webhook?.ready && github.admin?.ready)
  const forgotten = asked && asked !== 'restart' ? asked : null

  return (
    <Panel title="Set up GitHub" icon="GitPullRequest" tour="github-setup">
      <div className="flex flex-col gap-5 p-4 text-sm">
        <p className="max-w-3xl text-(--color-fg-muted)">People mention an address such as @mayor in a comment on GitHub, and an agent of the city gets the request.</p>
        {query.isPending && <div role="status" aria-label="Reading the state of the GitHub pack"><Skeleton className="h-32 w-full" /></div>}
        {query.error && <p role="alert" className="text-(--color-danger-fg)">{errorMessage(query.error)}</p>}
        {github && (
          <ol className="flex flex-col gap-6">
            <SetupStep number={1} title="Start the services" done={works}>
              {github.missing.length > 0 && <p>The pack needs {github.missing.join(' and ')} on the computer of the city.</p>}
              {!github.running && <p>The city is off. Start it first.</p>}
              <ul className="flex flex-col gap-1">
                <ServiceState title="Receives events" service={github.webhook} />
                <ServiceState title="Setup page" service={github.admin} />
              </ul>
              <Button size="sm" disabled={!github.running} onClick={() => setAsked('restart')}>Restart the services…</Button>
            </SetupStep>
            <SetupStep number={2} title="Give the city a public address" done={!!github.webhook?.address}>
              {github.webhook?.address
                ? <CopyCommand className="w-full" label="GitHub sends events to this address" command={github.webhook.address} />
                : <p>GitHub cannot reach this city yet. The address comes from the platform that hosts Gas City. A city on your own computer has none, and BeadSpec+ does not open one.</p>}
            </SetupStep>
            <SetupStep number={3} title="Create the GitHub App">
              <p>The setup page of the pack leads to GitHub, where you confirm the App. Then install the App in your repositories. The pack stores its keys in .gc/services/github of the city.</p>
              <OpenPage size="sm" url={works ? github.page : null}>Open the setup page</OpenPage>
              <p>To use an App that exists already, run gc github import-app in a terminal. The command takes the webhook secret as an argument, which other programs on the computer can read, so BeadSpec+ does not run it.</p>
              {github.status && (
                <details className="w-full">
                  <summary className="cursor-pointer">State that the pack reports</summary>
                  <pre className="mt-2 max-h-60 overflow-auto rounded-sm border border-(--color-border) bg-(--color-bg) p-2 font-mono text-xs break-words whitespace-pre-wrap">{github.status}</pre>
                </details>
              )}
            </SetupStep>
            <SetupStep number={4} title="Connect repositories" done={github.repositories.length > 0}>
              {github.problem && <Notice tone="warning" role="status">{github.problem} Correct the file before you connect a repository.</Notice>}
              {github.repositories.length > 0 && (
                <ul aria-label="Connected repositories" className="w-full divide-y divide-(--color-border) rounded-lg border border-(--color-border)">
                  {github.repositories.map(repository => {
                    const isOpen = open === repository.name
                    return (
                      <li key={repository.name} className="flex flex-col gap-3 px-4 py-3">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                          <div className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
                            <p className="font-medium text-(--color-fg)">{repository.name}</p>
                            <p>{repository.agents.map(({ address, agent }) => `${address} goes to ${repository.rig}/${agent}`).join(', ') || 'No address yet'}</p>
                            <p>{repository.users.length > 0 ? `Work from ${repository.users.join(', ')}` : 'No people are allowed yet'}</p>
                          </div>
                          <Button size="sm" variant="ghost" aria-expanded={isOpen} aria-label={`Change ${repository.name}`} onClick={() => setOpen(isOpen ? null : repository.name)}>Change</Button>
                          <Button size="sm" variant="ghost" aria-label={`Disconnect ${repository.name}`} onClick={() => setAsked(repository)}>Disconnect…</Button>
                        </div>
                        {isOpen && <GitHubRepositoryForm github={github} repository={repository} place={place} onSaved={() => setOpen(null)} />}
                      </li>
                    )
                  })}
                </ul>
              )}
              {!github.problem && (github.agents.length === 0
                ? <p>The city has no agent in a rig. The pack only gives work to such agents.</p>
                : (
                  <details open={github.repositories.length === 0} className="w-full">
                    <summary className="cursor-pointer">Connect a repository</summary>
                    <div className="mt-4"><GitHubRepositoryForm github={github} place={place} /></div>
                  </details>
                ))}
            </SetupStep>
          </ol>
        )}
      </div>
      {asked === 'restart' && <ChatActionDialog action={RESTART} title="Restart the GitHub services" label="Restart" place={place} onClose={() => setAsked(null)} />}
      {forgotten && <ForgetDialog name={forgotten.name} place={place} onClose={() => setAsked(null)} />}
    </Panel>
  )
}

function ForgetDialog({ name, place, onClose }: { name: string; place: string; onClose: () => void }) {
  const [action] = useState<ChatAction>({ kind: 'github', change: { kind: 'forget', repository: name } })
  return (
    <ChatActionDialog action={action} title={`Disconnect ${name}?`} label="Disconnect" danger place={place} onClose={onClose}>
      <p>Agents no longer get comments from there. The GitHub App stays installed until you remove it at GitHub.</p>
    </ChatActionDialog>
  )
}

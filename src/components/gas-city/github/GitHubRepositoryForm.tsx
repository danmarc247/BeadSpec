import { useState, type FormEvent } from 'react'
import type { ChatAction, GitHubRepository, GitHubSetup } from '../../../bindings'
import { useActiveProject } from '../../../hooks/useProject'
import { useGithubRepository } from '../../agent-environments/useEnvironments'
import { Button } from '../../ui/Button'
import { ChatActionDialog } from '../chat/ChatAction'
import { ChatField, ChatSelect } from '../chat/fields'

const listOf = (value: string) => value.split(/[\s,]+/).map(name => name.replace(/^@/, '')).filter(Boolean)
const addressOf = (agent: string) => `@${agent.split('/').pop()}`

/** Connects a repository, or adds an address and changes the people of a connected one. */
export function GitHubRepositoryForm({ github, repository, place, onSaved }: {
  github: GitHubSetup; repository?: GitHubRepository; place: string; onSaved?: () => void
}) {
  const project = useGithubRepository(useActiveProject(), !repository).data
  const agents = repository && repository.agents.length > 1 ? github.agents.filter(agent => agent.startsWith(`${repository.rig}/`)) : github.agents
  const first = repository?.agents[0]
  const [enteredName, setName] = useState<string>()
  const known = github.repositories.some(({ name }) => name === project)
  const name = repository?.name ?? enteredName ?? (known ? '' : project ?? '')
  const [agent, setAgent] = useState(first ? `${repository.rig}/${first.agent}` : agents[0] ?? '')
  const [enteredAddress, setAddress] = useState<string | undefined>(first?.address)
  const address = enteredAddress ?? addressOf(agent)
  const [users, setUsers] = useState(repository?.users.join(', ') ?? '')
  const [installation, setInstallation] = useState(repository?.installation ?? '')
  const [isChecked, setIsChecked] = useState(false)
  const [action, setAction] = useState<ChatAction | null>(null)

  const logins = listOf(users)
  const errors = {
    name: /^[\w.-]+\/[\w.-]+$/.test(name.trim()) ? undefined : 'Enter the repository as owner/name.',
    address: /^@[\w-]+$/.test(address.trim()) ? undefined : 'Use @ and then letters, digits, - or _.',
    users: logins.length > 0 && logins.every(login => /^[a-z\d-]{1,39}$/i.test(login)) ? undefined : 'Enter one or more GitHub user names.',
    installation: /^\d*$/.test(installation.trim()) ? undefined : 'The installation ID is a number.',
  }
  const shown: Partial<typeof errors> = isChecked ? errors : {}

  function submit(event: FormEvent) {
    event.preventDefault()
    setIsChecked(true)
    if (Object.values(errors).some(Boolean)) return
    setAction({ kind: 'github', change: { kind: 'save', repository: name.trim(), users: logins, installation: installation.trim(), address: address.trim(), agent } })
  }

  return (
    <form onSubmit={submit} aria-label={repository ? `Change ${repository.name}` : 'Connect a repository'} className="flex w-full flex-col gap-4">
      <div className="grid items-start gap-4 @lg:grid-cols-2">
        {!repository && <ChatField label="Repository" value={name} onChange={setName} error={shown.name} helper="Such as owner/name." />}
        <ChatSelect label="Agent" value={agent} onChange={setAgent} options={agents} />
        <ChatField label="Address in comments" value={address} onChange={setAddress} error={shown.address} helper={repository ? 'Another address is added to the ones that exist.' : undefined} />
        <ChatField label="Who may give work" value={users} onChange={setUsers} error={shown.users} helper="GitHub user names, separated by commas. Comments of other people are ignored." />
        <ChatField label="Installation ID" value={installation} onChange={setInstallation} error={shown.installation} helper="Optional. The number at the end of the address of the installed App. With it, the pack also finds comments that it missed." />
      </div>
      <Button type="submit" className="self-start">{repository ? 'Save…' : 'Connect…'}</Button>
      {action && (
        <ChatActionDialog action={action} title={repository ? `Change ${repository.name}` : `Connect ${name.trim()}`} label={repository ? 'Save' : 'Connect'} place={place}
          onClose={isDone => { setAction(null); if (isDone) { setIsChecked(false); setName(''); onSaved?.() } }}>
          <p>Comments of these people can start agents, which uses paid tokens. The text of a comment goes to the agent.</p>
        </ChatActionDialog>
      )}
    </form>
  )
}

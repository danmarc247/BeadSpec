import { useQuery } from '@tanstack/react-query'
import { useSettings } from '../../contexts/SettingsContext'
import type { Environment, EnvironmentId } from '../../lib/agentEnvironments/types'
import { ENVIRONMENT_IDS } from '../../lib/agentEnvironments/types'
import { commands, findAgentApps, openInAgentApp } from '../../ipc'
import type { OpenAction } from '../../lib/agentEnvironments/open'
import type { AgentApp } from '../../bindings'
import { errorMessage } from '../../lib/errorMessage'
import { useToast } from '../../stores/toasts'

/** Which environments are switched on. All are off at first. */
export function useEnvironmentSwitches() {
  const { settings, updateSettings } = useSettings()
  const on = settings.agentEnvironments
  const setOn = (id: EnvironmentId, next: boolean) =>
    updateSettings({
      agentEnvironments: ENVIRONMENT_IDS.filter(other => (other === id ? next : on.includes(other))),
    })
  return { on, setOn }
}

function appsOf(environment: Environment): AgentApp[] {
  const apps = environment.products.map(product => product.app)
  // The desktop app needs it, so the page shows it as well.
  return environment.id === 'herdr' ? [...apps, 'herdr_core'] : apps
}

/** Looks for one environment, and only if it is switched on or after `refetch`. */
export function useAgentApps(environment: Environment, project: string | null, isOn: boolean) {
  return useQuery({
    queryKey: ['agent-apps', environment.id, project],
    queryFn: () => findAgentApps(project, appsOf(environment)),
    enabled: isOn,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
}

export function useGithubRepository(project: string | null, isNeeded: boolean) {
  return useQuery({
    queryKey: ['github-repository', project],
    queryFn: () => commands.getGithubRepository(project!),
    enabled: !!project && isNeeded,
    staleTime: Infinity,
    retry: false,
  })
}

export function useOpenIn() {
  const { toast } = useToast()
  return {
    async open({ app, request }: OpenAction) {
      try {
        await openInAgentApp(app, request)
      } catch (error) {
        toast(errorMessage(error, 'Could not open agent app.'), { duration: 10_000 })
      }
    },
    async copy(text: string, what: string) {
      try {
        await navigator.clipboard.writeText(text)
        toast(`Copied the ${what}`)
      } catch {
        toast(`Could not copy the ${what}`)
      }
    },
  }
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AgentActionKind, AgentActionResult, AgentId, AgentPlan, CodingAgentsReport } from '../bindings'
import { applyCodingAgentChange, inspectCodingAgents, previewCodingAgentChange } from '../ipc'

/** Looking starts every agent once to ask for its version, so it happens only on request. */
const ON_REQUEST = {
  staleTime: Infinity,
  gcTime: 0,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: false,
} as const

const reportKey = (targetPath: string | null) => ['coding-agents', targetPath ?? 'local'] as const

export function useCodingAgents(targetPath: string | null) {
  return useQuery<CodingAgentsReport, unknown>({
    queryKey: reportKey(targetPath),
    queryFn: () => inspectCodingAgents(targetPath),
    ...ON_REQUEST,
  })
}

export interface AgentRequest {
  agentId: AgentId
  action: AgentActionKind
  /** Replace what the person wrote or edited. */
  replaceOwn: boolean
}

export function useAgentPlan(targetPath: string | null, { agentId, action, replaceOwn }: AgentRequest) {
  return useQuery<AgentPlan, unknown>({
    queryKey: ['coding-agent-plan', targetPath ?? 'local', agentId, action, replaceOwn],
    queryFn: () => previewCodingAgentChange(targetPath, agentId, action, replaceOwn),
    ...ON_REQUEST,
  })
}

/** `token` stands for the plan the user saw. The backend refuses any other change. */
export function useApplyAgentPlan(targetPath: string | null) {
  const queryClient = useQueryClient()
  return useMutation<AgentActionResult, unknown, AgentRequest & { token: string }>({
    mutationFn: ({ agentId, action, replaceOwn, token }) =>
      applyCodingAgentChange(targetPath, agentId, action, replaceOwn, token),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: reportKey(targetPath) })
      void queryClient.invalidateQueries({ queryKey: ['coding-agent-plan'] })
    },
  })
}

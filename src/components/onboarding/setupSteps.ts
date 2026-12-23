import type { WorkspaceRole } from '../../stores/moduleSettings'
import type { SetupStep } from './setupContext'
import { FinishStep } from './steps/FinishStep'
import { PartsStep } from './steps/PartsStep'
import { ProjectStep } from './steps/ProjectStep'
import { RoleStep } from './steps/RoleStep'
import { TogetherStep } from './steps/TogetherStep'
import { ToolsStep } from './steps/ToolsStep'

const EVERYONE: readonly WorkspaceRole[] = ['manager', 'developer']

/** The pages in their order. Pages for coding agents and their environments belong between `parts` and `finish`. */
export const SETUP_STEPS: readonly SetupStep[] = [
  { id: 'role', roles: EVERYONE, Component: RoleStep },
  { id: 'together', roles: EVERYONE, Component: TogetherStep },
  { id: 'project', roles: EVERYONE, Component: ProjectStep },
  { id: 'tools', roles: EVERYONE, Component: ToolsStep },
  { id: 'parts', roles: EVERYONE, Component: PartsStep },
  { id: 'finish', roles: EVERYONE, Component: FinishStep },
]

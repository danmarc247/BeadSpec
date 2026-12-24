import type {
  BeadsSetupPlan, BeadsSetupResult, EnvironmentLook, LocationProblem, LocationProblemKind, ProjectCapabilities, ProjectLocation,
  ProjectMeta,
} from '../bindings'
import { PROJECTS, REMOTE_PROJECT, WSL_PROJECT } from './data'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'

const HOME = '/home/dev'
const NOTHING: ProjectCapabilities = {
  has_beads: false, has_openspec: false, has_gas_city: false, has_gitnexus: false, has_git: false, detected_trackers: [],
}
const WORK_LIST: ProjectCapabilities = { ...NOTHING, has_beads: true, has_git: true, detected_trackers: ['beads'] }

/** What the real programs print; see src-tauri/tests/fixtures/ssh. */
const DETAILS: Record<LocationProblemKind, string> = {
  address: 'Not a path or address',
  folder_missing: 'No such folder: /home/dev/code/harbour',
  not_a_folder: 'Not a folder: /home/dev/code/notes.txt',
  no_permission: 'Permission denied: /srv/private',
  ssh_missing: 'IO error: No such file or directory (os error 2)',
  host_key_unknown: 'No ED25519 host key is known for build-box and you have requested strict checking.\nHost key verification failed.',
  host_key_changed: 'WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!\nHost key for build-box has changed and you have requested strict checking.\nHost key verification failed.',
  not_signed_in: 'dev@build-box: Permission denied (publickey).',
  host_not_found: 'ssh: Could not resolve hostname build-box: Name or service not known',
  host_unreachable: 'ssh: connect to host build-box port 22: Connection refused',
  wsl_missing: 'IO error: program not found',
  distribution_missing: 'WSL distribution "Ubuntu" was not found',
  other: 'sh: 1: cannot fork',
}

function hostOf(address: string): string | null {
  return /^ssh:\/\/([^/]+)/.exec(address)?.[1] ?? null
}

const nameOf = (address: string) => address.split(/[\\/]/).filter(Boolean).pop() ?? address

type LocationHandlers = Pick<CommandHandlers,
  'pickFolder' | 'checkProjectLocation' | 'lookAtEnvironment' | 'listSshHosts' | 'listWslDistributions' | 'previewBeadsSetup' | 'runBeadsSetup'>

/** The commands for adding a project. `added` holds the projects that only this visit knows. */
export function createLocationHandlers(options: DemoOptions, capabilities: () => ProjectCapabilities) {
  const { place, found, wsl, tools } = options
  const added = new Map<string, ProjectMeta>()
  const setUp = new Set<string>()

  const problem = (address: string): LocationProblem | null => {
    if (place === 'found' || place === 'empty' || place === 'plans-only') return null
    const kind = place.replace(/-/g, '_') as LocationProblemKind
    const host = hostOf(address)
    const command = host && (kind === 'host_key_unknown' || kind === 'not_signed_in') ? `ssh ${host}` : null
    return { kind, detail: DETAILS[kind], command }
  }
  const has = (address: string): ProjectCapabilities => {
    if (setUp.has(address)) return WORK_LIST
    if (place === 'empty') return NOTHING
    if (place === 'plans-only') return { ...NOTHING, has_openspec: true, has_git: true }
    return address === PROJECTS[0].project_path ? { ...capabilities(), has_gas_city: false } : WORK_LIST
  }
  const located = (address: string): ProjectLocation => {
    const location = { address, name: nameOf(address), capabilities: has(address) }
    added.set(address, {
      project_path: address, project_id: `demo-${added.size}`, name: location.name, prefix: location.name, compatible: true, schema_message: '',
    })
    return location
  }

  const handlers: LocationHandlers = {
    pickFolder: () => '/home/dev/code/tidepool',
    checkProjectLocation: address => {
      const wrong = problem(address)
      if (wrong) return fail(wrong)
      if (!/^(\/|~|ssh:\/\/[^/]+\/|\\\\wsl|wsl:\/\/|[A-Za-z]:\\)/.test(address)) return fail({ kind: 'address', detail: `Not a path or address: ${address}`, command: null })
      return located(address.replace(/^wsl:\/\/([^/]+)(.*)$/, (_, distro: string, path: string) => `\\\\wsl.localhost\\${distro}${path.replace(/\//g, '\\')}`))
    },
    lookAtEnvironment: (address): EnvironmentLook => {
      const wrong = address ? problem(address) : null
      if (wrong && !['folder_missing', 'not_a_folder', 'no_permission', 'address', 'other'].includes(wrong.kind)) return fail(wrong)
      const there = address.startsWith('ssh:') ? [REMOTE_PROJECT] : address ? [WSL_PROJECT] : PROJECTS
      return {
        home: HOME,
        projects: found === 'none' ? [] : there.map(({ project_path, name }) => ({ address: project_path, name, capabilities: has(project_path) })),
      }
    },
    listSshHosts: () => ['build-box', 'staging'],
    listWslDistributions: () => wsl === 'off'
      ? { supported: false, distributions: [] }
      : { supported: true, distributions: [{ name: 'Ubuntu', running: true, is_default: true }, { name: 'Debian', running: false, is_default: false }] },
    previewBeadsSetup: (address): BeadsSetupPlan => {
      const prefix = nameOf(address).toLowerCase().replace(/[^a-z0-9]+/g, '-')
      return {
        address, environment_label: hostOf(address) ? `SSH · ${hostOf(address)}` : 'This computer', beads_installed: tools !== 'missing',
        command_preview: `bd init --non-interactive --skip-agents --skip-hooks --prefix ${prefix}`, prefix, starts_git: true,
      }
    },
    runBeadsSetup: (address): BeadsSetupResult => {
      if (tools === 'failing') {
        return { succeeded: false, message: 'The command failed with exit code 1.', output: 'Error: failed to create .beads: read-only file system', truncated: false }
      }
      setUp.add(address)
      return { succeeded: true, message: 'The work list is ready.', output: '', truncated: false }
    },
  }
  return { handlers, added, capabilitiesOf: (address: string) => (added.has(address) && place !== 'found' ? has(address) : { ...capabilities(), ...(setUp.has(address) && { has_beads: true }) }) }
}

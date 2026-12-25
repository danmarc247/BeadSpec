import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../stores/settingsStore'
import { createHandlers } from '../demo/handlers'
import { parseOptions } from '../demo/options'
import { DemoProject } from '../demo/project'
import {
  defaultProjectPermission,
  getIntegrationOverride,
  INTEGRATION_IDS,
  isIntegrationEnabled,
  isProjectViewOnly,
  isRemoteProject,
  readProjectExtensions,
  readProjectIntegrations,
  readProjectPermissions,
  resolveProjectPermission,
  VIEW_ONLY_EXPLANATION,
} from './projectGovernance'
import {
  isExtensionEnabledForProject,
  updateProjectExtensionEnabled,
  updateProjectIntegrationOverride,
} from '../components/settings/projectGovernanceSettings'

describe('per-project permission levels', () => {
  it('defaults remote SSH and HTTP projects to view_only and local/WSL projects to normal', () => {
    for (const remote of [
      'ssh://build-box/srv/city/lighthouse',
      'SSH://dev@host:2222/srv/repo',
      'http://beads.example.com:8443/harbor',
      'https://beads.example.com/harbor',
    ]) {
      expect(isRemoteProject(remote)).toBe(true)
      expect(defaultProjectPermission(remote)).toBe('view_only')
      expect(resolveProjectPermission(DEFAULT_SETTINGS, remote)).toBe('view_only')
      expect(isProjectViewOnly(DEFAULT_SETTINGS, remote)).toBe(true)
    }

    for (const local of [
      '/home/dev/code/harbor',
      'C:\\Users\\dev\\code\\harbor',
      '\\\\wsl.localhost\\Ubuntu\\home\\dev\\code\\breakwater',
      '\\\\wsl$\\Ubuntu\\home\\dev\\code\\breakwater',
      'wsl://Ubuntu/home/dev/code/breakwater',
    ]) {
      expect(isRemoteProject(local)).toBe(false)
      expect(defaultProjectPermission(local)).toBe('normal')
      expect(resolveProjectPermission(DEFAULT_SETTINGS, local)).toBe('normal')
      expect(isProjectViewOnly(DEFAULT_SETTINGS, local)).toBe(false)
    }
  })

  it('defaults shared remote server projects to view_only unless explicitly upgraded', () => {
    const path = '/home/dev/code/joined-harbor'
    expect(resolveProjectPermission(DEFAULT_SETTINGS, path, { sharedServer: true })).toBe('view_only')
    expect(
      resolveProjectPermission(
        { projectPermissions: { [path]: 'normal' } },
        path,
        { sharedServer: true },
      ),
    ).toBe('normal')
  })

  it('respects explicit overrides including view_only, normal, and full', () => {
    const remote = 'ssh://build-box/srv/city/lighthouse'
    const local = '/home/dev/code/harbor'

    expect(resolveProjectPermission({ projectPermissions: { [remote]: 'normal' } }, remote)).toBe('normal')
    expect(resolveProjectPermission({ projectPermissions: { [remote]: 'full' } }, remote)).toBe('full')
    expect(resolveProjectPermission({ projectPermissions: { [local]: 'view_only' } }, local)).toBe('view_only')
    expect(isProjectViewOnly({ projectPermissions: { [local]: 'view_only' } }, local)).toBe(true)
    // Trailing slash still resolves saved key
    expect(resolveProjectPermission({ projectPermissions: { [remote]: 'normal' } }, `${remote}/`)).toBe('normal')
  })

  it('refuses writes in view_only and allows them once switched to normal in demo handlers', async () => {
    const remote = 'ssh://build-box/srv/city/lighthouse'
    const settingsState: Record<string, unknown> = { projectPermissions: {} }
    const options = parseOptions(new URLSearchParams())
    const project = new DemoProject(options)
    const handlers = createHandlers(options, project, () => settingsState)

    expect(() => handlers.addComment(remote, 'harbor-9k2.2', 'Blocked note')).toThrow(VIEW_ONLY_EXPLANATION)
    expect(() => handlers.createIssue(remote, {
      title: 'Blocked issue', description: '', issue_type: 'task', priority: 2, assignee: null, labels: [], parent: null,
    })).toThrow(VIEW_ONLY_EXPLANATION)
    expect(() => handlers.runExtensionAction(remote, 'beads-agent-setup', 'install', 'bd setup claude')).toThrow(
      VIEW_ONLY_EXPLANATION,
    )

    // Switching the remote project to normal allows writes
    settingsState.projectPermissions = { [remote]: 'normal' }
    expect(() => handlers.addComment(remote, 'harbor-9k2.2', 'Allowed note')).not.toThrow()
    const id = await handlers.createIssue(remote, {
      title: 'Allowed issue', description: '', issue_type: 'task', priority: 2, assignee: null, labels: [], parent: null,
    })
    expect(id).toMatch(/^harbor-n/)
    const extResult = await handlers.runExtensionAction(remote, 'beads-agent-setup', 'install', 'bd setup claude')
    expect(extResult.outcome).toBe('succeeded')
  })

  it('sanitizes persisted permission maps cleanly', () => {
    expect(readProjectPermissions({ '/a': 'view_only', '/b': 'full', '/bad': 'admin', '': 'normal' })).toEqual({
      '/a': 'view_only',
      '/b': 'full',
    })
    expect(readProjectPermissions(null)).toEqual({})
  })
})

describe('per-project integrations overrides', () => {
  const harbor = '/home/dev/code/harbor'
  const tidepool = '/home/dev/code/tidepool'

  it('combines global switches with per-project overrides without affecting other projects', () => {
    let overrides = updateProjectIntegrationOverride({}, harbor, 'openspec', 'off')
    overrides = updateProjectIntegrationOverride(overrides, harbor, 'gitnexus', 'off')
    overrides = updateProjectIntegrationOverride(overrides, tidepool, 'ruflo', 'on')

    const settings = {
      features: { openspec: true, ruflo: false },
      projectIntegrations: overrides,
    }
    const globalModules = { enableOpenSpec: true, enableGasCity: true, enableGitCodeViews: true }

    // Harbor overrides openspec and gitnexus to OFF, while tidepool keeps global ON
    expect(isIntegrationEnabled(settings, harbor, 'openspec', globalModules)).toBe(false)
    expect(isIntegrationEnabled(settings, tidepool, 'openspec', globalModules)).toBe(true)
    expect(isIntegrationEnabled(settings, harbor, 'gitnexus', globalModules)).toBe(false)
    expect(isIntegrationEnabled(settings, tidepool, 'gitnexus', globalModules)).toBe(true)

    // Tidepool overrides ruflo to ON even while global ruflo is OFF
    expect(isIntegrationEnabled(settings, harbor, 'ruflo', globalModules)).toBe(false)
    expect(isIntegrationEnabled(settings, tidepool, 'ruflo', globalModules)).toBe(true)

    // Inherit removes the project override entry cleanly
    expect(getIntegrationOverride(settings, harbor, 'openspec')).toBe('off')
    const reset = updateProjectIntegrationOverride(overrides, harbor, 'openspec', 'inherit')
    expect(reset[harbor]).toEqual({ gitnexus: false })
    const empty = updateProjectIntegrationOverride(reset, harbor, 'gitnexus', 'inherit')
    expect(empty[harbor]).toBeUndefined()
  })

  it('covers all six integration IDs and sanitizes unknown keys', () => {
    expect(INTEGRATION_IDS).toEqual(['openspec', 'gascity', 'gitnexus', 'ruflo', 'git', 'trackers'])
    expect(readProjectIntegrations({
      [harbor]: { openspec: false, gascity: true, unknown: true, git: 'yes' },
      '': { openspec: false },
    })).toEqual({
      [harbor]: { openspec: false, gascity: true },
    })
  })

  it('gates curated per-project extensions on both explicit opt-in and parent integration state', () => {
    const extensions = updateProjectExtensionEnabled({}, harbor, 'openspec-guard', true)
    const settings = {
      features: { openspec: true, ruflo: true },
      projectIntegrations: updateProjectIntegrationOverride({}, harbor, 'openspec', 'off'),
      projectExtensions: extensions,
    }
    // Off when parent integration is overridden off for this project
    expect(isExtensionEnabledForProject(settings, harbor, 'openspec-guard', 'openspec')).toBe(false)
    // On when parent integration is enabled
    expect(
      isExtensionEnabledForProject({ ...settings, projectIntegrations: {} }, harbor, 'openspec-guard', 'openspec'),
    ).toBe(true)
    // Always off by default for another project
    expect(
      isExtensionEnabledForProject({ ...settings, projectIntegrations: {} }, tidepool, 'openspec-guard', 'openspec'),
    ).toBe(false)

    expect(readProjectExtensions({ [harbor]: { stringer: true, bad: 1 } })).toEqual({ [harbor]: { stringer: true } })
  })
})

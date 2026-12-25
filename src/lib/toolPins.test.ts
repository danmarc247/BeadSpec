import { describe, expect, it } from 'vitest'
import type { ProjectToolPins } from '../bindings'
import { buildDemoToolsReport } from '../demo/tools'
import { comparePinnedTools, normalizePinVersion, summarizePinDrift, versionsMatchPin } from './toolPins'

describe('toolPins', () => {
  it('normalizes version strings and matches exact or partial pins', () => {
    expect(normalizePinVersion('v1.4.1')).toBe('1.4.1')
    expect(normalizePinVersion(' V2.4.2 ')).toBe('2.4.2')
    expect(normalizePinVersion('')).toBeNull()
    expect(normalizePinVersion(null)).toBeNull()

    expect(versionsMatchPin('1.4.1', 'v1.4.1')).toBe(true)
    expect(versionsMatchPin('22.20.0', '22.20')).toBe(true)
    expect(versionsMatchPin('22.20.0', '22')).toBe(true)
    expect(versionsMatchPin('22.19.0', '22.20')).toBe(false)
    expect(versionsMatchPin('2.4.1', '2.4.2')).toBe(false)
  })

  it('classifies pinned tools as match, drift, or missing and builds alignment previews', () => {
    const report = buildDemoToolsReport('/work/app', 'now', 'off')
    const pins: ProjectToolPins = {
      source_file: '.beadspec-tools.json',
      pins: [
        { tool_id: 'bd', pinned_version: '1.4.2', raw_name: 'bd' }, // match (installed 1.4.2)
        { tool_id: 'openspec', pinned_version: '2.4.2', raw_name: 'openspec' }, // drift (installed 2.4.1, npm)
        { tool_id: 'gc', pinned_version: '1.5.0', raw_name: 'gc' }, // drift (installed 1.5.3, homebrew)
        { tool_id: 'gitnexus', pinned_version: '1.6.12', raw_name: 'gitnexus' }, // missing (npm available)
      ],
    }

    const comparisons = comparePinnedTools(pins, report)
    expect(comparisons.map(c => [c.pin.tool_id, c.status])).toEqual([
      ['bd', 'match'],
      ['openspec', 'drift'],
      ['gc', 'drift'],
      ['gitnexus', 'missing'],
    ])

    const openspec = comparisons.find(c => c.pin.tool_id === 'openspec')!
    expect(openspec.alignment.supported).toBe(true)
    expect(openspec.alignment.action).toBe('update')
    expect(openspec.alignment.command).toBe('npm install -g @fission-ai/openspec@2.4.2')

    const gc = comparisons.find(c => c.pin.tool_id === 'gc')!
    expect(gc.alignment.supported).toBe(false)
    expect(gc.alignment.command).toBeNull()
    expect(gc.alignment.manualInstructions).toContain('Homebrew')

    const gitnexus = comparisons.find(c => c.pin.tool_id === 'gitnexus')!
    expect(gitnexus.alignment.supported).toBe(true)
    expect(gitnexus.alignment.action).toBe('install')
    expect(gitnexus.alignment.command).toBe('npm install -g gitnexus@1.6.12')

    expect(summarizePinDrift(comparisons)).toEqual({
      total: 4,
      matched: 1,
      drifted: 2,
      missing: 1,
      needsAlignment: 3,
    })
  })

  it('includes mise or asdf hint in manual instructions based on source file', () => {
    const report = buildDemoToolsReport('/work/app', 'now', 'fresh')
    const misePins: ProjectToolPins = {
      source_file: 'mise.toml',
      pins: [{ tool_id: 'bd', pinned_version: '1.4.1', raw_name: 'bd' }],
    }
    const [bd] = comparePinnedTools(misePins, report)
    expect(bd.status).toBe('drift')
    expect(bd.alignment.supported).toBe(false)
    expect(bd.alignment.manualInstructions).toContain('mise install')

    const asdfPins: ProjectToolPins = {
      source_file: '.tool-versions',
      pins: [{ tool_id: 'bd', pinned_version: '1.4.1', raw_name: 'bd' }],
    }
    const [bdAsdf] = comparePinnedTools(asdfPins, report)
    expect(bdAsdf.alignment.manualInstructions).toContain('asdf install')
  })
})

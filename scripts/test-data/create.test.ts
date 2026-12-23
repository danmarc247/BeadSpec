import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestData, isProjectBeadsDir, isolatedEnv, leftoverProcesses, removeTestData, stopServer, writeDoltConfig } from './create.ts'
import { findProgram } from './tools.ts'

let folder: string
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'beadspec-create-test-')) })
afterEach(() => rmSync(folder, { recursive: true, force: true }))

// These checks come before any change to the disk. scripts/test-data/integration.ts
// creates a real project.
describe.skipIf(!findProgram('bd'))('createTestData', () => {
  it.each([false, true])('refuses a folder with other files (force: %s)', force => {
    mkdirSync(join(folder, '.beads'))
    expect(() => createTestData({ folder, force })).toThrow(/did not create/)
    expect(readdirSync(folder)).toEqual(['.beads'])
  })

  it('refuses its own folder when something was added to it', () => {
    writeFileSync(join(folder, '.beadspec-test-data.json'), '{"backend":"embedded"}')
    writeFileSync(join(folder, 'my-notes.md'), 'keep')
    expect(() => createTestData({ folder, force: true })).toThrow(/did not create/)
    expect(readdirSync(folder)).toContain('my-notes.md')
  })

  it('replaces its own folder only with force', () => {
    writeFileSync(join(folder, '.beadspec-test-data.json'), '{"backend":"embedded"}')
    expect(() => createTestData({ folder })).toThrow(/--force/)
  })
})

describe('removeTestData', () => {
  it('refuses a folder without a marker', () => {
    writeFileSync(join(folder, 'file'), '')
    expect(() => removeTestData(folder)).toThrow(/not created by this script/)
    expect(readdirSync(folder)).toEqual(['file'])
  })
})

describe('stopServer', () => {
  it('stops a lingering bd serve proxy recorded in proxy.pid even in embedded mode', async () => {
    const doltDir = join(folder, 'home', 'code', 'harbor', '.beads', 'dolt')
    mkdirSync(doltDir, { recursive: true })
    writeFileSync(join(folder, '.beadspec-test-data.json'), '{"backend":"embedded"}')
    const portFile = join(doltDir, 'port.txt')
    const proxy = spawn(
      process.execPath,
      ['-e', `
        const net = require('node:net');
        const fs = require('node:fs');
        const server = net.createServer().listen(0, '127.0.0.1', () => {
          fs.writeFileSync(${JSON.stringify(portFile)}, String(server.address().port));
        });
      `],
      { stdio: 'ignore' },
    )
    try {
      let port = 0
      const deadline = Date.now() + 5_000
      while (Date.now() < deadline && !port) {
        try { port = Number(readFileSync(portFile, 'utf8').trim()) } catch { await delay(25) }
      }
      expect(port).toBeGreaterThan(0)
      writeFileSync(join(doltDir, 'proxy.pid'), JSON.stringify({ pid: proxy.pid, port }))

      stopServer(folder)

      const exited = await new Promise<boolean>(resolve => {
        if (proxy.exitCode !== null || proxy.signalCode !== null) return resolve(true)
        const timer = setTimeout(() => resolve(false), 5_000)
        proxy.once('exit', () => { clearTimeout(timer); resolve(true) })
      })
      expect(exited).toBe(true)
    } finally {
      if (proxy.pid && proxy.exitCode === null && proxy.signalCode === null) {
        try { process.kill(proxy.pid, 'SIGKILL') } catch {}
      }
    }
  })

  it('ignores non-positive pids in proxy.pid without signalling process groups', () => {
    const doltDir = join(folder, 'home', 'code', 'harbor', '.beads', 'dolt')
    mkdirSync(doltDir, { recursive: true })
    writeFileSync(join(folder, '.beadspec-test-data.json'), '{"backend":"embedded"}')
    writeFileSync(join(doltDir, 'proxy.pid'), JSON.stringify({ pid: 0, port: 80 }))
    expect(() => stopServer(folder)).not.toThrow()
    writeFileSync(join(doltDir, 'proxy.pid'), JSON.stringify({ pid: -1, port: 80 }))
    expect(() => stopServer(folder)).not.toThrow()
  })
})

describe('writeDoltConfig', () => {
  it('disables Dolt telemetry metrics in the isolated home folder', () => {
    const home = join(folder, 'home')
    writeDoltConfig(home)
    const configPath = join(home, '.dolt', 'config_global.json')
    expect(existsSync(configPath)).toBe(true)
    expect(JSON.parse(readFileSync(configPath, 'utf8'))).toEqual({ 'metrics.disabled': 'true' })
  })
})

describe('isolatedEnv', () => {
  it('drops settings that point to other projects and keeps the rest', () => {
    const env = isolatedEnv('/test-home', {
      PATH: '/bin', BEADS_DIR: '/mine/.beads', BD_ACTOR: 'me', GIT_DIR: '/mine/.git', home: '/mine', LocalAppData: '/mine',
    })
    expect(env).toMatchObject({ PATH: '/bin', HOME: '/test-home', USERPROFILE: '/test-home' })
    expect(Object.values(env).filter(value => value?.startsWith('/mine') || value === 'me')).toEqual([])
  })
})

describe('isProjectBeadsDir', () => {
  it('matches the .beads folder inside the project and rejects others', () => {
    const project = join(folder, 'project')
    const beads = join(project, '.beads')
    const other = join(folder, 'other', '.beads')
    mkdirSync(beads, { recursive: true })
    mkdirSync(other, { recursive: true })
    expect(isProjectBeadsDir(project, beads)).toBe(true)
    expect(isProjectBeadsDir(project, other)).toBe(false)
    if (process.platform !== 'win32') {
      const link = join(folder, 'project-link')
      symlinkSync(project, link)
      expect(isProjectBeadsDir(link, beads)).toBe(true)
    }
  })
})

describe('leftoverProcesses', () => {
  it('names a program that still works on the project', async () => {
    writeFileSync(join(folder, '.beadspec-test-data.json'), '{"backend":"embedded"}')
    expect(await leftoverProcesses(folder, 0)).toEqual([])
    const program = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', join(folder, 'home')], { stdio: 'ignore' })
    try {
      const left = await leftoverProcesses(folder, 0)
      expect(left).toHaveLength(1)
      expect(left[0]).toMatch(new RegExp(`^${program.pid} `))
    } finally {
      program.kill()
    }
  }, 60_000)
})

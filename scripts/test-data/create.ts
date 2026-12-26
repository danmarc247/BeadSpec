import { spawnSync } from 'node:child_process'
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { generateChange, loadIssues, shiftTime, type SeedProject } from '../../test-data/seed.ts'
import { UserError, processesWith, requireProgram, run } from './tools.ts'

const SAMPLE = resolve(import.meta.dirname, '../../test-data/harbor')

/** Marks a folder that this script created and may delete. */
const MARKER = '.beadspec-test-data.json'
/** Everything that belongs in such a folder. */
const CONTENT = new Set([MARKER, 'home'])

export type Backend = 'embedded' | 'server'

export interface TestDataOptions {
  /** Must be new, empty, or created by this script. Default: a new temporary folder. */
  folder?: string
  /** Extra generated issues. */
  issues?: number
  /** Extra generated OpenSpec changes. */
  changes?: number
  /** `server` runs a Dolt server for the project, so that BeadSpec+ uses the Beads HTTP API. */
  backend?: Backend
  /** Replace a folder that this script created earlier. */
  force?: boolean
}

export interface TestData {
  folder: string
  /** Home folder for programs that work on the project. Keeps their settings out of the user's. */
  home: string
  project: string
  /** Environment for programs that work on the project. */
  env: NodeJS.ProcessEnv
}

const paths = (folder: string) => {
  const home = join(folder, 'home')
  // BeadSpec+ looks for projects in ~/code, and its labels come from the folder name.
  return { folder, home, project: join(home, 'code', 'harbor') }
}

/** The current environment without the user's Beads, Git and OpenSpec settings. */
export function isolatedEnv(home: string, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const own: NodeJS.ProcessEnv = {
    HOME: home,
    USERPROFILE: home,
    APPDATA: join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(home, 'AppData', 'Local'),
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_STATE_HOME: join(home, '.local', 'state'),
    XDG_CACHE_HOME: join(home, '.cache'),
    GIT_CONFIG_GLOBAL: join(home, '.gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    BD_NON_INTERACTIVE: '1',
    BD_DISABLE_METRICS: '1',
    DO_NOT_TRACK: '1',
    OPENSPEC_TELEMETRY: '0',
    OPENSPEC_NO_UPDATE_CHECK: '1',
  }
  // Names of environment variables ignore case on Windows.
  const kept = Object.entries(base).filter(([name]) => !/^(BEADS|BD|GIT|DOLT|OPENSPEC)_/i.test(name) && !(name.toUpperCase() in own))
  return { ...Object.fromEntries(kept), ...own }
}

const isCreatedHere = (folder: string) =>
  existsSync(join(folder, MARKER)) && readdirSync(folder).every(name => CONTENT.has(name))

/** Disables Dolt telemetry metrics so `dolt send-metrics` does not spawn or linger. */
export function writeDoltConfig(home: string) {
  const doltDir = join(home, '.dolt')
  mkdirSync(doltDir, { recursive: true })
  writeFileSync(join(doltDir, 'config_global.json'), `${JSON.stringify({ 'metrics.disabled': 'true' })}\n`)
}

const canonicalPath = (path: string) => realpathSync.native(path).replace(/^\\\\\?\\(?=[A-Za-z]:\\)/, '')

/** Returns true when `beadsDir` is the `.beads` folder directly inside `project`. */
export function isProjectBeadsDir(project: string, beadsDir: string): boolean {
  const rel = relative(canonicalPath(project), canonicalPath(beadsDir))
  return process.platform === 'win32' ? rel.toLowerCase() === '.beads' : rel === '.beads'
}

/** Creates a disposable project with real Beads issues and OpenSpec files. */
export function createTestData(options: TestDataOptions = {}): TestData {
  const { issues = 0, changes = 0, backend = 'embedded', force = false } = options
  const bd = requireProgram('bd', 'https://github.com/gastownhall/beads')
  const git = requireProgram('git', 'https://git-scm.com')
  if (backend === 'server') requireProgram('dolt', 'https://github.com/dolthub/dolt')

  const folder = options.folder ? resolve(options.folder) : mkdtempSync(join(canonicalPath(tmpdir()), 'beadspec-test-data-'))
  const existing = lstatSync(folder, { throwIfNoEntry: false })
  if (existing && !existing.isDirectory()) throw new UserError(`${folder} is not a folder.`)
  if (existing && readdirSync(folder).length > 0) {
    if (!isCreatedHere(folder)) {
      throw new UserError(`${folder} contains files that this script did not create. Choose a new or empty folder.`)
    }
    if (!force) throw new UserError(`${folder} already contains test data. Use --force to replace it.`)
    removeTestData(folder)
  }

  const { home, project } = paths(folder)
  const env = isolatedEnv(home)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, MARKER), `${JSON.stringify({ backend, issues, changes, created: new Date().toISOString() }, null, 2)}\n`)
  try {
    mkdirSync(project, { recursive: true })
    writeDoltConfig(home)
    // The steps are explained in test-data/harbor/README.md.
    const seed: SeedProject = JSON.parse(readFileSync(join(SAMPLE, 'project.json'), 'utf8'))
    const now = Date.now()
    const inProject = (program: string, args: string[], input?: string) => run(program, args, { cwd: project, env, input })

    inProject(git, ['init', '--quiet', '--template=', '-b', seed.branch])
    for (const [key, value] of [
      ['user.name', seed.author.name], ['user.email', seed.author.email],
      ['core.autocrlf', 'false'], ['core.hooksPath', '.git/hooks'], ['commit.gpgsign', 'false'],
    ]) inProject(git, ['config', key, value])

    writeFiles(project, seed, changes, now)
    const berths = 'openspec/changes/add-berth-reservations'
    for (const [path, message] of [
      [`:!${berths}`, 'Set up Harbor'],
      ['.', 'Propose berth reservations (harbor-9k2.2)'],
    ]) {
      inProject(git, ['add', '--', '.', path])
      inProject(git, ['commit', '--quiet', '-m', message])
    }

    inProject(bd, [
      'init', '--prefix', seed.prefix, '--role', 'maintainer', '--non-interactive', '--skip-agents', '--skip-hooks', '--quiet',
      ...(backend === 'server' ? ['--server'] : []),
    ])
    const { beads_dir }: { beads_dir: string } = JSON.parse(inProject(bd, ['context', '--json']))
    if (!isProjectBeadsDir(project, beads_dir)) {
      throw new Error(`bd chose the workspace ${beads_dir} instead of the new project. Nothing was imported.`)
    }
    const rows = loadIssues(readFileSync(join(SAMPLE, 'issues.jsonl'), 'utf8'), seed, { now, extra: issues, changes })
    inProject(bd, ['import', '-'], rows.map(row => JSON.stringify(row)).join('\n') + '\n')
  } catch (error) {
    removeTestData(folder)
    throw error
  }
  return { folder, home, project, env }
}

function writeFiles(project: string, seed: SeedProject, changes: number, now: number) {
  cpSync(join(SAMPLE, 'files'), project, { recursive: true })
  const changesDir = join(project, 'openspec', 'changes')
  const setTime = (folder: string, time: string) => {
    const date = new Date(shiftTime(time, seed, now))
    for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
      if (entry.isFile()) utimesSync(join(entry.parentPath, entry.name), date, date)
    }
  }
  for (const [name, time] of Object.entries(seed.changeTimes)) {
    const active = join(changesDir, name)
    setTime(existsSync(active) ? active : join(changesDir, 'archive', name), time)
  }
  for (let i = 0; i < changes; i++) {
    const { name, modified, files } = generateChange(i, seed)
    for (const [path, text] of Object.entries(files)) {
      const file = join(changesDir, name, ...path.split('/'))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, text)
    }
    setTime(join(changesDir, name), modified)
  }
}

/** Stops the Dolt server and any `bd serve` proxy of the project. Any bd command starts them again. */
export function stopServer(folder: string) {
  const { home, project } = paths(folder)
  const { backend }: { backend: Backend } = JSON.parse(readFileSync(join(folder, MARKER), 'utf8'))
  try {
    if (backend === 'server' && existsSync(join(project, '.beads', 'dolt-server.pid'))) {
      const options = { cwd: project, env: isolatedEnv(home) }
      run(requireProgram('bd', 'https://github.com/gastownhall/beads'), ['dolt', 'stop'], options)
    }
  } finally {
    stopProxy(project)
  }
}

function stopProxy(project: string) {
  // `bd serve` also starts a proxy that never ends by itself. bd 1.4.1 does not stop it
  // with the server, and deletes this file when the proxy ends normally.
  const record = join(project, '.beads', 'dolt', 'proxy.pid')
  if (!existsSync(record)) return
  const { pid, port }: { pid: number; port: number } = JSON.parse(readFileSync(record, 'utf8'))
  if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(port) || port <= 0) return
  // After a crash another program can have this process ID, but it would not use this port.
  const probe = `require('net').connect(${port}, '127.0.0.1').on('connect', () => process.exit(0)).on('error', () => process.exit(1))`
  if (spawnSync(process.execPath, ['-e', probe], { timeout: 10_000 }).status === 0) {
    try {
      process.kill(pid)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
    }
  }
}

/** Deletes a folder that `createTestData` created, and refuses any other. */
export function removeTestData(folder: string) {
  if (!lstatSync(folder).isDirectory() || !isCreatedHere(folder)) {
    throw new UserError(`${folder} was not created by this script, so it was not deleted.`)
  }
  stopServer(folder)
  try {
    // Windows can hold files for a moment after a process ends.
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  } catch (error) {
    const running = processesWith(folder)
    const reason = running.length > 0
      ? `These programs still use it:\n${running.join('\n')}`
      : 'No running program names it in its command line.'
    throw new Error(`${folder} could not be deleted: ${(error as Error).message}\n${reason}`)
  }
}

/** Stops the servers of the project and returns the programs that still run on it after a moment. */
export async function leftoverProcesses(folder: string, patience = 10_000): Promise<string[]> {
  stopServer(folder)
  const deadline = Date.now() + patience
  for (;;) {
    const running = processesWith(folder)
    if (running.length === 0 || Date.now() > deadline) return running
    await delay(250)
  }
}

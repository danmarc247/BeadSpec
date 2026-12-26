import { execFile, execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { packHeadless } from './release-files.mjs'

const script = fileURLToPath(new URL('./headless.sh', import.meta.url))
const TOKEN = 'a'.repeat(64)
const health = { status: 'ok', service: 'beadspec-web-companion', observed_projects: 1, spa_available: true }
let home, calls, server

const program = (path, text) => {
  writeFileSync(path, `#!/bin/bash\n${text}\n`)
  chmodSync(path, 0o755)
}
const run = async (...args) => {
  const env = { HOME: home, PATH: `${join(home, 'bin')}:/usr/bin:/bin`, LANG: 'C', http_proxy: 'http://127.0.0.1:0' }
  try {
    const { stdout, stderr } = await promisify(execFile)('bash', [script, ...args], { env })
    return { code: 0, stdout, stderr }
  } catch (error) {
    return { code: error.code, stdout: error.stdout, stderr: error.stderr }
  }
}
const archive = version => {
  const dist = join(home, 'dist')
  mkdirSync(dist, { recursive: true })
  writeFileSync(join(dist, 'index.html'), version)
  program(join(home, 'server'), `[ "$1" = --version ] && echo "beadspec-server ${version}" || echo "link $*"`)
  return packHeadless(join(home, 'server'), dist, version, home)
}
/** A systemd that only notes what it is asked, and a server that answers like the real one. */
const withSystemd = async () => {
  calls = join(home, 'calls')
  program(join(home, 'bin/systemctl'), `
    echo "$*" >> "$HOME/calls"
    case "$2" in
      is-active) test -f "$HOME/active" ;;
      is-enabled) test -f "$HOME/enabled" ;;
      stop) rm -f "$HOME/active" ;;
      disable) rm -f "$HOME/enabled" ;;
      enable) touch "$HOME/enabled" ;;
      restart)
        if [ -f "$HOME/fail-restart" ]; then rm "$HOME/fail-restart"; exit 1; fi
        touch "$HOME/active"
        if [ -s "$HOME/.config/beadspec-server/write-projects" ]; then
          file="$HOME/.config/beadspec-server/editor-token"
          [ -f "$file" ] || echo "new-editor" > "$file"
        fi
        file="$HOME/.config/beadspec-server/token"
        if [ ! -f "$file" ]; then echo ${TOKEN} > "$file"; fi
        if [ -f "$HOME/fail-health" ]; then rm "$HOME/fail-health"; echo ${'b'.repeat(64)} > "$file"; fi
        ;;
    esac`)
  program(join(home, 'bin/sleep'), 'exit 0')
  server = createServer((request, response) => {
    response.statusCode = request.headers.authorization === `Bearer ${TOKEN}` ? 200 : 401
    response.end(JSON.stringify(health))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return String(server.address().port)
}
const unit = () => readFileSync(join(home, '.config/systemd/user/beadspec-server.service'), 'utf8')

// The script is for Linux, and Windows has another bash.
describe.runIf(process.platform === 'linux')('the script that installs BeadSpec+ for the browser', () => {
  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), 'beadspec-headless-')))
    mkdirSync(join(home, 'bin'))
    program(join(home, 'bin/systemctl'), 'exit 1')
    program(join(home, 'bin/loginctl'), 'exit 0')
    program(join(home, 'bin/journalctl'), 'exit 0')
  })
  afterEach(() => {
    server?.close()
    server = undefined
    rmSync(home, { recursive: true, force: true })
  })

  it('finds the usual folder, starts the service and removes everything but the projects', async () => {
    const port = await withSystemd()
    mkdirSync(join(home, 'projects/app'), { recursive: true })
    const installed = await run('install', '--port', port, '--archive', archive('1.0.0'))
    expect(installed).toMatchObject({ code: 0 })
    expect(installed.stdout).toContain(`link --link --port ${port}`)
    expect(installed.stdout + installed.stderr).not.toContain(TOKEN)
    expect(unit()).toContain(` --projects-in "${home}/projects"\n`)
    expect(readFileSync(calls, 'utf8')).toContain('--user restart beadspec-server')
    expect((await run('status')).stdout).toContain(`It answers on http://localhost:${port}`)

    // An update keeps the port and the folders, and removes the older program.
    expect(await run('update', '--archive', archive('1.0.1'))).toMatchObject({ code: 0 })
    expect(unit()).toContain(`--port ${port} `)
    expect(unit()).toContain(` --projects-in "${home}/projects"\n`)
    expect(existsSync(join(home, '.local/share/beadspec-server/1.0.0'))).toBe(false)
    expect(readFileSync(join(home, '.local/share/beadspec-server/current/dist/index.html'), 'utf8')).toBe('1.0.1')
    expect(existsSync(join(home, '.local/share/beadspec-server/current/headless.sh'))).toBe(true)

    expect(await run('uninstall')).toMatchObject({ code: 0 })
    for (const path of ['.local/share/beadspec-server', '.config/beadspec-server', '.config/systemd/user/beadspec-server.service']) {
      expect(existsSync(join(home, path)), path).toBe(false)
    }
    expect(existsSync(join(home, 'projects/app'))).toBe(true)
  }, 30_000)

  it('ignores curl configuration and rejects redirects, other services and missing web files', async () => {
    const port = await withSystemd()
    writeFileSync(join(home, '.curlrc'), 'proxy = "http://127.0.0.1:0"\nheader = "Authorization: invalid"\n')
    expect((await run('install', '--port', port, '--archive', archive('1.0.0'))).code).toBe(0)
    server.removeAllListeners('request')
    for (const [status, data] of [[302, health], [200, { ...health, service: 'other' }], [200, { ...health, spa_available: false }]]) {
      server.once('request', (_, response) => {
        response.writeHead(status)
        response.end(JSON.stringify(data))
      })
      expect((await run('status')).code).toBe(1)
    }
  }, 30_000)

  it('refuses concurrent mutations and preserves unrelated files and recovery backups', async () => {
    const port = await withSystemd()
    const base = join(home, '.local/share/beadspec-server')
    const first = archive('1.0.0')
    const second = archive('1.0.1')
    expect((await run('install', '--port', port, '--archive', first)).code).toBe(0)
    for (const name of ['new.backup', '1.0.2', 'notes']) mkdirSync(join(base, name))
    const pending = new Promise(resolve => {
      server.removeAllListeners('request')
      server.once('request', (_, response) => resolve(response))
    })
    const update = run('update', '--archive', second)
    const response = await pending
    try {
      for (const args of [['install', '--archive', first], ['update', '--archive', first], ['uninstall']]) {
        expect((await run(...args)).stderr).toContain('in progress')
      }
    } finally {
      response.end(JSON.stringify(health))
    }
    expect((await update).code).toBe(0)
    expect((await run('update', '--archive', archive('1.0.2'))).stderr).toContain('unknown folder')
    for (const name of ['new.backup', '1.0.2', 'notes']) expect(existsSync(join(base, name))).toBe(true)
    expect(existsSync(join(base, '1.0.0'))).toBe(false)
    expect(readFileSync(join(base, 'current/dist/index.html'), 'utf8')).toBe('1.0.1')
  }, 30_000)

  it.each([
    ['health', '1.0.1'],
    ['restart', '1.0.0'],
  ])('restores a working service after a failed %s check', async (failure, version) => {
    const port = await withSystemd()
    const original = join(home, 'original')
    const replacement = join(home, 'replacement')
    mkdirSync(original)
    mkdirSync(replacement)
    expect(await run('install', '--project', original, '--port', port, '--archive', archive('1.0.0'))).toMatchObject({ code: 0 })
    const previousUnit = unit()
    const files = join(home, '.local/share/beadspec-server/current')
    writeFileSync(join(files, 'dist/index.html'), 'original')
    writeFileSync(join(home, `fail-${failure}`), '')
    // A restart failure tests a changed port without contacting anything on that port.
    const options = failure === 'restart' ? ['--port', port === '43174' ? '43175' : '43174'] : []
    const result = await run('update', '--projects-in', replacement, ...options, '--archive', archive(version))
    expect(result.code).not.toBe(0)
    expect(result.stderr).toContain('Restored the previous state')
    expect(result.stdout + result.stderr).not.toContain(TOKEN)
    expect(unit()).toBe(previousUnit)
    expect(readFileSync(join(files, 'dist/index.html'), 'utf8')).toBe('original')
    expect(readFileSync(join(home, '.config/beadspec-server/token'), 'utf8')).toBe(`${TOKEN}\n`)
    expect(readFileSync(calls, 'utf8').match(/--user restart beadspec-server/g)).toHaveLength(3)
    expect(existsSync(join(home, 'active'))).toBe(true)
    expect(existsSync(join(home, 'enabled'))).toBe(true)
    const status = await run('status')
    expect(status.code).toBe(0)
    expect(status.stdout).toContain(`It answers on http://localhost:${port}`)
    expect(status.stdout).toContain(`--project ${original}`)
    expect(status.stdout).not.toContain(replacement)
  }, 30_000)

  it('removes the failed service after a first install', async () => {
    const port = await withSystemd()
    writeFileSync(join(home, 'fail-health'), '')
    const result = await run('install', '--port', port, '--archive', archive('1.0.0'))
    expect(result.code).not.toBe(0)
    expect(result.stderr).toContain('does not answer')
    for (const path of ['active', 'enabled', '.local/share/beadspec-server/current', '.local/share/beadspec-server/1.0.0',
      '.config/beadspec-server', '.config/systemd/user/beadspec-server.service']) {
      expect(existsSync(join(home, path)), path).toBe(false)
    }
  }, 30_000)

  it('keeps grants explicit, rotates editor links and restores them on a failed update', async () => {
    const port = await withSystemd()
    const first = join(home, 'first project')
    const second = join(home, 'second')
    const token = join(home, '.config/beadspec-server/editor-token')
    mkdirSync(first)
    mkdirSync(second)
    const release = archive('1.0.0')
    const upgrade = (...options) => run('update', '--archive', release, ...options)
    expect((await run('install', '--archive', release, '--port', port, '--write-project', first)).code).toBe(0)
    expect(unit()).toContain(`--write-project "${first}"`)
    expect((await run('link')).stdout).not.toContain('editor-token')
    expect((await run('editor-link')).stdout).toContain(token)
    writeFileSync(token, 'old-editor')
    expect((await upgrade()).code).toBe(0)
    expect(readFileSync(token, 'utf8')).toBe('old-editor')
    writeFileSync(join(home, 'fail-restart'), '')
    expect((await upgrade('--write-project', second)).code).not.toBe(0)
    expect(unit()).toContain(`--write-project "${first}"`)
    expect(readFileSync(token, 'utf8')).toBe('old-editor')
    expect((await upgrade('--write-project', second)).code).toBe(0)
    expect(unit()).not.toContain(first)
    expect(readFileSync(token, 'utf8').trim()).toBe('new-editor')
    expect((await upgrade('--read-only', '--write-project', first)).code).not.toBe(0)
    expect((await upgrade('--read-only')).code).toBe(0)
    expect(unit()).not.toContain('--write-')
    expect(existsSync(token)).toBe(false)
    expect((await run('editor-link')).code).not.toBe(0)
  }, 30_000)

  it('writes names with special characters so that systemd reads them back', async () => {
    const port = await withSystemd()
    const folder = join(home, 'my 100% "$HOME" \\ work')
    mkdirSync(folder)
    expect(await run('install', '--project', folder, '--port', port, '--archive', archive('1.0.0'))).toMatchObject({ code: 0 })
    expect(unit()).toContain(` --project "${home}/my 100%% \\"$$HOME\\" \\\\ work"\n`)
    expect(unit()).not.toContain('--projects-in')
  }, 30_000)

  it('prints the command where nothing can start the server by itself', async () => {
    mkdirSync(join(home, 'two words'))
    const { code, stdout } = await run('install', '--project', join(home, 'two words'), '--archive', archive('1.0.0'))
    expect(code).toBe(0)
    expect(stdout).toContain(` --project ${home}/two\\ words\n`)
    expect(existsSync(join(home, '.config/systemd'))).toBe(false)
  }, 30_000)

  it('changes nothing after a wrong option or a broken archive', async () => {
    expect((await run('install', '--project', join(home, 'missing'))).stderr).toContain('there is no folder')
    expect((await run('install', '--port', '80')).stderr).toContain('between 1024 and 65535')
    expect((await run('update')).stderr).toContain('not installed')
    writeFileSync(join(home, 'broken.tar.gz'), 'broken')
    expect((await run('install', '--archive', join(home, 'broken.tar.gz'))).code).not.toBe(0)
    expect(execFileSync('ls', ['-A', join(home, '.local/share/beadspec-server')], { encoding: 'utf8' })).toBe('')
    expect(existsSync(join(home, '.config'))).toBe(false)
  }, 30_000)
})

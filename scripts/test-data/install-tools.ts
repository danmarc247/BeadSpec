// Downloads the pinned versions of bd, dolt and openspec that the integration tests use:
//   node scripts/test-data/install-tools.ts <folder>
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { UserError, findProgram, run, runCli } from './tools.ts'

type Platform = 'linux-x64' | 'win32-x64'

interface Tool {
  name: string
  version: string
  /** Release archive and its SHA-256 for each platform. Update both together. */
  archives: Record<Platform, { url: string; sha256: string }>
  /** Folder of the program inside the archive. */
  bin: Record<Platform, string>
}

const github = (path: string) => `https://github.com/${path}`

const TOOLS: Tool[] = [
  {
    name: 'bd',
    version: '1.4.1',
    archives: {
      'linux-x64': {
        url: github('gastownhall/beads/releases/download/v1.4.1/beads_1.4.1_linux_amd64.tar.gz'),
        sha256: '52198be6685886f30a0f05d2888f1c5731c500ae3fb48f330f53ddb98a979160',
      },
      'win32-x64': {
        url: github('gastownhall/beads/releases/download/v1.4.1/beads_1.4.1_windows_amd64.zip'),
        sha256: '8948e26ecfce22377f80acdb38e0ccba8800edb5b70189dce321c0c31b7f1768',
      },
    },
    bin: { 'linux-x64': '.', 'win32-x64': '.' },
  },
  {
    name: 'dolt',
    version: '2.8.6',
    archives: {
      'linux-x64': {
        url: github('dolthub/dolt/releases/download/v2.8.6/dolt-linux-amd64.tar.gz'),
        sha256: '869924ec6a47681cef5d722015cb11e89582909fae6ea5b7403d445eadcd56d8',
      },
      'win32-x64': {
        url: github('dolthub/dolt/releases/download/v2.8.6/dolt-windows-amd64.zip'),
        sha256: '9d23c09d2a81afbe49b68dbe046f0721c93d013c7acf981a2a62dd68cd4f0480',
      },
    },
    bin: { 'linux-x64': 'dolt-linux-amd64/bin', 'win32-x64': 'dolt-windows-amd64/bin' },
  },
  {
    name: 'openspec',
    version: '2.4.2',
    archives: {
      'linux-x64': {
        url: github('Fission-AI/OpenSpec/releases/download/v2.4.2/openspec-linux-x64.tar.gz'),
        sha256: '4443afb24a83aa30750f7ea4c3baff4c9bf0873babc6f4548560003cd776e875',
      },
      'win32-x64': {
        url: github('Fission-AI/OpenSpec/releases/download/v2.4.2/openspec-windows-x64.zip'),
        sha256: '1d103610eb040b2223a57a7fbec0bb04256805415db4f7844aad84fff17e4f79',
      },
    },
    bin: { 'linux-x64': '.', 'win32-x64': '.' },
  },
]

/** Windows includes a tar that reads zip files. Git for Windows adds one that does not. */
const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : findProgram('tar')

async function install({ name, version, archives, bin }: Tool, platform: Platform, target: string): Promise<string> {
  const { url, sha256 } = archives[platform]
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not download ${url}: HTTP ${response.status}`)
  const archive = Buffer.from(await response.arrayBuffer())
  const actual = createHash('sha256').update(archive).digest('hex')
  if (actual !== sha256) throw new Error(`${url} has the wrong checksum.\nExpected ${sha256}\nReceived ${actual}`)

  const folder = join(target, `${name}-${version}`)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'archive'), archive)
  // A relative name: tar reads "C:" at the start of a path as a host.
  run(tar!, ['-xf', 'archive'], { cwd: folder, env: process.env })
  console.log(`${name} ${version}`)
  return join(folder, bin[platform])
}

await runCli(async () => {
  const [target, ...rest] = process.argv.slice(2)
  if (!target || rest.length > 0) throw new UserError('Usage: node scripts/test-data/install-tools.ts <folder>')
  const platform = `${process.platform}-${process.arch}`
  if (platform !== 'linux-x64' && platform !== 'win32-x64') {
    throw new UserError(`There are no pinned downloads for ${platform}. Install ${TOOLS.map(tool => `${tool.name} ${tool.version}`).join(', ')} yourself.`)
  }
  const folders = await Promise.all(TOOLS.map(tool => install(tool, platform, resolve(target))))
  if (process.env.GITHUB_PATH) appendFileSync(process.env.GITHUB_PATH, folders.map(folder => `${folder}\n`).join(''))
  else console.log(`\nAdd these folders to your PATH:\n\n${folders.join('\n')}`)
})

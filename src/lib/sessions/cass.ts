// What BeadSpec+ says about CASS. Checked against the public documentation of version 0.12.0 on
// 2026-12-24. The program itself was not run, because its licence excludes some companies.
import type { Place } from '../../components/setup/place'

export { SESSION_SEARCH_KEY } from './key'

export const CASS_SITE = 'https://cass-tool.com/'
export const CASS_LICENCE = 'https://github.com/Dicklesworthstone/coding_agent_session_search/blob/main/LICENSE'

export type System = 'mac' | 'windows' | 'linux'

interface InstallCommand { name: string; command: string; note?: string }

const HOMEBREW: InstallCommand = { name: 'With Homebrew', command: 'brew install dicklesworthstone/tap/cass' }
/** As the makers print it. */
const SCRIPT: InstallCommand = {
  name: 'With the script of the makers',
  command: 'curl -fsSL "https://raw.githubusercontent.com/Dicklesworthstone/coding_agent_session_search/main/install.sh?$(date +%s)" | bash -s -- --easy-mode --verify',
  note: 'The script is downloaded and runs at once. It puts the program into ~/.local/bin and compares its checksum.',
}

export const INSTALL: Record<System, readonly InstallCommand[]> = {
  mac: [{ ...HOMEBREW, note: 'For Macs with Apple silicon. For a Mac with an Intel processor there is no finished program.' }, SCRIPT],
  linux: [HOMEBREW, SCRIPT],
  windows: [{
    name: 'With Scoop',
    command: 'scoop bucket add dicklesworthstone https://github.com/Dicklesworthstone/scoop-bucket\nscoop install dicklesworthstone/cass',
  }],
}

/** Reads all sessions on the computer into the index. */
export const INDEX_COMMAND = 'cass index --full'

/** WSL is Linux. The system of an SSH host is not known, and most are Linux as well. */
export function systemOf(place: Place, platform = typeof navigator === 'undefined' ? '' : `${navigator.platform} ${navigator.userAgent}`): System {
  if (place.kind !== 'local') return 'linux'
  return /mac/i.test(platform) ? 'mac' : /win/i.test(platform) ? 'windows' : 'linux'
}

const AGENT_NAMES: Record<string, string> = {
  claude: 'Claude Code', claude_code: 'Claude Code', codex: 'Codex', cursor: 'Cursor', gemini: 'Gemini CLI',
  aider: 'Aider', opencode: 'OpenCode', cline: 'Cline', amp: 'Amp', copilot: 'Copilot',
}

/** The usual name of an agent. An unknown one is shown as CASS writes it. */
export const agentName = (slug: string) => AGENT_NAMES[slug.toLowerCase().replace(/-/g, '_')] ?? slug

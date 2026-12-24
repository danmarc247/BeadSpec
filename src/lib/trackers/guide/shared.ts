import { enterToken } from './copying'
import type { GuideProblem } from './types'

/** When the menus, permissions and limits were compared with the documentation of each service. */
export const GUIDE_CHECKED = '2026-12-23'

export type SystemId = 'windows' | 'macos' | 'linux'

export interface SystemSteps {
  readonly id: SystemId
  readonly name: string
  readonly steps: readonly string[]
  /** For the token, without writing it into the history of the shell. */
  readonly command: ((variable: string) => string) | null
  readonly note: string
}

export const TOKEN_KEPT = 'BeadSpec+ keeps a token that you enter in memory until you close the app. It never saves it. To avoid entering it again after each start, set the environment variable below. A token entered in BeadSpec+ takes precedence over the variable.'

export const SYSTEMS: readonly SystemSteps[] = [
  {
    id: 'windows',
    name: 'Windows',
    steps: [
      'Open the Start menu, search for **environment variables** and select **Edit environment variables for your account**.',
      'Under **User variables**, select **New**.',
      'Enter `{variable}` as the name and the token as the value. Confirm with **OK**.',
      'Close BeadSpec+ completely and start it again.',
    ],
    command: null,
    note: 'Windows stores the value unencrypted in your user account. BeadSpec+ for Windows reads the variables of Windows. `bd` inside WSL reads those of the Linux system there.',
  },
  {
    id: 'macos',
    name: 'macOS',
    steps: [
      'Run this command in Terminal, paste the token and press Enter. The token is not shown.',
      'Quit BeadSpec+ and open it again.',
    ],
    command: variable => `read -rs TOKEN && launchctl setenv ${variable} "$TOKEN"; unset TOKEN`,
    note: 'The variable is gone after a restart of the Mac. An `export` in `~/.zshrc` has no effect on apps that are opened from the Dock or Finder.',
  },
  {
    id: 'linux',
    name: 'Linux',
    steps: [
      'Run this command in a terminal, paste the token and press Enter. The token is not shown.',
      'Start BeadSpec+ from the same terminal.',
    ],
    command: enterToken,
    note: 'The variable is gone when the terminal closes. On desktops with systemd, the line `{variable}=token` in a file such as `~/.config/environment.d/beadspec.conf` keeps it. Make the file readable for you only, then sign out and in again.',
  },
]

export const TEST_STEPS = [
  'Save the connection. BeadSpec+ shows the host that will receive the token, and does not contact it yet.',
  'Select **Read from {tracker}**. BeadSpec+ sends requests only when you select this button.',
  'If it works, the page shows the number of issues, the host and the time. Otherwise a message names the problem.',
]

/** Certificates and proxies, the same for every service. */
export const NETWORK = [
  '**Address:** only `https://` is accepted, because the token would otherwise be readable on the way. Another port and a folder are possible, such as `https://company.example:8443/jira`.',
  '**Certificates of your company:** BeadSpec+ uses the certificates that the system trusts: the certificate store of Windows, the keychain of macOS, and the CA certificates of the Linux distribution. On Linux, `SSL_CERT_FILE` can name a PEM file to use in place of them.',
  '**Proxy:** BeadSpec+ uses `HTTPS_PROXY` and `NO_PROXY`, and otherwise the proxy address in the settings of Windows or macOS. A user name and password can be part of `HTTPS_PROXY`.',
  '**Not supported:** certificates that identify you to the server (mTLS), automatic proxy configuration (PAC files), proxies that need a Windows sign-in, and a sign-in page in front of the server.',
]

const TRUST = 'The authority of your company is missing on this computer. Ask your IT department for its certificate. On Windows it belongs in **Trusted Root Certification Authorities**, on macOS in the **System** keychain with **Always Trust**. On Debian and Ubuntu, copy the `.crt` file to `/usr/local/share/ca-certificates` and run `sudo update-ca-certificates`. On Fedora, copy it to `/etc/pki/ca-trust/source/anchors` and run `sudo update-ca-trust`.'

/** Problems that every service can have. */
export const commonProblems = (name: string, limit: string): GuideProblem[] => [
  {
    message: '... cannot be reached',
    causes: [
      'The host name is wrong. Compare it with the address in your browser.',
      'The server is reachable only inside the network of your company. Connect the VPN.',
      'Your network requires a proxy. Set `HTTPS_PROXY`, such as `http://proxy.company.example:8080`, and start BeadSpec+ again.',
    ],
  },
  { message: 'The certificate of ... is not accepted', causes: [TRUST, 'The certificate has expired or belongs to another host name. An administrator has to renew it.'] },
  { message: 'The proxy of your network asks for a sign-in', causes: ['Put the user name and password into `HTTPS_PROXY`: `http://user:password@proxy.company.example:8080`. Proxies that accept only a Windows sign-in do not work.'] },
  { message: `${name} sends BeadSpec+ to another address`, status: '301 to 308', causes: ['The address or the name of the project has changed, or a sign-in page of your company is in front of the server. BeadSpec+ does not follow redirects, so that the token reaches no other host.'] },
  { message: `${name} allows no more requests for now`, status: '429', causes: [`${limit} BeadSpec+ waits up to 10 seconds. After that, the message says when to try again, if ${name} names a time.`] },
  { message: `The answer does not look like ${name}`, causes: ['The address leads to another program, or a proxy or sign-in page answers in place of the server. Open the address in your browser.'] },
]

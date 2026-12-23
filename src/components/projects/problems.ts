import type { LocationProblem, LocationProblemKind } from '../../bindings'

/** What stands in the way, and what to do next. The original message is shown under "Technical details". */
export const PROBLEMS: Record<LocationProblemKind, { title: string; text: string }> = {
  address: {
    title: 'BeadSpec cannot use this address',
    text: 'Enter the whole path of a folder, such as /home/me/project or C:\\Users\\me\\project. For a folder on another computer, choose SSH above.',
  },
  folder_missing: {
    title: 'This folder does not exist there',
    text: 'Look for a typing mistake, also in upper and lower case. On a removable or network drive, check that the drive is connected.',
  },
  not_a_folder: {
    title: 'This is a file, not a folder',
    text: 'Choose the folder that holds your project. It is usually the one with a folder named .beads or openspec in it.',
  },
  no_permission: {
    title: 'You may not open this folder',
    text: 'Your user account has no right to read it. Ask the owner of the folder for access, or choose another folder.',
  },
  ssh_missing: {
    title: 'SSH is not installed on this computer',
    text: 'BeadSpec uses the SSH program of your system. Windows has it under Optional features as “OpenSSH Client”. Add it, then test again.',
  },
  host_key_unknown: {
    title: 'SSH has not met this computer before',
    text: 'BeadSpec never accepts a new computer for you. Run this command in a terminal and compare the fingerprint it shows with the one from the person who runs the computer. Answer yes only if both are the same. Then test again here.',
  },
  host_key_changed: {
    title: 'This computer looks different from last time',
    text: 'Its SSH key has changed. That happens after a new installation, but also when someone gets between you and it. Do not connect before the person who runs the computer has confirmed the change.',
  },
  not_signed_in: {
    title: 'The computer did not let you in',
    text: 'BeadSpec signs in with your own SSH keys and never asks for a password. If your key has a passphrase, add it to your SSH agent first. This command shows in a terminal whether signing in works.',
  },
  host_not_found: {
    title: 'No computer with this name was found',
    text: 'Check the spelling of the host. If it is only known inside a company network, connect to its VPN first.',
  },
  host_unreachable: {
    title: 'The computer does not answer',
    text: 'It may be switched off, or it may only accept connections from inside its network. Check that it is running and that your VPN is connected.',
  },
  wsl_missing: {
    title: 'WSL is not available on this computer',
    text: 'WSL runs Linux inside Windows. Install it from the Microsoft Store, restart BeadSpec, and look here again.',
  },
  distribution_missing: {
    title: 'This Linux distribution is not installed',
    text: 'It may have been removed or renamed. Choose one from the list, or install it again and come back.',
  },
  other: {
    title: 'BeadSpec could not look into this folder',
    text: 'Something unexpected was in the way. The technical details below say what. Nothing was changed.',
  },
}

/** Commands reject with a problem, but a broken connection to the backend rejects with something else. */
export function toProblem(error: unknown): LocationProblem {
  if (typeof error === 'object' && error !== null && 'kind' in error && String(error.kind) in PROBLEMS) return error as LocationProblem
  return { kind: 'other', detail: error instanceof Error ? error.message : String(error), command: null }
}

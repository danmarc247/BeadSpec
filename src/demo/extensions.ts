import type { ExtensionActionKind, ExtensionActionResult } from '../bindings'
import { BLOCKED_EXTENSION_IDS } from '../lib/extensions/catalogue'
import { fail, type CommandHandlers } from './ipc'

/** Demo mock handler for curated extension install/remove confirmations. Never executes real tools. */
export function createExtensionHandlers(
  requireWritable: (projectPath: string) => void,
): Pick<CommandHandlers, 'runExtensionAction'> {
  return {
    runExtensionAction: (
      projectPath: string,
      extensionId: string,
      action: ExtensionActionKind,
      confirmedCommand: string,
    ): ExtensionActionResult => {
      requireWritable(projectPath)
      const normalized = extensionId.trim().toLowerCase()
      if (!normalized) fail('Choose an extension first.')
      if ((BLOCKED_EXTENSION_IDS as readonly string[]).includes(normalized)) {
        fail(`Extension '${extensionId}' is blocked and cannot be installed or removed from BeadSpec+.`)
      }
      const command = confirmedCommand.trim()
      if (!command) fail('Review and confirm the exact command before continuing.')
      return {
        extension_id: extensionId,
        action,
        outcome: 'succeeded',
        message: action === 'install'
          ? `Demo: simulated install of ${extensionId}. No real tool was installed.`
          : `Demo: simulated removal of ${extensionId}. No real files were changed.`,
        command_preview: command,
      }
    },
  }
}

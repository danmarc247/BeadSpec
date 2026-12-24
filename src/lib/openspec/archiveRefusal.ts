/** Why OpenSpec refuses to archive a change, and what can be done about it. */
import type { CliProblem } from '../../bindings'

export interface ArchiveReason {
  /** The reason in plain words. Null when only OpenSpec's own message says it. */
  text: string | null
  /** Where the user finds what to correct. */
  show: { part: 'overview' | 'requirements'; label: string } | null
  /** Archives in spite of the reason. */
  force: { flag: 'no-validate' | 'skip-specs'; label: string; effect: string } | null
}

const SKIP_SPECS: ArchiveReason['force'] = {
  flag: 'skip-specs', label: 'Archive without changing the specs…',
  effect: 'The change moves into the archive. Its requirements do not get into the main specs. Choose this when the main specs are already right.',
}
const REQUIREMENTS: ArchiveReason['show'] = { part: 'requirements', label: 'Show the requirements' }

const REASONS: Record<string, ArchiveReason> = {
  archive_validation_failed: {
    text: 'The checks of this change found errors.',
    show: { part: 'overview', label: 'Show the checks' },
    force: {
      flag: 'no-validate', label: 'Archive without the checks…',
      effect: 'The requirements get into the main specs although the checks found errors. Later checks of these specs can fail.',
    },
  },
  archive_spec_update_failed: {
    text: 'A requirement of this change does not fit the main specs. Another change may have renamed or removed it.',
    show: REQUIREMENTS, force: SKIP_SPECS,
  },
  archive_spec_validation_failed: { text: 'A main spec would have errors after archiving.', show: REQUIREMENTS, force: SKIP_SPECS },
  archive_target_exists: {
    text: 'The archive already has a folder with today’s date and this name. Rename that folder, or archive the change on another day.',
    show: null, force: null,
  },
}

export const archiveReason = ({ code }: CliProblem): ArchiveReason => REASONS[code] ?? { text: null, show: null, force: null }

/** The reason as one text, for lists and prompts. */
export const describeRefusal = (refusal: CliProblem) =>
  [archiveReason(refusal).text, refusal.message].filter(Boolean).join('\n')

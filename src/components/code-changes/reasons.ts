import type { LinkReason, MentionPlace } from '../../bindings'

const PLACES: Record<MentionPlace, string> = {
  message: 'The commit message names',
  title: 'The title names',
  description: 'The description names',
  branch_name: 'The branch name contains',
}

export const shortHash = (hash: string) => hash.slice(0, 7)

/** Why a commit or pull request is listed. Each text states a fact that can be checked. */
export function reasonText(reason: LinkReason, item: 'commit' | 'pull'): string {
  switch (reason.kind) {
    case 'issue_id': return `${PLACES[reason.place]} ${reason.id}`
    case 'change_name': return `${PLACES[reason.place]} the change ${reason.slug}`
    case 'branch': return `${item === 'commit' ? 'On' : 'Comes from'} the branch ${reason.branch}, which is a label of the issue`
    case 'branch_merge': return `Merges the branch ${reason.branch}, which is a label of the issue`
    case 'external_ref': return `The issue has ${reason.reference} as its external reference`
    case 'change_files': return `Changes files in ${reason.folder}`
    case 'commit': return `Contains the linked commit ${shortHash(reason.hash)}`
  }
}

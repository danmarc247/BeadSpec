/** Describes what archiving does to a main spec, requirement by requirement. */
import type { SpecMerge } from '../../bindings'
import type { SpecLine } from './inline'
import { markdownLines } from './inline'
import { diffLines, type DiffLine } from './diff'
import { parseMainSpec, type DeltaOperation } from './parseSpec'
import { diffView, plainView, type RequirementView } from './review'

export interface MergedRequirement { name: string; operation: DeltaOperation; view: RequirementView }
export interface MergeSummary {
  id: string
  isNew: boolean
  isRemoved: boolean
  requirements: MergedRequirement[]
  /** Changed lines outside the requirements, such as the purpose. */
  purpose: DiffLine[]
}

export function summariseMerge({ id, before, after }: SpecMerge): MergeSummary {
  const [old, now] = [before, after].map(text => (text === null ? null : parseMainSpec(text)))
  const requirements: MergedRequirement[] = []
  const remaining = new Map(old?.requirements.map(requirement => [requirement.name, requirement]))
  for (const requirement of now?.requirements ?? []) {
    const previous = remaining.get(requirement.name)
    remaining.delete(requirement.name)
    if (!previous) requirements.push({ name: requirement.name, operation: 'added', view: plainView(requirement) })
    else if (previous.text.trimEnd() !== requirement.text.trimEnd()) {
      requirements.push({ name: requirement.name, operation: 'modified', view: diffView(previous, requirement) })
    }
  }
  for (const requirement of remaining.values()) {
    // A new name for the same body is a rename, not a loss and a gain.
    const body = (text: string) => text.split('\n').slice(1).join('\n').trim()
    const renamed = requirements.find(r => r.operation === 'added' && body(now!.requirements.find(n => n.name === r.name)!.text) === body(requirement.text))
    if (renamed) Object.assign(renamed, { operation: 'renamed', name: `${requirement.name} → ${renamed.name}` })
    else requirements.push({ name: requirement.name, operation: 'removed', view: plainView(requirement) })
  }
  const purposes = [old, now].map((spec): SpecLine[] => markdownLines(spec?.purpose ?? ''))
  return {
    id, isNew: before === null, isRemoved: after === null, requirements,
    purpose: diffLines(purposes[0], purposes[1]).filter(line => line.side !== 'same'),
  }
}

import type { WorkerFinding } from '../../bindings'

export type WorkerGroup = {
  worker: string
  findings: WorkerFinding[]
}

/** Groups by name. The findings of a group keep their order. */
export function groupFindings(findings: readonly WorkerFinding[]): WorkerGroup[] {
  const groups = new Map<string, WorkerFinding[]>()
  for (const finding of findings) {
    const workerFindings = groups.get(finding.worker) ?? []
    workerFindings.push(finding)
    groups.set(finding.worker, workerFindings)
  }

  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([worker, workerFindings]) => ({ worker, findings: workerFindings }))
}

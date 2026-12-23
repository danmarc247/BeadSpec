import { createContext } from 'react'
import type { SymbolHit, Task } from '../../bindings'

export interface MarkdownContextValue {
  symbols: ReadonlyMap<string, SymbolHit>
  issues: IssueIndex
  onOpenImpact?: (symbol: string) => void
}

/** The issues already loaded for a project, used to tell real ids from ordinary hyphenated words. */
export class IssueIndex {
  private readonly tasks = new Map<string, Task>()
  private readonly prefix: string | null = null

  constructor(lists: Task[][] = []) {
    for (const list of lists) for (const task of list) this.tasks.set(task.id, task)
    const first = this.tasks.keys().next().value
    if (first) this.prefix = first.slice(0, first.lastIndexOf('-') + 1)
  }

  get(id: string) {
    return this.tasks.get(id)
  }

  /** Lists usually leave out closed issues, so an id with the project prefix and a digit counts as well. */
  isIssue(id: string) {
    if (this.tasks.has(id)) return true
    return this.prefix !== null && id.startsWith(this.prefix) && /^[a-z]*\d[a-z0-9]*(\.\d+)*$/.test(id.slice(this.prefix.length))
  }
}

export const MarkdownContext = createContext<MarkdownContextValue>({ symbols: new Map(), issues: new IssueIndex() })
/** True inside a link, where nested controls are not allowed. */
export const InsideLinkContext = createContext(false)

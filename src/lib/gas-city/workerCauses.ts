import type { StuckWorker } from '../../bindings'

export interface WorkerCause {
  id: 'database' | 'git' | 'model' | 'question' | 'task'
  title: string
  /** The data says so. Everything else is only possible. */
  isFound: boolean
  manager: string
  developer: string
  /** What to look at or change, for a developer. */
  steps: ReadonlyArray<{ label: string; session?: 'attach' | 'peek'; gc?: readonly string[]; text?: string }>
}

const RULES_FILE = 'Add to ~/.codex/rules/default.rules, or to the rules folder in the worker’s CODEX_HOME'
export const DATABASE_RULES = 'prefix_rule(pattern=["gc"], decision="allow")\nprefix_rule(pattern=["bd"], decision="allow")'
export const GIT_RULES = 'prefix_rule(pattern=["git", "add"], decision="allow")\nprefix_rule(pattern=["git", "commit"], decision="allow")'
export const MODEL_SETTING = '[providers.codex]\nbase = "builtin:codex"\n\n[providers.codex.option_defaults]\nmodel = "a-model-of-your-account"'

/**
 * Why a worker may not get on with its task. gc knows only that it does not. The list comes from
 * a real run in which each of the Codex causes occurred (Codex 0.180 and gc 1.5.3 on Linux).
 */
export function workerCauses({ problem, is_codex, sandboxed, model, evidence }: StuckWorker): WorkerCause[] {
  const mayBeCodex = is_codex !== false
  const mayBeSandboxed = mayBeCodex && sandboxed !== false
  /** Said about Codex. `is_codex` is null when nothing says which tool the worker runs. */
  const ofCodex = (text: string) => is_codex === null ? `If the worker runs Codex: ${text}` : text.charAt(0).toUpperCase() + text.slice(1)
  const isUnreadable = evidence.includes('task_unreadable')
  const isReadOnly = evidence.includes('git_read_only')

  const database: WorkerCause = {
    id: 'database',
    title: 'The worker cannot read its tasks',
    isFound: isUnreadable,
    manager: 'The worker is told that there is nothing to do, although there is. A developer has to give it access to the task list.',
    developer: [
      isUnreadable && 'Gas City could not read the task when the worker stopped.',
      mayBeSandboxed
        ? `${ofCodex('the Codex sandbox can keep `bd` from opening the Beads database.')} \`gc hook\` then answers that there is no work. These rules let gc and bd run outside the sandbox. Nothing limits them there, and both can start other programs.`
        : 'Check whether the Beads database runs and whether the worker may open it.',
    ].filter(Boolean).join(' '),
    steps: mayBeSandboxed ? [{ label: RULES_FILE, text: DATABASE_RULES }] : [{ label: 'Look for problems with the database', gc: ['doctor'] }],
  }
  const git: WorkerCause = {
    id: 'git',
    title: 'The worker cannot save its work in Git',
    isFound: isReadOnly,
    manager: 'It may have done the work, but it is not allowed to save it. A developer has to allow that.',
    developer: [
      isReadOnly && 'The worker wrote to you that `.git` is read-only.',
      `${ofCodex('the Codex sandbox protects `.git`, so `git add` and `git commit` fail.')} These rules let both run outside the sandbox, with the Git hooks of the project. A rule only helps if every part of a chained command has one: \`git add … && git commit …\` worked, the same with \`git status\` at the end did not.`,
    ].filter(Boolean).join(' '),
    steps: [{ label: RULES_FILE, text: GIT_RULES }],
  }
  const chosen: WorkerCause = {
    id: 'model',
    title: 'Its account cannot use the model',
    isFound: false,
    manager: 'The coding tool may refuse the chosen AI model, or it may not be signed in. A developer can see that in the session and choose another model.',
    developer: `The coding tool then shows an error in its terminal and waits. ${model ? `This worker is set to \`${model}\`.` : 'Gas City does not say which model this worker uses.'} Choose one that the account can use, and check that the tool is signed in.`,
    steps: [
      { label: 'See what the session shows', session: 'peek' },
      ...(mayBeCodex ? [{ label: 'Choose the model for Codex in the city’s city.toml', text: MODEL_SETTING }] : []),
    ],
  }
  const question: WorkerCause = {
    id: 'question',
    title: 'It asks something in its terminal',
    isFound: false,
    manager: 'Some questions can only be seen in the session itself. A developer can open it and answer.',
    developer: mayBeCodex
      ? 'Gas City does not report every question. Codex asks “Hooks need review” when hooks are new or changed. Read them before you trust them: trusted hooks can run outside the sandbox.'
      : 'Gas City does not report every question. Open the session to see whether it waits for you.',
    steps: [{ label: 'Open the session', session: 'attach' }],
  }
  const task: WorkerCause = {
    id: 'task',
    title: 'The task cannot be done as it is described',
    isFound: false,
    manager: 'Something may be missing or unclear. Look for mail from the worker, and add to the task what it needs.',
    developer: 'Something may be missing or unclear. Read the worker’s mail and the end of its session, then add to the task what it needs.',
    steps: [{ label: 'See what the session shows', session: 'peek' }],
  }

  const causes = problem === 'unfinished' ? [...(mayBeSandboxed || isReadOnly ? [git] : []), task, question]
    : problem === 'replaced' ? [database, chosen, question]
    : [chosen, question, database]
  return causes.sort((a, b) => Number(b.isFound) - Number(a.isFound))
}

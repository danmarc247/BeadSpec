import type { QueryClient } from '@tanstack/react-query'
import type { Task, TasksResponse } from '../bindings'

/** The list with every issue of a project. Longer keys that start like this hold parts of it. */
export const issueListKey = (project: string | null | undefined) => ['tasks', project] as const

/** Every issue of a project, if the list is loaded already. Never starts a load. */
export const loadedIssueList = (client: QueryClient, project: string | null | undefined): Task[] | undefined =>
  client.getQueryData<TasksResponse>(issueListKey(project))?.tasks

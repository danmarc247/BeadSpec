import type { IncomingHttpHeaders } from 'node:http'
import type { IssueStore, MockIssue } from './store.ts'

export interface ApiCall {
  method: string
  path: string
  query: URLSearchParams
  body: unknown
}

export interface Reply {
  status: number
  headers?: Record<string, string>
  body?: unknown
}

/** The part of a service that bd uses, in the format of that service. */
export interface TrackerApi {
  /** Address to give to bd. */
  endpoint: string
  /** Web address of an issue, which bd stores in the bead. */
  webUrl(issue: MockIssue): string
  /** The credential in the request, or null if there is none in the form the service expects. */
  credential(headers: IncomingHttpHeaders): string | null
  handle(call: ApiCall): Reply
  /** An error in the format of the service. */
  error(status: number, message: string): Reply
  /** Whether a request changes something. */
  isWrite(call: ApiCall): boolean
}

export interface ApiContext {
  store: IssueStore
  origin: string
  /** Largest number of issues on a page, whatever the client asks for. */
  pageSize: number
  /** GitHub Enterprise: web addresses do not contain "github.com". */
  enterprise: boolean
  /** Jira Data Center: only a personal access token, and only version 2 of the API. */
  dataCenter: boolean
}

/** Values of a JSON object from outside, or an empty object. */
export const asObject = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}

export const asText = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

export const asTexts = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.filter(entry => typeof entry === 'string') : undefined

/** The fields that have a value, so that a missing field leaves an issue as it is. */
export const given = <T extends object>(fields: T): { [Key in keyof T]?: Exclude<T[Key], undefined> } =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as { [Key in keyof T]?: Exclude<T[Key], undefined> }

export function bearer(headers: IncomingHttpHeaders): string | null {
  return /^Bearer (.+)$/.exec(headers.authorization ?? '')?.[1] ?? null
}

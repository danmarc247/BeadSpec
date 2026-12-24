/** Sent by the Quick Capture window to open an issue in the main window. */
export const OPEN_ISSUE_EVENT = 'quick-capture://open-issue'

export interface OpenIssuePayload {
  id: string
  /** The issue is opened only if the main window still shows this project. */
  project: string | null
}

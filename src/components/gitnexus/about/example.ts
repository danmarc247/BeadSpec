/**
 * What GitNexus 1.6.12 answered for "gitnexus impact createReservation" in the code of Harbor, the
 * invented marina app of the examples. A test compares this with the recorded answer.
 */
export const EXAMPLE = {
  target: { name: 'createReservation', file: 'src/api/reservations.ts' },
  risk: 'LOW',
  /** Nearest first: each step calls something in the step before. */
  callers: [
    [
      { name: 'handlePost', file: 'src/api/routes.ts' },
      { name: 'importSpreadsheet', file: 'src/jobs/importSpreadsheet.ts' },
    ],
    [{ name: 'handleRequest', file: 'src/api/routes.ts' }],
  ],
} as const

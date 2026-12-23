/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Set by scripts/test-data/dev.ts. */
  readonly VITE_TEST_DATA?: string
}

declare module '@fontsource-variable/inter'

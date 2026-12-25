export type CreditCategory = 'all' | 'authors' | 'tools' | 'frontend' | 'rust'

export interface CreditAppInfo {
  name: string
  version: string
  license: string
  repository: string
  originalRepository: string
  noticesPath: string
}

export interface CreditAuthor {
  name: string
  role: string
  copyright: string
  license: string
  url: string
}

export interface CreditTool {
  name: string
  author: string
  license: string
  url: string
  role: string
  note?: string
  noncommercialOrClosed?: boolean
}

export interface CreditLibrary {
  name: string
  version: string
  license: string
  url: string
  author?: string
  direct?: boolean
  note?: string
}

export interface CreditsManifest {
  app: CreditAppInfo
  authors: CreditAuthor[]
  tools: CreditTool[]
  frontend: CreditLibrary[]
  rust: CreditLibrary[]
}

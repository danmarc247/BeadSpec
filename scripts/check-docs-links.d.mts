export interface DocsLinkError {
  file: string
  line: number
  kind: 'link' | 'image'
  target: string
  reason: string
}

export interface DocsLinkReport {
  filesChecked: number
  linksChecked: number
  errors: DocsLinkError[]
}

export interface MarkdownReference {
  kind: 'link' | 'image'
  target: string
  line: number
}

export function headingSlugs(rawHeading: string): Set<string>
export function collectHeadingSlugs(markdown: string): Set<string>
export function extractMarkdownReferences(markdown: string): MarkdownReference[]
export function extractVitePressConfigRefs(configText: string): { base: string; refs: MarkdownReference[] }
export function collectMarkdownFiles(rootDir: string): string[]
export function checkDocsLinks(options: { rootDir: string }): DocsLinkReport

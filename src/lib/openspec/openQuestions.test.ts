import { describe, expect, it } from 'vitest'
import { findQuestions } from './openQuestions'

const DOCUMENTS = import.meta.glob<string>('/openspec/changes/**/{design,proposal}.md', { query: '?raw', import: 'default', eager: true })
const find = (text: string) => findQuestions('design.md', text).map(({ question, answer }) => [question, answer])
const inDocument = (part: string) => {
  const [path, text] = Object.entries(DOCUMENTS).find(([name]) => name.includes(part))!
  return findQuestions(path, text)
}

describe('findQuestions', () => {
  it('reads the documents of this repository', () => {
    for (const part of ['ui-accessibility-pass/design', 'app-tooltip-system/design', 'ui-primitive-migration/design', 'openspec-task-mapping-and-sync/design']) {
      expect(inDocument(part), part).toEqual([])
    }
    const answered = (part: string) => inDocument(part).map(q => q.answer !== null)
    expect(answered('multi-tab-task-detail-workspace/design')).toEqual([true, true, true])
    expect(answered('app-refresh-settings/design')).toEqual([true, true])
    expect(answered('ui-light-mode/design')).toEqual([true, true])
    expect(answered('bd-human-queue/design')).toEqual([false, false])
    expect(answered('openspec-spec-panel/design')).toEqual([false, false, false])
    expect(inDocument('app-refresh-settings/design')[1]).toMatchObject({
      question: 'Should binary path overrides be per-project or global?',
      answer: 'global, for simplicity. Revisit if multi-project deployments need different CLIs.',
    })
  })

  it('reads checkboxes, crossed-out items, headings and paragraphs', () => {
    expect(find('## Open Questions\n\n- [x] Port?\n- [ ] Host?\n- ~~Name?~~ harbor\n')).toEqual([
      ['Port?', 'Ticked off'], ['Host?', null], ['Name?', 'harbor'],
    ])
    expect(find('## Questions\n\n### Which port?\n\nMaybe 80.\n\n### Which host?\n\n**Decision:** local\n\n## Risks\n\n- none')).toEqual([
      ['Which port? Maybe 80.', null], ['Which host?', 'local'],
    ])
    expect(find('# 4. Unresolved questions\nDo we need it?\nReally?\n\n- And this?\n  - with detail')).toEqual([
      ['Do we need it? Really?', null], ['And this? with detail', null],
    ])
  })

  it('stops at the next section and skips code', () => {
    expect(find('### Open questions\n- A?\n\n```\n- not this\n```\n\n### Next\n- not that')).toEqual([['A?', null]])
    expect(find('## Goals\n- Which goals?\n')).toEqual([])
  })

  it('reports the line', () => {
    expect(findQuestions('p', '# T\n\n## Open Questions\n\n- A?')[0].line).toBe(4)
  })
})

import { describe, expect, it } from 'vitest'
import { folderName, hashesIn, issuesNamedIn, markedPieces } from './references'

describe('what a session names', () => {
  it('finds whole issue IDs only', () => {
    const ids = new Set(['hb-1', 'hb-1.2', 'hb-7'])
    const texts = ['Work on hb-1.2, then (hb-1).', 'hb-12, my-hb-7 and hb-7-old are others. hb-1.2 again']
    expect(issuesNamedIn(texts, ids)).toEqual(['hb-1.2', 'hb-1'])
  })

  it('finds what can be a commit, once', () => {
    expect(hashesIn(['Fixed in 957a331 and 957a331.', `See ${'0a'.repeat(20)}`])).toEqual(['957a331', '0a'.repeat(20)])
    expect(hashesIn(['1234567 deadbeef 12ab34 957A331x face', '0a'.repeat(30)])).toEqual([])
    expect(hashesIn([Array.from({ length: 80 }, (_, i) => `abc${1000 + i}`).join(' ')])).toHaveLength(50)
  })
})

describe('markedPieces', () => {
  it('splits at the marks of a match', () => {
    expect(markedPieces('the **lock** is **held**')).toEqual([
      { text: 'the ', isMatch: false }, { text: 'lock', isMatch: true }, { text: ' is ', isMatch: false }, { text: 'held', isMatch: true },
    ])
    expect(markedPieces('2 ** 3')).toEqual([{ text: '2 ** 3', isMatch: false }])
    expect(markedPieces('')).toEqual([])
  })
})

describe('folderName', () => {
  it('reads the paths of every system', () => {
    expect(['/home/dev/harbor/', 'C:\\work\\harbor', 'harbor', '/'].map(folderName)).toEqual(['harbor', 'harbor', 'harbor', '/'])
  })
})

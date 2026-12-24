import { describe, expect, it } from 'vitest'
import { isComplete, OWN_EDITOR, readEditorChoice } from './editorChoice'

describe('the chosen editor', () => {
  it('is read as it was saved, and anything else is no choice', () => {
    const own = { kind: 'own', program: '/opt/my editor', arguments: '+{line} {file}' }
    expect(readEditorChoice(own)).toEqual(own)
    expect(readEditorChoice({ kind: 'found', id: 'zed', more: 1 })).toEqual({ kind: 'found', id: 'zed' })
    for (const raw of [undefined, null, 'zed', {}, { kind: 'found' }, { kind: 'own', program: 1, arguments: '' }]) {
      expect(readEditorChoice(raw)).toBeNull()
    }
  })

  it('is used only when it can open a file', () => {
    expect(isComplete({ kind: 'found', id: 'zed' })).toBe(true)
    expect(isComplete({ ...OWN_EDITOR, program: '/usr/bin/vi' })).toBe(true)
    expect(isComplete(OWN_EDITOR)).toBe(false)
    expect(isComplete({ ...OWN_EDITOR, program: '/usr/bin/vi', arguments: '--wait' })).toBe(false)
    expect(isComplete(null)).toBe(false)
  })
})

import { expect, it } from 'vitest'
import { sessionFacts } from './session'

it('names what is known about a session', () => {
  expect(sessionFacts('{"tasks": 4, "agents": "2", "status": "saved"}')).toEqual([['Status', 'saved'], ['Tasks', '4'], ['Agents', '2']])
})

it('leaves out empty and nested values, which the raw data still has', () => {
  expect(sessionFacts('{"tasks": null, "agents": "", "memory_entries": 12, "topology": {"kind": "mesh"}}')).toEqual([['Memory entries', '12']])
  for (const metadata of [null, '', 'text', '[1]', 'null', '3']) expect(sessionFacts(metadata)).toEqual([])
})

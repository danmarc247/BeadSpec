import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (folder: string, name: RegExp) =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .map(path => path.replace(/\\/g, '/'))
    .filter(path => name.test(path))
    .map(path => ({ path, text: readFileSync(`${folder}/${path}`, 'utf8') }))

const frontend = read('src', /\.tsx?$/).filter(({ path }) => !/\.test\.tsx?$|__tests__\/|^test\/|^demo\//.test(path))
const backend = read('src-tauri/src', /\.rs$/).map(({ text }) => text).join('\n')

describe('events', () => {
  it('that the app listens for are sent somewhere', () => {
    const sentByWindows = new Set(frontend.flatMap(({ text }) => [...text.matchAll(/\b(?:emit\(|emitTo\([^,]+,)\s*['"]([^'"]+)/g)].map(match => match[1])))
    const heard = frontend.flatMap(({ path, text }) =>
      [...text.matchAll(/\b(?:listen|onAppEvent)(?:<[^(]*>)?\(\s*['"]([^'"]+)/g)].map(match => ({ path, name: match[1] })))
    expect(heard.length).toBeGreaterThan(5)
    expect(heard.filter(({ name }) => !sentByWindows.has(name) && !backend.includes(`"${name}"`))).toEqual([])
  })
})

it('the docs site has the pictures that its configuration names', () => {
  const config = readFileSync('docs-site/.vitepress/config.ts', 'utf8')
  const base = /base: '(.+)\/'/.exec(config)![1]
  const pictures = [...config.matchAll(/'(\/[^']+\.(?:ico|png|svg))'/g)].map(match => match[1].replace(base, ''))
  expect(pictures).toHaveLength(4)
  expect(pictures.filter(path => !existsSync(`docs-site/public${path}`))).toEqual([])
})

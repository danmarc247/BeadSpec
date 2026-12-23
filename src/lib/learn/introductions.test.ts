import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { commandsIn, problemWith } from '../help/__fixtures__/recordedCli'
import { findTopic, wordingFor, type HelpAudience, type Wording } from '../help'
import { CODE_WORDS } from '../toolFacts/managerWords'
import { INTRODUCTIONS, introductionsFor, stepsFor, type Introduction, type Step } from './index'
import type { Mark } from './sample'

const AUDIENCES: readonly HelpAudience[] = ['manager', 'developer']
const everyStep = (audience: HelpAudience) =>
  introductionsFor(audience).flatMap(intro => stepsFor(intro, audience).map(step => ({ intro, step, name: `${intro.id}.${step.id}` })))
const textsOf = (audience: HelpAudience, { title, text, task, done }: Step) => [title, text, task, done].map(part => wordingFor(part, audience))
const words = (text: string) => text.split(/\s+/).length

describe('introductions', () => {
  it('have four to eight steps for each reader, with ids of their own', () => {
    for (const audience of AUDIENCES) for (const intro of introductionsFor(audience)) {
      const steps = stepsFor(intro, audience)
      expect(steps.length, intro.id).toBeGreaterThanOrEqual(4)
      expect(steps.length, intro.id).toBeLessThanOrEqual(8)
      expect(new Set(steps.map(step => step.id)).size).toBe(steps.length)
      expect(steps[steps.length - 1].id, intro.id).toBe('check')
    }
  })

  it.each(AUDIENCES)('are complete and short for a %s', audience => {
    for (const { step, name } of everyStep(audience)) {
      const [title, text, task, done] = textsOf(audience, step)
      for (const part of [title, text, task, done]) expect(part.trim(), name).not.toBe('')
      expect(words(title), `${name}: ${title}`).toBeLessThanOrEqual(9)
      expect(words(text), `${name}: ${text}`).toBeLessThanOrEqual(62)
      expect(words(task), `${name}: ${task}`).toBeLessThanOrEqual(22)
      expect(words(done), `${name}: ${done}`).toBeLessThanOrEqual(48)
    }
  })

  it('keep code away from managers', () => {
    expect(introductionsFor('manager').map(intro => intro.id)).toEqual(['beads', 'openspec', 'agents', 'gas-city', 'trackers'])
    const texts = introductionsFor('manager').flatMap((intro: Introduction) => [
      wordingFor(intro.title, 'manager'), wordingFor(intro.about, 'manager'), intro.sample ?? '',
      ...stepsFor(intro, 'manager').flatMap(step => textsOf('manager', step)),
    ])
    expect(texts.filter(text => CODE_WORDS.test(text) || text.includes('`'))).toEqual([])
  })

  it('never claim that a tool records an approval', () => {
    const texts = AUDIENCES.flatMap(audience => everyStep(audience).flatMap(({ step }) => textsOf(audience, step)))
    expect(texts.filter(text => /approved|approval/i.test(text))).toEqual([])
  })

  it('use no advertising', () => {
    const slogans = /seamless|powerful|unlock|effortless|simply|easily|robust|magic|game.?chang|next.level|empower|streamline/i
    const all: Wording[] = INTRODUCTIONS.flatMap(intro => [intro.title, intro.about, ...intro.steps.flatMap(step => [step.title, step.text, step.task, step.done])])
    expect(all.filter(text => AUDIENCES.some(audience => slogans.test(wordingFor(text, audience))))).toEqual([])
  })

  it('show only commands that the recorded tools have', () => {
    const steps = everyStep('developer').map(({ step }) => step)
    const commands = [
      ...steps.flatMap(step => (step.commands ?? []).map(entry => entry.command)),
      ...steps.flatMap(step => textsOf('developer', step).flatMap(commandsIn)),
    ]
    expect(commands.length).toBeGreaterThan(25)
    expect(commands.map(problemWith).filter(Boolean)).toEqual([])
  })

  it('point to help that the reader may see', () => {
    for (const audience of AUDIENCES) for (const { step, name } of everyStep(audience)) expect(findTopic(step.topic, audience), name).toBeDefined()
  })

  // tests/ui/learn.ui.ts goes through every step in the app. This one is faster and names the mark.
  it('point only at parts that the app has', () => {
    const source = globSync('src/components/**/*.tsx', { cwd: process.cwd() }).map(path => readFileSync(path, 'utf8')).join('\n')
    const marks: Mark[] = INTRODUCTIONS.flatMap(intro => intro.steps.flatMap(step => [step.place.mark, ...(step.goal.type === 'visible' ? [step.goal.mark] : [])]))
    const missing = marks.map(mark => mark.tour).filter(tour => ![`tour="${tour}"`, `'${tour}'`].some(text => source.includes(text)))
    expect(missing).toEqual([])
  })
})

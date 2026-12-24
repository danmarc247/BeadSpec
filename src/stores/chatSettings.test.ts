// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest'
import { CHAT_SETTINGS_KEY } from '../lib/chat/useCases'
import '../test/renderApp'
import { changeProgress, finishChatSetup, leaveChatSetup, NEW_PROGRESS, openChatSetup, setChatEnabled, useChatSettings } from './chatSettings'

const CITY = '/work/port-city'
const saved = () => JSON.parse(localStorage.getItem(CHAT_SETTINGS_KEY) ?? '{}').state

beforeEach(() => useChatSettings.setState({ enabled: false, cities: {}, open: null, shown: false }))

it('is off at first', () => expect(useChatSettings.getInitialState().enabled).toBe(false))

it('goes on where the setup was closed', () => {
  openChatSetup(CITY)
  changeProgress(CITY, { step: 'tokens', app: 'slack', understood: true })
  leaveChatSetup()
  expect(saved().cities[CITY]).toEqual({ ...NEW_PROGRESS, step: 'tokens', understood: true })
  openChatSetup(CITY)
  expect(useChatSettings.getState().cities[CITY].step).toBe('tokens')
})

it('starts from the beginning after it was finished, and keeps the confirmation', () => {
  changeProgress(CITY, { step: 'test', understood: true })
  finishChatSetup(CITY)
  expect(useChatSettings.getState().cities[CITY]).toMatchObject({ step: 'use', understood: true })
})

it('saves only the switch and the step', () => {
  setChatEnabled(true)
  openChatSetup(CITY, 'tokens')
  expect(Object.keys(saved()).sort()).toEqual(['cities', 'enabled'])
  expect(Object.keys(saved().cities[CITY]).sort()).toEqual(['app', 'step', 'understood', 'useCase'])
})

it('closes the setup when it is switched off', () => {
  openChatSetup(CITY)
  setChatEnabled(false)
  expect(useChatSettings.getState().open).toBeNull()
})

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { draftStorage } from '../lib/draftStorage'

export const CITY_BUDGET_STORAGE_KEY = 'beadspec:gas-city-budget'

export interface CityBudgetState {
  /** Daily spend cap in USD. `null` means spend guardrails are off. */
  dailyBudgetUsd: number | null
  /** When true, BeadSpec+ suspends a running city once per day if spend reaches the cap. */
  autoSuspendOnBudget: boolean
  /** Last YYYY-MM-DD date auto-suspend fired, keyed by city path. */
  lastSuspendedDate: Record<string, string>
  setDailyBudgetUsd: (dailyBudgetUsd: number | null) => void
  setAutoSuspendOnBudget: (autoSuspendOnBudget: boolean) => void
  markCitySuspendedToday: (cityPath: string, todayKey: string) => void
}

export const useCityBudgetStore = create<CityBudgetState>()(persist(
  set => ({
    dailyBudgetUsd: null,
    autoSuspendOnBudget: false,
    lastSuspendedDate: {},
    setDailyBudgetUsd: dailyBudgetUsd => set({ dailyBudgetUsd }),
    setAutoSuspendOnBudget: autoSuspendOnBudget => set({ autoSuspendOnBudget }),
    markCitySuspendedToday: (cityPath, todayKey) => set(state => ({
      lastSuspendedDate: { ...state.lastSuspendedDate, [cityPath]: todayKey },
    })),
  }),
  {
    name: CITY_BUDGET_STORAGE_KEY,
    version: 1,
    storage: draftStorage(),
    partialize: ({ dailyBudgetUsd, autoSuspendOnBudget, lastSuspendedDate }) => ({
      dailyBudgetUsd,
      autoSuspendOnBudget,
      lastSuspendedDate,
    }),
  },
))

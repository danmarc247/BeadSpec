import type { QueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { useToastStore } from '../../../stores/toasts'
import { GAS_CITY_KEY } from '../useGasCity'

interface Power { on: boolean; error: string | null }

/** Cities that start or stop now, and the last failure. It takes minutes, so it outlives the view. */
const useStore = create<{ cities: Partial<Record<string, Power>> }>(() => ({ cities: {} }))

const set = (city: string, power: Power | undefined) => useStore.setState(({ cities }) => ({ cities: { ...cities, [city]: power } }))

export const useCityPower = (city: string) => useStore(state => state.cities[city])

export async function powerCity(client: QueryClient, city: string, on: boolean, done: string) {
  const { cities } = useStore.getState()
  if (cities[city] && !cities[city].error) return
  set(city, { on, error: null })
  try {
    await unwrap(commands.powerCity(city, on))
    await client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
    set(city, undefined)
    useToastStore.getState().add({ message: done, done: true })
  } catch (error) {
    set(city, { on, error: errorMessage(error) })
    void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
  }
}

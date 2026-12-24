import { create } from 'zustand'

/** Work to hand to a city. The project is fixed when the dialog opens. */
export interface DispatchRequest {
  project: string
  /** Slug of an OpenSpec change. All of its issues are offered. */
  change: string | null
  issues: string[]
  /** Names the convoy that groups the issues. */
  title: string
}

interface CityDispatchState {
  request: DispatchRequest | null
}

export const useCityDispatch = create<CityDispatchState>(() => ({ request: null }))

export const openCityDispatch = (request: DispatchRequest) => useCityDispatch.setState({ request })
export const closeCityDispatch = () => useCityDispatch.setState({ request: null })

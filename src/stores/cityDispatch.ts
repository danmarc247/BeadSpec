import { create } from 'zustand'

/** Work to hand to a city. The project is fixed when the dialog opens. */
export interface DispatchRequest {
  project: string
  /** Slug of an OpenSpec change. All of its issues are offered. */
  change: string | null
  issues: string[]
  /** Names the convoy that groups the issues. */
  title: string
  /** The convoy that they are in already. Without it, a new one is made. */
  convoy?: string
}

/** A new convoy, without sending anything. */
export interface ConvoyRequest {
  project: string | null
  /** Null for the city of the project. */
  city: string | null
  issues: { id: string; title: string }[]
}

interface CityDispatchState {
  request: DispatchRequest | null
  convoy: ConvoyRequest | null
}

export const useCityDispatch = create<CityDispatchState>(() => ({ request: null, convoy: null }))

export const openCityDispatch = (request: DispatchRequest) => useCityDispatch.setState({ request })
export const closeCityDispatch = () => useCityDispatch.setState({ request: null })
export const openConvoyRequest = (convoy: ConvoyRequest) => useCityDispatch.setState({ convoy })
export const closeConvoyRequest = () => useCityDispatch.setState({ convoy: null })

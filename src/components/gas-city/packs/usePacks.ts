import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CitySummary, PackCatalogue, PackImport, PackLookup, PackRef } from '../../../bindings'
import { useSetAppState } from '../../../contexts/HashStateContext'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { useToast } from '../../../stores/toasts'
import { GAS_CITY_KEY } from '../useGasCity'
import { newestRef, packKey } from './packModel'

export const CATALOGUE = [GAS_CITY_KEY, 'pack-catalogue']
const HOUR = 60 * 60_000

/** The public registry and the own ones. The first use of it makes the first request. */
export function useCatalogue() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: CATALOGUE, queryFn: () => unwrap(commands.getPackCatalogue(false)), staleTime: HOUR, refetchOnWindowFocus: false, retry: false })
  const refresh = useMutation({
    mutationFn: () => unwrap(commands.getPackCatalogue(true)),
    onSuccess: async (answer: PackCatalogue) => {
      client.setQueryData(CATALOGUE, answer)
      // A pack that could not be read without a network may be readable now.
      await client.invalidateQueries({ queryKey: [GAS_CITY_KEY, 'pack-contents'] })
    },
  })
  return { query, refresh }
}

const NONE: ReadonlyMap<string, PackLookup> = new Map()

/** What is in these packs, by `packKey`. */
export function useContents(refs: readonly PackRef[]) {
  const keys = refs.map(packKey)
  const query = useQuery({
    queryKey: [GAS_CITY_KEY, 'pack-contents', keys],
    queryFn: async () => new Map((await unwrap(commands.readPackContents([...refs]))).map(lookup => [packKey(lookup), lookup])),
    enabled: refs.length > 0,
    staleTime: HOUR,
    refetchOnWindowFocus: false,
    retry: false,
  })
  return { lookups: query.data ?? NONE, loading: query.isLoading, failed: query.isError }
}

/** The packs that a pack brings in, which can run things too. */
export function useBroughtIn(imports: readonly PackImport[]) {
  const { lookups, loading } = useContents(imports.flatMap(({ source, commit }) => (commit ? [{ source, commit, hash: null }] : [])))
  return {
    packs: imports.map(entry => ({ ...entry, contents: entry.commit ? lookups.get(packKey({ source: entry.source, commit: entry.commit }))?.contents ?? null : null })),
    loading,
  }
}

export function useNewestContents(catalogue: PackCatalogue | undefined) {
  return useContents(useMemo(() => catalogue?.packs.map(newestRef) ?? [], [catalogue]))
}

/** The packs of a city. Reads its files and starts nothing. */
export function useCityPacks(city: CitySummary | null) {
  return useQuery({
    queryKey: [GAS_CITY_KEY, 'packs', city?.path],
    queryFn: () => unwrap(commands.listCityPacks(city!.path)),
    enabled: city !== null && city.state !== 'missing',
    retry: false,
  })
}

/** Takes back the last change of the packs of a city. */
export function useUndoPackChange(city: CitySummary) {
  const client = useQueryClient()
  const { toast } = useToast()
  return useMutation({
    mutationFn: () => unwrap(commands.undoPackChange(city.path)),
    onSettled: () => client.invalidateQueries({ queryKey: [GAS_CITY_KEY] }),
    onSuccess: ({ broken }) => toast(broken === null ? 'Change undone' : `Change undone. The city still has a problem: ${broken}`),
    onError: error => toast(`Not undone: ${errorMessage(error)}`),
  })
}

/** Opens the page of one pack from anywhere, by its id. In the public registry, this is its name, such as `slack-full`. Null opens the list. */
export function useOpenPack() {
  const setState = useSetAppState()
  return (id: string | null) => setState({ view: 'gascity', gasCityTab: 'packs', gasCityPack: id ?? undefined })
}

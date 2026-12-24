import { useCity } from '../shared/cityContext'
import { PacksPage } from './PacksPage'

/** The packs of the open city, and the registry. */
export function PacksTab() {
  const { city, gc } = useCity()
  return <PacksPage city={city} gc={gc} />
}

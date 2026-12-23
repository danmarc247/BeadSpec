import type { Product } from '../../lib/agentEnvironments/types'
import { ExternalLink } from './SupportTable'

export function AddOns({ product }: { product: Product }) {
  if (product.addOns.length === 0) {
    return <p className="text-sm text-(--color-fg-muted)">We found none that work with {product.name} as it is.</p>
  }
  return (
    <>
      <p className="text-sm text-(--color-fg-muted)">
        None of these were tested by us, and BeadSpec does not install them. They can do what you can do on this computer, so look at them before you install one.
      </p>
      <ul className="divide-y divide-(--color-border) border-y border-(--color-border)">
        {product.addOns.map(addOn => (
          <li key={addOn.url + addOn.name} className="flex flex-col gap-0.5 py-2.5 text-sm">
            <span><ExternalLink label={addOn.name} url={addOn.url} /> <span className="text-(--color-fg-subtle)">by {addOn.author}</span></span>
            <span className="text-(--color-fg-muted)">{addOn.what}</span>
            <span className="text-xs text-(--color-fg-subtle)">
              Changes things: {addOn.writes}. Licence: {addOn.license ?? 'none, so its code may not be reused; link only'}. Last change: {addOn.lastActivity}. Not tested by us.
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}

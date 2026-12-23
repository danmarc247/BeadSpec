import { useId } from 'react'
import type { TrackerGuide, VariantId } from '../../lib/trackers/guide'
import { cn } from '../../lib/cn'
import { Choice } from '../ui/Choice'

/** Cloud or own server. The answer decides which fields and steps are shown. */
export function VariantPicker({ guide, value, onChange }: { guide: TrackerGuide; value: VariantId; onChange: (id: VariantId) => void }) {
  const name = useId()
  return (
    <fieldset className="@container">
      <legend className="mb-1.5 text-sm font-medium text-(--color-fg)">{guide.question}</legend>
      <div className={cn('grid gap-2', guide.variants.length === 2 && '@compact:grid-cols-2')}>
        {guide.variants.map(variant => (
          <Choice key={variant.id} name={name} value={variant.id} checked={variant.id === value} onChoose={() => onChange(variant.id)} className="py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{variant.name}</span>
              <span className="block text-xs text-(--color-fg-muted)">{variant.hint}</span>
            </span>
          </Choice>
        ))}
      </div>
    </fieldset>
  )
}

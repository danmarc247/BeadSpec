import { openUrl } from '@tauri-apps/plugin-opener'
import type { Basis, Claim, SourceLink, Support, TopicId } from '../../lib/agentEnvironments/types'
import { TOPICS } from '../../lib/agentEnvironments/types'
import { Icon, type IconName } from '../ui/Icon'
import { useToast } from '../../stores/toasts'

const SUPPORT: Record<Support, { label: string; icon: IconName; className: string }> = {
  works: { label: 'Works', icon: 'CircleCheck', className: 'text-(--color-success)' },
  limits: { label: 'Works with limits', icon: 'CircleDot', className: 'text-(--color-fg-muted)' },
  no: { label: 'Does not work', icon: 'CircleX', className: 'text-(--color-fg-muted)' },
  unchecked: { label: 'Not checked', icon: 'CircleDashed', className: 'text-(--color-fg-subtle)' },
}

const BASIS: Record<Basis, string> = {
  docs: 'From the docs',
  source: 'From the source',
  conclusion: 'Our conclusion',
}

export function ExternalLink({ label, url }: SourceLink) {
  const { toast } = useToast()
  return (
    <a
      href={url}
      className="text-(--color-accent-text) underline decoration-(--color-accent-border) underline-offset-4 hover:decoration-current"
      onClick={event => {
        event.preventDefault()
        openUrl(url).catch(() => toast('Could not open the browser'))
      }}
    >
      {label}
    </a>
  )
}

/** Rows of one result, such as everything that does not work. */
export function SupportTable({ caption, claims, results }: {
  caption: string
  claims: Record<TopicId, Claim>
  results: readonly Support[]
}) {
  return (
    <table className="block w-full border-t border-(--color-border) text-left text-sm @xl:table">
      <caption className="sr-only">{caption}</caption>
      <thead className="sr-only">
        <tr><th scope="col">What</th><th scope="col">Result</th><th scope="col">Why</th></tr>
      </thead>
      <tbody className="block @xl:table-row-group">
        {TOPICS.filter(({ id }) => results.includes(claims[id].support)).map(({ id, label }) => {
          const claim = claims[id]
          const support = SUPPORT[claim.support]
          return (
            <tr key={id} data-testid={`support-${id}`} className="block border-b border-(--color-border) py-2.5 @xl:table-row @xl:py-0">
              <th scope="row" className="block font-medium text-(--color-fg) @xl:table-cell @xl:w-44 @xl:py-2.5 @xl:pr-4 @xl:align-top">{label}</th>
              <td className="block @xl:table-cell @xl:w-40 @xl:py-2.5 @xl:pr-4 @xl:align-top">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-(--color-fg)">
                  <Icon name={support.icon} size="sm" className={support.className} />
                  {support.label}
                </span>
              </td>
              <td className="block text-(--color-fg-muted) @xl:table-cell @xl:py-2.5 @xl:align-top">
                {claim.reason}
                <span className="mt-0.5 block text-xs text-(--color-fg-subtle)">
                  {BASIS[claim.basis]}:{' '}
                  {claim.sources.map((source, index) => (
                    <span key={source.label}>{index > 0 && ', '}<ExternalLink {...source} /></span>
                  ))}
                </span>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

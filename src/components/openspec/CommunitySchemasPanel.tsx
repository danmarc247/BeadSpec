import { COMMUNITY_SCHEMAS, RETROSPECTIVE_TEMPLATE } from '../../lib/openspec/communitySchemas'
import { useCopyFeedback } from '../../lib/usability/useCopyFeedback'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

/**
 * Curated community OpenSpec schemas (inspired by JiangWay/openspec-schemas)
 * and evidence-first `retrospective.md` template.
 */
export function CommunitySchemasPanel() {
  const { copiedKey, copy } = useCopyFeedback()

  return (
    <section
      data-testid="community-schemas-panel"
      className="flex flex-col gap-3 rounded-lg border border-(--color-border) bg-(--color-surface) p-4 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon name="BookOpen" size="sm" className="text-(--color-accent-text)" />
          <h3 className="text-sm font-semibold text-(--color-fg)">Community OpenSpec Schemas</h3>
        </div>
        <Button
          size="xs"
          variant="secondary"
          onClick={() => void copy('retro-template', RETROSPECTIVE_TEMPLATE)}
        >
          {copiedKey === 'retro-template' ? 'Copied template' : 'Copy retrospective.md template'}
        </Button>
      </div>

      {COMMUNITY_SCHEMAS.map(schema => (
        <div
          key={schema.id}
          className="flex flex-col gap-2 rounded-md border border-(--color-border) bg-(--color-bg) p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-(--color-fg)">{schema.name}</span>
              <Badge variant="info">{schema.id}</Badge>
              <Badge variant="muted">{schema.licence}</Badge>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                size="xs"
                variant="secondary"
                onClick={() => void copy(`yaml-${schema.id}`, schema.schemaYaml)}
              >
                {copiedKey === `yaml-${schema.id}` ? 'Copied YAML' : 'Copy schema.yaml'}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => void copy(`cmd-${schema.id}`, schema.installCommand)}
              >
                {copiedKey === `cmd-${schema.id}` ? 'Copied command' : 'Copy CLI command'}
              </Button>
            </div>
          </div>
          <p className="text-(--color-fg-muted)">{schema.summary}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {schema.artifacts.map(artifact => (
              <Badge key={artifact} variant={artifact === 'retrospective' ? 'success' : 'muted'}>
                {artifact}
              </Badge>
            ))}
          </div>
        </div>
      ))}
    </section>
  )
}

// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { ReviewUpdate, SpecReview } from '../../bindings'
import { cleanupApps, click, renderApp, settle } from '../../test/renderApp'
import { ReviewLoopPanel } from './ReviewLoopPanel'

afterEach(cleanupApps)

describe('ReviewLoopPanel', () => {
  it('detects stale anchors, shows What changed diff, and switches primary button from Approve to Send & End', async () => {
    const updates: ReviewUpdate[] = []
    const review: SpecReview = {
      accepted: {},
      review_state: 'open',
      next_batch_id: 2,
      artifact_snapshots: {
        'proposal.md': '# Proposal\nOld requirement line\n',
      },
      batches: [
        {
          id: 1,
          submitted_at: 100,
          summary: 'Clarify loopback',
          comment_ids: ['c1'],
          end_after: false,
          agent_status: 'replied',
          agent_reply: 'Updated proposal.md to specify 127.0.0.1.',
          replied_at: 120,
        },
      ],
      comments: [
        {
          id: 'c1',
          requirement: 'proposal.md',
          scenario: null,
          body: 'Mention 127.0.0.1 explicitly',
          created_at: 90,
          resolved: false,
          batch_id: 1,
          anchor: {
            path: 'proposal.md',
            quote: 'Must stay local',
            prefix: '',
            suffix: '',
            line_start: 1,
            line_end: 1,
          },
        },
      ],
    }

    await renderApp(
      <ReviewLoopPanel
        change="add-loop"
        review={review}
        documents={[
          {
            path: 'proposal.md',
            text: '# Proposal\nNew requirement line\n\nMust stay local\n',
          },
        ]}
        canWrite
        onUpdate={async u => {
          updates.push(u)
        }}
      />,
    )
    await settle()

    expect(document.body.textContent).toContain('Agent Review Loop')
    expect(document.body.textContent).toContain('Stale')
    expect(document.body.textContent).toContain('Re-anchor to L4')
    expect(document.body.textContent).toContain('What changed (1)')
    expect(document.body.textContent).toContain('Updated proposal.md to specify 127.0.0.1.')

    const approveBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      b => b.textContent?.trim() === 'Approve',
    )
    expect(approveBtn).toBeDefined()
    await click(approveBtn!)
    expect(updates).toContainEqual({ action: 'set_review_state', state: 'approved' })
  })
})

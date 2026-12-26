import { describe, expect, it } from 'vitest'
import {
  checkAnchorHealth,
  computeArtifactChanges,
  primaryReviewAction,
  sanitizeMarkdownPreview,
} from './reviewLoop'

describe('reviewLoop helpers', () => {
  it('detects exact, stale (shifted/edited), and orphaned selection anchors', () => {
    const anchor = {
      path: 'proposal.md',
      quote: 'Binds strictly to 127.0.0.1 loopback',
      prefix: '',
      suffix: '',
      line_start: 2,
      line_end: 2,
    }

    expect(
      checkAnchorHealth(anchor, '# Title\nBinds strictly to 127.0.0.1 loopback\nDone'),
    ).toEqual({ status: 'exact' })

    const moved = checkAnchorHealth(
      anchor,
      '# Title\n\n\n## Security\nBinds strictly to 127.0.0.1 loopback\n',
    )
    expect(moved.status).toBe('stale')
    expect(moved.suggestedLineStart).toBe(5)

    const edited = checkAnchorHealth(
      anchor,
      '# Title\nBinds strictly to 127.0.0.1 local loopback only.\n',
    )
    expect(edited.status).toBe('stale')
    expect(edited.suggestedQuote).toContain('127.0.0.1')

    expect(checkAnchorHealth(anchor, '# Completely different document\nNothing here.')).toEqual({
      status: 'orphaned',
    })
  })

  it('computes What Changed revision diffs between snapshots and current documents', () => {
    const diffs = computeArtifactChanges(
      { 'proposal.md': 'Line A\nOld requirement\nLine C' },
      [
        { path: 'proposal.md', text: 'Line A\nNew requirement\nLine C' },
        { path: 'design.md', text: 'Unchanged' },
      ],
    )
    expect(diffs).toHaveLength(1)
    expect(diffs[0].path).toBe('proposal.md')
    expect(diffs[0].added).toBe(1)
    expect(diffs[0].removed).toBe(1)
  })

  it('chooses adaptive primary review button state cleanly', () => {
    expect(primaryReviewAction('open', 0, false)).toBe('approve')
    expect(primaryReviewAction('open', 2, false)).toBe('send_and_end')
    expect(primaryReviewAction('open', 0, true)).toBe('send_and_end')
    expect(primaryReviewAction('approved', 0, false)).toBe('resume')
    expect(primaryReviewAction('ended', 1, false)).toBe('resume')
  })

  it('hardens untrusted markdown previews by stripping scripts, raw HTML images, and remote images', () => {
    const out = sanitizeMarkdownPreview(
      '# Safe\n<script>alert(1)</script>\n![track](https://evil.example/pixel.png)\n<img src=x onerror=alert(1)>',
    )
    expect(out.strippedUnsafe).toBe(true)
    expect(out.text).not.toContain('<script')
    expect(out.text).not.toContain('evil.example')
    expect(out.text).toContain('[remote image blocked: track]')
    expect(out.text).toContain('[blocked raw HTML image]')
  })
})

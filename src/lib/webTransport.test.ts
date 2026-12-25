import { describe, expect, it, vi } from 'vitest'
import { createWebTransport, parseSseBlock, toWireCommand } from './webTransport'

describe('webTransport', () => {
  it('converts camelCase commands to wire_name and sends bearer header without query token', async () => {
    expect(toWireCommand('listEnvironments')).toBe('list_environments')
    expect(toWireCommand('getMultiProjectOverview')).toBe('get_multi_project_overview')

    const seen: Array<{ url: string; init?: RequestInit }> = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      seen.push({ url, init })
      return new Response(JSON.stringify({ status: 'ok', data: [{ id: 'local' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as unknown as typeof fetch

    const transport = createWebTransport({
      baseUrl: 'http://127.0.0.1:43173/',
      token: 'secret-session-token',
      fetchImpl: fetchMock,
    })

    const result = await transport.invoke('listEnvironments', { savedHosts: ['build-box'] })
    expect(result).toEqual([{ id: 'local' }])
    expect(seen).toHaveLength(1)
    expect(seen[0].url).toBe('http://127.0.0.1:43173/api/invoke/list_environments')
    expect(seen[0].url).not.toContain('secret-session-token')
    expect((seen[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer secret-session-token')
  })

  it('supports multi-project observation helpers over /api/invoke', async () => {
    const urls: string[] = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input))
      if (String(input).endsWith('get_multi_project_overview')) {
        return new Response(JSON.stringify({
          status: 'ok',
          data: {
            projects: [{
              project_path: '/repo/a',
              name: 'a',
              connected: true,
              has_beads: true,
              has_openspec: true,
              open_count: 3,
              in_progress_count: 1,
              blocked_count: 0,
              closed_count: 10,
              ready_count: 2,
              total_count: 14,
              revision: 4,
              error: null,
            }],
            total_open: 3,
            total_in_progress: 1,
            total_blocked: 0,
            total_closed: 10,
            total_issues: 14,
            generated_at: '2026-12-25T20:00:00Z',
          },
        }))
      }
      return new Response(JSON.stringify({ status: 'ok', data: ['/repo/a'] }))
    }) as unknown as typeof fetch

    const transport = createWebTransport({
      baseUrl: 'http://127.0.0.1:43173',
      token: 'tok',
      fetchImpl: fetchMock,
    })

    expect(await transport.addObservedProject('/repo/a')).toEqual(['/repo/a'])
    expect(await transport.listObservedProjects()).toEqual(['/repo/a'])
    const overview = await transport.getMultiProjectOverview()
    expect(overview.projects).toHaveLength(1)
    expect(overview.total_open).toBe(3)
    expect(urls).toEqual([
      'http://127.0.0.1:43173/api/invoke/add_observed_project',
      'http://127.0.0.1:43173/api/invoke/list_observed_projects',
      'http://127.0.0.1:43173/api/invoke/get_multi_project_overview',
    ])
  })

  it('rejects on 401/403 and parses SSE frames', async () => {
    const fetchMock = vi.fn(async () => new Response('{"error":"Unauthorized"}', { status: 401 })) as unknown as typeof fetch
    const transport = createWebTransport({
      baseUrl: 'http://127.0.0.1:43173',
      token: 'bad',
      fetchImpl: fetchMock,
    })
    await expect(transport.invoke('listEnvironments')).rejects.toThrow('session token')

    expect(parseSseBlock(': keepalive')).toBeNull()
    expect(parseSseBlock('event: ready\ndata: {"connected":true}')).toEqual({
      event: 'ready',
      data: '{"connected":true}',
    })
    expect(parseSseBlock('event: projects-updated\ndata: {"project_count":2}')).toEqual({
      event: 'projects-updated',
      data: '{"project_count":2}',
    })
  })
})

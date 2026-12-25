import { describe, expect, it, vi } from 'vitest'
import { createWebTransport, parseSseBlock, toWireCommand } from './webTransport'

describe('webTransport', () => {
  it('converts camelCase commands to wire_name and sends bearer header without query token', async () => {
    expect(toWireCommand('listEnvironments')).toBe('list_environments')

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
  })
})

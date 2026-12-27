import { afterEach, expect, it, vi } from 'vitest'
import { aiFetch, openWebSource } from '../src/ai-network'

function host() {
  const bridge = { post: vi.fn(() => true), cancel: vi.fn(), openSource: vi.fn() }
  vi.stubGlobal('window', { LaticeAi: bridge })
  return bridge
}
afterEach(() => vi.unstubAllGlobals())

const url = 'https://api.example.org/v1/chat/completions'
const options = { method: 'POST', headers: { Authorization: 'Bearer example' }, body: '{"stream":false}' }

it('matches concurrent model and search responses without reordering, including API errors', async () => {
  const h = host()
  const a = aiFetch(url, options)
  const b = aiFetch(url, options)
  const [first, second] = h.post.mock.calls as unknown as [number, string, string, string][]
  expect(first.slice(1)).toEqual([url, 'Bearer example', options.body])
  window.laticeAiReply!(second[0], 429, '{"error":"rate limit"}')
  window.laticeAiReply!(first[0], 200, '{"text":"一页"}')
  expect(await (await a).json()).toEqual({ text: '一页' })
  expect((await b).status).toBe(429)
})
it('stops the native task and ignores late replies', async () => {
  const h = host()
  const stop = new AbortController()
  const query = aiFetch(url, { ...options, signal: stop.signal })
  stop.abort()
  expect(h.cancel).toHaveBeenCalledOnce()
  await expect(query).rejects.toMatchObject({ name: 'AbortError' })
  await expect(aiFetch(url, { ...options, signal: stop.signal })).rejects.toMatchObject({
    name: 'AbortError',
  })
  expect(h.post).toHaveBeenCalledOnce()
})
it('rejects cleartext and credentials in URLs, and only opens HTTPS citations', async () => {
  const h = host()
  for (const bad of ['http://example.org/', 'https://user:pass@example.org/', 'javascript:void(0)']) {
    await expect(aiFetch(bad, options)).rejects.toThrow()
    openWebSource(bad)
  }
  expect(h.post).not.toHaveBeenCalled()
  expect(h.openSource).not.toHaveBeenCalled()
  openWebSource(url)
  expect(h.openSource).toHaveBeenCalledWith(url)
})

import { vi, afterEach, expect, it } from 'vitest'
import { testEndpoint } from '../src/ai/ConnectionCheck'
import { ask, type Config, type Turn } from '../src/ai/agent'

const config: Config = { url: 'https://example.invalid/compat', model: 'offline-model', simple: true }
const key = 'temporary-dummy'
const signal = new AbortController().signal
function mock(status = 200) {
  const fetch = vi.fn(
    async (_url: string, _options: RequestInit) =>
      new Response(
        status === 200
          ? JSON.stringify({ choices: [{ message: { content: 'OK' } }] })
          : 'Authorization Bearer ' + key,
        { status },
      ),
  )
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => vi.unstubAllGlobals())
it('probes the selected endpoint with one fixed message and no private text', async () => {
  const calls = mock()
  await testEndpoint(config, key, signal)
  const [url, options] = calls.mock.calls[0]
  expect(url).toBe('https://example.invalid/compat/chat/completions')
  expect(options.redirect).toBe('error')
  expect(options.credentials).toBe('omit')
  expect(options.body).not.toContain(key)
  expect(JSON.parse(options.body as string).messages).toEqual([{ role: 'user', content: '只回复 OK' }])
})
it('does not echo server-provided authorization errors', async () => {
  mock(401)
  await expect(testEndpoint(config, key, signal)).rejects.toThrow('授权失败，请核对密钥及模型权限。')
})
it('keeps standalone questions independent by default and limits opt-in context to four prior pairs', async () => {
  const history: Turn[] = Array.from({ length: 7 }, (_, index) => ({
    question: '问题' + index,
    answer: '答案' + index,
    sources: [],
    steps: [],
    actions: [],
    calls: 1,
  }))
  const calls = mock()
  for (const follow of [undefined, true]) {
    await ask({
      key,
      config,
      signal,
      history,
      question: '当前问题',
      progress() {},
      session: { scope: 'none', notes: false, readings: [], follow },
    })
  }
  const [separate, linked] = calls.mock.calls.map(([, request]) => JSON.parse(request.body as string))
  expect(separate.messages).toHaveLength(2)
  expect(linked.messages).toHaveLength(10)
  expect(linked.messages[1].content).toBe('问题3')
  expect(linked.messages.at(-1).content).toBe('当前问题')
  expect(linked.tools).toBeUndefined()
})

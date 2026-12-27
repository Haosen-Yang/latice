import { afterEach, expect, it, vi } from 'vitest'
import { aiFetch } from '../src/ai-network'
import { ChatEvents, decodeReply } from '../src/ai/stream'

afterEach(() => vi.unstubAllGlobals())

function event(delta: object, finish_reason?: string) {
  return 'data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + '\r\n\r\n'
}
const tool = (index: number, id: string, name: string, args: string) => ({
  index,
  id,
  function: { name, arguments: args },
})
it('重组多条工具调用和中文分片，前台不展示思考或工具参数', async () => {
  const write = vi.fn()
  const text =
    ': keep-alive\r\n\r\n' +
    event({ reasoning_content: '思考' }) +
    event({ tool_calls: [tool(1, 't2', 'list_', '{'), tool(0, 't1', 'search_context', '{"query":"鲧')] }) +
    event({ tool_calls: [tool(0, '', '', '禹"}'), tool(1, '', 'notes', '}')] }, 'tool_calls') +
    'data: {"usage":{"total_tokens":7}}\n\ndata: [DONE]\n\n'
  const parser = new ChatEvents(write)
  for (const c of text) parser.append(c)
  expect(parser.final()).toMatchObject({
    usage: { total_tokens: 7 },
    choices: [
      {
        message: {
          content: '',
          tool_calls: [
            { id: 't1', function: { name: 'search_context', arguments: '{"query":"鲧禹"}' } },
            { id: 't2', function: { name: 'list_notes', arguments: '{}' } },
          ],
        },
      },
    ],
  })
  expect(write).not.toHaveBeenCalled()
})
it('按字节解析 UTF-8，兼容返回普通 JSON 的接口', async () => {
  const state = new AbortController()
  const bytes = new TextEncoder().encode(event({ content: '李青' }) + event({ content: '𠮷' }, 'stop'))
  const stream = new ReadableStream({
    start(c) {
      for (const char of bytes) c.enqueue(new Uint8Array([char]))
      c.close()
    },
  })
  const show = vi.fn()
  const packet = await decodeReply(
    new Response(stream, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } }),
    new ChatEvents(show),
    state.signal,
  )
  expect(packet.choices[0].message.content).toBe('李青𠮷')
  expect(show.mock.calls).toEqual([['李青'], ['李青𠮷']])
  expect(await decodeReply(new Response('{"ok":true}'), new ChatEvents(), state.signal)).toMatchObject({
    ok: true,
  })
})
it('中断或出错不得把半段当成完成', () => {
  for (const data of [
    event({ content: '开头' }),
    'data: invalid\n\n',
    event({ content: '...' }, 'length'),
    event({ content: '...' }, 'content_filter'),
  ]) {
    const parser = new ChatEvents()
    expect(() => {
      parser.append(data)
      parser.final()
    }).toThrow()
  }
})
it('Android 原生流式总线区分并发请求，取消后忽略迟到分片和响应', async () => {
  const port = {
    postStream: vi.fn((_id: number, _url: string, _auth: string, _body: string) => true),
    post: vi.fn(),
    cancel: vi.fn(),
  }
  vi.stubGlobal('window', { LaticeAi: port })
  const state = new AbortController()
  const url = 'https://example.org/chat/completions'
  const options = { method: 'POST', body: '{}' }
  const parser = new ChatEvents(),
    cancelled = vi.fn()
  const first = aiFetch(url, { ...options, signal: state.signal }, cancelled)
  const second = aiFetch(url, options, (data) => parser.append(data))
  const [[a], [b]] = port.postStream.mock.calls
  state.abort()
  await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  window.laticeAiChunk!(a, event({ content: '不可见' }))
  window.laticeAiReply!(a, 200, '')
  expect(cancelled).not.toHaveBeenCalled()
  expect(port.cancel.mock.calls).toEqual([[a]])
  window.laticeAiChunk!(b, event({ content: '可见' }, 'stop'))
  window.laticeAiReply!(b, 200, '')
  expect(
    (await decodeReply(await second, parser, new AbortController().signal)).choices[0].message.content,
  ).toBe('可见')
  expect(port.post).not.toHaveBeenCalled()
})

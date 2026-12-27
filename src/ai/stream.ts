// One parser for fetch and the Android bridge. Partial reasoning and tool
// arguments are kept out of the answer, even when the provider interleaves them.
type Operation = { id: string; type: 'function'; function: { name: string; arguments: string } }
const incomplete = () => Error('回答传输中断，未保存不完整的内容。可以重试，或在接口设置关闭流式回答。')
const oversized = () => Error('本轮回答过长，请缩小提问范围。')

export class ChatEvents {
  private carry = ''
  private lines: string[] = []
  private answer = ''
  private tools = new Map<number, Operation>()
  private done = false
  private reason = ''
  private usage?: unknown
  private received = 0
  constructor(private readonly render?: (answer: string) => void) {}
  get started() {
    return this.received > 0
  }
  append(part: string) {
    this.received += part.length
    if (this.received > 2 * 1024 * 1024) throw oversized()
    const rows = (this.carry + part).split('\n')
    this.carry = rows.pop()!
    for (const row of rows) this.line(row.endsWith('\r') ? row.slice(0, -1) : row)
  }
  private line(row: string) {
    if (row.startsWith('data:')) {
      this.lines.push(row.slice(5).trimStart())
      return
    }
    if (row || !this.lines.length) return
    const data = this.lines.join('\n').trim()
    this.lines = []
    if (!data || this.done) return
    if (data === '[DONE]') {
      this.done = true
      return
    }
    let event
    try {
      event = JSON.parse(data)
    } catch {
      throw incomplete()
    }
    if (event?.error) throw incomplete()
    if (event?.usage) this.usage = event.usage
    const choice = event?.choices?.[0]
    if (!choice || (choice.index ?? 0) !== 0) return
    if (choice.finish_reason) this.reason = choice.finish_reason
    const delta = choice.delta ?? choice.message
    if (!delta) return
    if (Array.isArray(delta.tool_calls)) {
      for (const patch of delta.tool_calls) {
        const index = patch?.index ?? 0
        if (!Number.isInteger(index) || index < 0 || index >= 8) throw incomplete()
        const item = this.tools.get(index) ?? {
          id: '',
          type: 'function',
          function: { name: '', arguments: '' },
        }
        if (patch.id) item.id += patch.id
        if (patch.function?.name) item.function.name += patch.function.name
        if (patch.function?.arguments) item.function.arguments += patch.function.arguments
        if (item.function.arguments.length > 16000) throw oversized()
        this.tools.set(index, item)
      }
    }
    if (typeof delta.content === 'string' && delta.content) {
      this.answer += delta.content
      if (this.answer.length > 180000) throw oversized()
      if (!this.tools.size) this.render?.(this.answer)
    }
  }
  final() {
    if (this.carry) this.line(this.carry.replace(/\r$/, ''))
    this.line('')
    if (this.reason === 'length') throw Error('回答超出模型长度限制，请缩小问题或分段提问。')
    if (this.reason === 'content_filter') throw Error('服务商未返回完整回答，请调整问题。')
    if (!this.done && !['stop', 'tool_calls'].includes(this.reason)) throw incomplete()
    const tool_calls = this.tools.size
      ? [...this.tools].sort((a, b) => a[0] - b[0]).map(([, item]) => item)
      : undefined
    return { usage: this.usage, choices: [{ message: { content: this.answer, tool_calls } }] }
  }
}

export async function decodeReply(response: Response, events: ChatEvents, signal: AbortSignal) {
  if (events.started) return events.final()
  // Some providers ignore stream=true and send ordinary JSON.
  if (!response.headers?.get('Content-Type')?.toLowerCase().includes('text/event-stream') || !response.body)
    return response.json().catch(() => null)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const stop = () => {
    void reader.cancel().catch(() => {})
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    while (true) {
      signal.throwIfAborted()
      const chunk = await reader.read()
      if (chunk.done) break
      events.append(decoder.decode(chunk.value, { stream: true }))
    }
    signal.throwIfAborted()
    events.append(decoder.decode())
    return events.final()
  } catch (e) {
    stop()
    throw e
  } finally {
    signal.removeEventListener('abort', stop)
    reader.releaseLock()
  }
}

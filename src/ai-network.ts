// Android sends these requests via the OS TLS stack. The web build uses fetch.
type AiBridge = {
  post: (id: number, address: string, token: string, json: string) => boolean
  postStream?: (id: number, address: string, token: string, json: string) => boolean
  cancel: (id: number) => void
  openSource: (url: string) => void
}
declare global {
  interface Window {
    LaticeAi?: AiBridge
    laticeAiChunk?: (id: number, data: string) => void
    laticeAiReply?: (id: number, status: number, data: string) => void
  }
}

let serial = 0
const pending = new Map<number, (status: number, text: string) => void>()

const streams = new Map<number, (chunk: string) => void>()
export async function aiFetch(
  input: string | URL,
  init: RequestInit = {},
  onData?: (data: string) => void,
): Promise<Response> {
  const bridge = typeof window !== 'undefined' && window.LaticeAi
  if (!bridge)
    return fetch(input, { ...init, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
  const url = new URL(input.toString())
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    init.method !== 'POST' ||
    typeof init.body !== 'string'
  ) {
    throw new TypeError('请使用 HTTPS 模型或搜索接口。')
  }
  const token = new Headers(init.headers).get('Authorization') || ''
  const body = init.body
  const signal = init.signal
  const id = ++serial
  window.laticeAiReply ??= (key, status, data) => pending.get(key)?.(status, data)
  return new Promise<Response>((resolve, reject) => {
    const abort = () => {
      streams.delete(id)
      if (pending.delete(id)) bridge.cancel(id)
      reject(new DOMException('已停止', 'AbortError'))
    }
    if (signal?.aborted) return abort()
    signal?.addEventListener('abort', abort, { once: true })
    function finish(status: number, text: string) {
      streams.delete(id)
      pending.delete(id)
      signal?.removeEventListener('abort', abort)
      if (status < 200 || status >= 600 || (status >= 300 && status < 400)) {
        reject(new TypeError(status === 0 ? text : '请直接填写最终接口地址。'))
      } else {
        resolve(
          new Response([204, 205].includes(status) ? null : text, {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
    }
    pending.set(id, finish)
    try {
      if (onData && bridge.postStream) {
        window.laticeAiChunk ??= (key, data) => streams.get(key)?.(data)
        streams.set(id, (chunk) => {
          try {
            onData(chunk)
          } catch (error) {
            streams.delete(id)
            signal?.removeEventListener('abort', abort)
            if (pending.delete(id)) bridge.cancel(id)
            reject(error)
          }
        })
        if (!bridge.postStream(id, url.href, token, body)) finish(0, '请求内容过长或请求过于频繁。')
      } else if (!bridge.post(id, url.href, token, body)) finish(0, '请求内容过长或请求过于频繁。')
    } catch {
      finish(0, '无法发送请求，请稍后重试。')
    }
  })
}

export function openWebSource(value: string) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password) return
  if (window.LaticeAi) window.LaticeAi.openSource(url.href)
  else window.open(url.href, '_blank', 'noopener,noreferrer')
}

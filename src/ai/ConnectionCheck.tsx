import { uiText } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, LoaderCircle, RadioTower, TriangleAlert } from 'lucide-react'
import { aiFetch } from '../ai-network'
import { endpoint, modelOptions, type Config } from './agent'

// This small test is always initiated by a user gesture. Never feed it chat context,
// book text, or a server's error body (which can echo request credentials).
export async function testEndpoint(config: Config, key: string, signal: AbortSignal) {
  const url = endpoint(config.url)
  const reply = await aiFetch(url, {
    method: 'POST',
    signal,
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    headers: { Authorization: 'Bearer ' + key.trim(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.model.trim(),
      stream: false,
      max_tokens: 12,
      ...modelOptions(url),
      messages: [{ role: 'user', content: '只回复 OK' }],
    }),
  })
  signal.throwIfAborted()
  if (!reply.ok) {
    if (reply.status === 401 || reply.status === 403) throw Error('授权失败，请核对密钥及模型权限。')
    if (reply.status === 402) throw Error('接口余额不足。')
    if (reply.status === 429) throw Error('请求过于频繁或已超出额度。')
    throw Error('接口返回 ' + reply.status + '，请检查地址、模型与服务状态。')
  }
  const data = await reply.json().catch(() => null)
  const text = data?.choices?.[0]?.message?.content
  if (typeof text !== 'string' || !text.trim())
    throw Error('接口未返回有效文字，请核对模型和 Chat Completions 兼容性。')
}

export function ConnectionCheck({ config, secret }: { config: Config; secret: string }) {
  const [state, setState] = useState<'idle' | 'waiting' | 'ok' | 'error'>('idle')
  const [message, show] = useState('')
  const active = useRef<AbortController | null>(null)
  const running = state === 'waiting'
  let host = ''
  try {
    host = new URL(endpoint(config.url)).hostname
  } catch {
    /* Report invalid URLs at test time. */
  }
  useEffect(() => {
    setState('idle')
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [config.url, config.model, secret])
  async function test() {
    if (active.current) {
      active.current.abort()
      active.current = null
      setState('idle')
      return
    }
    const controller = new AbortController()
    active.current = controller
    setState('waiting')
    const start = performance.now()
    const timeout = setTimeout(() => controller.abort(), 18000)
    try {
      if (!host) throw Error('请输入有效的 HTTPS 接口地址。')
      await testEndpoint(config, secret, controller.signal)
      if (active.current !== controller) return
      setState('ok')
      show('模型已响应 · ' + ((performance.now() - start) / 1000).toFixed(1) + ' 秒')
    } catch (e) {
      if (active.current !== controller) return
      setState('error')
      show(
        controller.signal.aborted
          ? '连接超时，请稍后再试。'
          : e instanceof TypeError
            ? '无法连接，请检查网络、API 地址和跨域设置。'
            : e instanceof Error
              ? e.message
              : '连接失败。',
      )
    } finally {
      clearTimeout(timeout)
      if (active.current === controller) active.current = null
    }
  }
  return (
    <div className="ax-test">
      <button type="button" disabled={!secret.trim() || !config.model.trim()} onClick={test}>
        {running ? <LoaderCircle className="spin" /> : <RadioTower />}
        {running ? uiText('取消测试') : uiText('测试连接')}
      </button>
      <div role="status" data-state={state}>
        {state === 'ok' ? <CheckCircle2 /> : state === 'error' ? <TriangleAlert /> : null}
        <span>
          {running
            ? uiText('等待模型响应…')
            : state === 'idle'
              ? uiText('仅发测试短句，不含原文，可能计费。')
              : uiText(message)}
        </span>
      </div>
    </div>
  )
}

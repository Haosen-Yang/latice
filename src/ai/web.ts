import { aiFetch } from '../ai-network'
import { articleEvidence, type WebPassage } from './web-evidence'

export const zhipu = 'https://open.bigmodel.cn/api/paas/v4'
export const engines = { deepseek: 'DeepSeek', zhipu: '智谱', tavily: 'Tavily' } as const
export type Engine = keyof typeof engines
export type WebRequest = { engine: Engine; key: string; query: string; articles?: boolean }
export type WebSource = { title: string; url: string; text: string; date?: string; passages?: WebPassage[] }
export type WebResult = { engine: Engine; query: string; sources: WebSource[]; articles?: boolean }

export function modelSearchEngine(url: string): Engine | undefined {
  const base = url
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/, '')
  if (base === 'https://api.deepseek.com' || base === 'https://api.deepseek.com/v1') return 'deepseek'
  if (base === zhipu) return 'zhipu'
}

export function sharesModelKey(engine: Engine, url: string) {
  return modelSearchEngine(url) === engine
}

const endpoints = {
  deepseek: 'https://api.deepseek.com/v1/tools/search',
  zhipu: zhipu + '/web_search',
  tavily: 'https://api.tavily.com/search',
}

// Only links actually returned by the search provider may be opened. Model text
// is never parsed as a URL. Filter credentials and local destinations as well.
export function sourceUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return
    if (!url.hostname.includes('.') || /(?:\.local\.?|\.localhost\.?|\.\d+\.?)$/.test(url.hostname)) return
    return url
  } catch {
    return
  }
}

function clean(value: unknown, limit: number) {
  return typeof value === 'string'
    ? value
        .slice(0, limit)
        .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : ''
}

// An explicit, single user query. Never send the model's generated text,
// conversation history, or any part of the book to the search endpoint.
export async function searchWeb(
  { engine, key, query, articles = false }: WebRequest,
  signal: AbortSignal,
): Promise<WebResult> {
  signal.throwIfAborted()
  const name = engines[engine]
  const glm = engine === 'zhipu'
  const ds = engine === 'deepseek'
  const full = articles && !glm
  const count = full ? 3 : 5
  const limit = ds ? 10000 : glm ? 70 : 400
  const term = query.trim()
  if (!key.trim()) throw Error('请在接口设置中填写' + name + '搜索密钥。')
  if (!term || term.length > limit) throw Error('请填写不超过 ' + limit + ' 字的检索词。')
  const response = await aiFetch(endpoints[engine], {
    method: 'POST',
    signal,
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    headers: { Authorization: 'Bearer ' + key.trim(), 'Content-Type': 'application/json' },
    body: JSON.stringify(
      ds
        ? { query: term, count, need_content: full }
        : glm
          ? { search_engine: 'search_std', search_intent: false, search_query: term, count: 5 }
          : {
              query: term,
              search_depth: 'basic',
              max_results: count,
              include_answer: false,
              ...(full ? { include_raw_content: true } : {}),
            },
    ),
  })
  if (!response.ok) {
    if ([401, 403].includes(response.status)) throw Error(name + '搜索授权失败，请核对密钥和联网权限。')
    if ([402, 429, 432, 433].includes(response.status)) throw Error(name + '搜索限流或余额不足，请检查额度。')
    throw Error(name + '搜索失败（' + response.status + '），请稍后重试或关闭联网。')
  }
  const data = await response.json().catch(() => null)
  signal.throwIfAborted()
  const results = glm ? data?.search_result : data?.results
  if (!Array.isArray(results)) throw Error(name + '没有返回网页列表，请核对搜索权限。')
  const sources: WebSource[] = []
  for (const item of results) {
    const url = sourceUrl(glm ? item?.link : item?.url)
    const text = clean(ds ? item?.summary || item?.snippet : item?.content, 950)
    if (!url) continue
    url.hash = ''
    if (sources.some((s) => s.url === url.href)) continue
    const passages = full ? articleEvidence(ds ? item?.content : item?.raw_content, term, text) : []
    if (!text && !passages.length) continue
    const date = ds ? clean(item.date, 10) : clean(item.publish_date || item.published_date, 30)
    sources.push({
      title: clean(item.title, 140) || url.hostname,
      url: url.href,
      text: text || passages[0].text.slice(0, 140),
      ...(passages.length ? { passages } : {}),
      date: date || undefined,
    })
    if (sources.length === count) break
  }
  if (!sources.length) throw Error('没有找到可引用的网页。请换个检索词，或关闭联网后再问。')
  return { engine, query: term, sources, ...(full ? { articles: true } : {}) }
}

export function answerWithLinks(answer: string, web?: WebResult) {
  if (!web) return answer
  const refs = web.sources.flatMap((s, i) =>
    answer.includes('[网' + (i + 1) + ']') && sourceUrl(s.url)
      ? ['[网' + (i + 1) + '] ' + s.title + ' ' + s.url]
      : [],
  )
  return refs.length ? [answer, refs.join('\n')].join('\n\n') : answer
}

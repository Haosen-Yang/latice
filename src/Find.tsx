import { uiText } from './i18n'
import { useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { type Content, errorMessage } from './library'
export type Target = {
  chapter: number
  offset: number
  quote: string
  anchor?: string
  pageAnchor?: boolean
  mappedEnd?: number
}
export type Match = Target & { title: string; before: string; after: string }

export async function scanChapters(
  { doc, pdf }: Pick<Content, 'doc' | 'pdf'>,
  key: string,
  limit: number,
  cancelled: () => boolean,
  progress?: (i: number, count: number) => void,
) {
  const count = pdf?.count ?? doc!.chapters.length
  if (!key || limit <= 0) return []
  let batch = performance.now()
  const found: Match[] = []
  const template = document.createElement('template')
  for (let chapter = 0; chapter < count && !cancelled(); chapter++) {
    let text = ''
    if (pdf) text = (await pdf.text(chapter)).replace(/\r?\n/g, '')
    else {
      template.innerHTML = doc!.chapters[chapter].html
      text = template.content.textContent || ''
    }
    const title = doc?.chapters[chapter].title || '第 ' + (chapter + 1) + ' 页'
    const lower = text.toLowerCase()
    for (let offset = lower.indexOf(key); offset >= 0; offset = lower.indexOf(key, offset + key.length)) {
      const end = offset + key.length
      found.push({
        title,
        chapter,
        offset,
        quote: text.slice(offset, end),
        before: text.slice(Math.max(0, offset - 22), offset),
        after: text.slice(end, end + 34),
      })
      if (found.length === limit) return found
    }
    if (chapter % 10 === 0 || performance.now() - batch > 9) {
      progress?.(chapter + 1, count)
      await new Promise((resolve) => setTimeout(resolve, 0))
      batch = performance.now()
    }
  }
  return found
}
export function Find({
  doc,
  pdf,
  onPick,
}: {
  doc?: Content['doc']
  pdf?: Content['pdf']
  onPick: (match: Target) => void
}) {
  const [term, write] = useState('')
  const [results, show] = useState<Match[]>([])
  const [status, setStatus] = useState('')
  const run = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  const [composing, ime] = useState(false)
  const [error, fail] = useState(false)
  const searching = status.startsWith('正在搜索')
  useEffect(() => {
    // Avoid an expensive whole-volume scan on every PDF keystroke, and
    // never search the pinyin that the IME is still composing.
    if (!term.trim() || composing || pdf || (doc?.chapters.length || 0) > 120) return
    timer.current = window.setTimeout(() => void search(), 320)
    return () => clearTimeout(timer.current)
  }, [term, composing])
  useEffect(
    () => () => {
      run.current++
    },
    [],
  )
  async function search() {
    clearTimeout(timer.current)
    fail(false)
    const id = ++run.current
    const key = term.trim().toLowerCase()
    if (!key) return
    show([])
    setStatus('正在搜索…')
    try {
      const found = await scanChapters(
        { doc, pdf },
        key,
        100,
        () => id !== run.current,
        (i, n) => {
          if (id === run.current) setStatus('正在搜索 ' + i + ' / ' + n)
        },
      )
      if (id !== run.current) return
      show(found)
      setStatus(
        found.length === 100
          ? '仅显示前 100 处匹配，请缩小搜索范围。'
          : found.length
            ? '找到 ' + found.length + ' 处匹配'
            : '没有找到匹配文字。',
      )
    } catch (error) {
      if (id === run.current) {
        fail(true)
        setStatus(errorMessage(error))
      }
    }
  }
  return (
    <div className="passage-search">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          if (composing) return
          if (searching) {
            run.current++
            setStatus('已停止搜索')
            return
          }
          void search()
        }}
      >
        <label className="read-find">
          <Search aria-hidden="true" />
          <input
            aria-label={uiText('搜索全文')}
            enterKeyHint="search"
            autoFocus
            type="search"

            placeholder={uiText('搜索全文')}
            onCompositionStart={() => ime(true)}
            onCompositionEnd={() => ime(false)}
            value={term}
            onChange={(e) => {
              run.current++
              write(e.target.value)
              show([])
              setStatus('')
            }}
          />
        </label>
        <button disabled={!term.trim() || composing}>{searching ? uiText('停止') : error ? uiText('重试') : uiText('搜索')}</button>
      </form>
      <p className={error ? 'error' : 'hint'} aria-live="polite">
        {status ||
          (!term.trim()
            ? pdf
              ? uiText('输入关键词后点搜索。扫描页可先识别文字。')
              : uiText('输入人名、地名或一句原文。')
            : '')}
      </p>
      {status === '没有找到匹配文字。' && (
        <div className="find-empty">
          <Search size={30} strokeWidth={1.4} />
          <strong>{uiText('试试更短的词')}</strong>
          <span>{uiText('去掉标点或空格，或换用书里的繁简字形。')}</span>
          <button
            onClick={(e) => {
              write('')
              setStatus('')
              e.currentTarget.closest('.passage-search')?.querySelector('input')?.focus()
            }}
          >
            {uiText('重新输入')}
          </button>
        </div>
      )}
      {results.length > 0 && (
        <div className="passage-matches">
          {results.map((hit, i) => (
            <button key={i} className="result" onClick={() => onPick(hit)}>
              <small>{hit.title}</small>
              <span>
                {hit.before}
                <mark>{hit.quote}</mark>
                {hit.after}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

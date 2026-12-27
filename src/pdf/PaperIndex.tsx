import { uiText } from '../i18n'
import { useEffect, useState } from 'react'
import { Search, ChevronRight, Copy } from 'lucide-react'
import type { PdfBook } from './index'
import { paperIndex, maxEntries, pointers, scanPaper, type Kind } from './paper'

const labels = { all: '全部', here: '本页引用', figure: '插图', table: '表格', reference: '文献', doi: 'DOI' }
export function PaperIndex({
  book,
  page,
  target,
  jump,
  notify,
}: {
  book: PdfBook
  page: number
  target: string
  jump: (page: number) => void
  notify?: (s: string) => void
}) {
  const [data] = useState(() => paperIndex(book))
  const [mode, setMode] = useState<Kind | 'all' | 'here'>(target ? 'here' : 'all')
  const [query, search] = useState('')
  const [limit, show] = useState(40)
  const [paused, pause] = useState(false)
  const [ids, setIds] = useState<Set<string>>(() => new Set(pointers(target).flatMap((h) => h.codes)))
  const [, render] = useState(0)
  const capped = data.entries.length >= maxEntries
  const done = data.next >= book.count || capped
  useEffect(() => {
    if (paused || done) return
    const controller = new AbortController()
    void scanPaper(book, data, controller.signal, () => render((x) => x + 1))
    return () => controller.abort()
  }, [book, data, paused, done])
  useEffect(() => {
    if (target) return
    let live = true
    void (book.readingText?.(page) ?? book.text(page)).then(
      (text) => {
        if (live) setIds(new Set(pointers(text).flatMap((h) => h.codes)))
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [book, page, target])
  const term = query.trim().toLowerCase()
  const rows = data.entries.filter(
    (e) =>
      (mode === 'all' || (mode === 'here' ? ids.has(e.code) : e.kind === mode)) &&
      (!term || e.title.toLowerCase().includes(term)),
  )
  return (
    <section className="paper-index">
      <label>
        <Search size={17} />
        <input
          type="search"
          value={query}
          aria-label={uiText('查找图表或文献')}
          placeholder={uiText('图号、作者、关键词或 DOI')}
          onChange={(e) => {
            search(e.target.value)
            show(40)
          }}
        />
      </label>
      <nav aria-label={uiText('文献类型')}>
        {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
          <button
            key={k}
            aria-pressed={k === mode}
            onClick={() => {
              setMode(k)
              show(40)
            }}
          >
            {k === 'here' && target ? target : labels[k]}
          </button>
        ))}
      </nav>
      <div>
        <small>
          {done ? uiText('已检查') : uiText('本机检索')} {data.next} / {book.count} {uiText('页 ·')} {rows.length} {uiText('条')}
        </small>
        {!done && <button onClick={() => pause(!paused)}>{paused ? uiText('继续') : uiText('暂停')}</button>}
      </div>
      {capped && <p>{uiText('仅列出前')} {maxEntries} {uiText('条，未检查全部内容。')}</p>}
      {data.skipped > 0 && <p>{data.skipped} {uiText('页文字无法读取，已跳过。')}</p>}
      {mode === 'here' && (
        <p>{uiText('按')}{target ? uiText('选中标号') : uiText('第 ') + (page + 1) + uiText(' 页的标号')}{uiText('匹配，重号时请核对章节。')}</p>
      )}
      {rows.slice(0, limit).map((entry, i) => (
        <div className="paper-entry" key={i}>
          <button onClick={() => jump(entry.page)}>
            <span>
              <small>
                {labels[entry.kind]}　{uiText('·　第')} {entry.page + 1} {uiText('页')}
              </small>
              <span>{entry.title}</span>
            </span>
            {entry.kind !== 'doi' && <ChevronRight size={17} />}
          </button>
          {entry.kind === 'doi' && (
            <button
              aria-label={uiText('复制 DOI ') + entry.title}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(entry.title)
                  notify?.(uiText('已复制 DOI'))
                } catch {
                  notify?.(uiText('无法访问剪贴板。请回原文长按复制。'))
                }
              }}
            >
              <Copy size={18} />
            </button>
          )}
        </div>
      ))}
      {limit < rows.length && (
        <button className="paper-more" onClick={() => show(limit + 50)}>
          {uiText('显示更多')}
        </button>
      )}
      {done && !rows.length && (
        <p>{mode === 'here' ? uiText('没找到对应条目。可在「全部」中按作者或编号搜索。') : uiText('没有找到匹配项。')}</p>
      )}
      {done && data.empty > 0 && <p>{uiText('有')} {data.empty} {uiText('页缺少文字层。用「识别本页文字」校订后可重新检索。')}</p>}
      <p>{uiText('根据文档文字识别图表标题、参考文献与 DOI，结果可能不完整。点条目回原页。')}</p>
    </section>
  )
}

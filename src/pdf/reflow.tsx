import { uiText } from '../i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import type { PdfBook } from './index'
import type { ReadingPage } from './reading-order'
import { pointers } from './paper'

// Keep the source untouched for search and annotations. Only remove soft line
// breaks in the reading view. Hard breaks, titles and list starts remain.
export function reflowText(text: string) {
  const parts: string[] = []
  let paragraph = ''
  let previous = ''
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim()
    if (
      !s ||
      /^[\u3000\t]|^ {2}/.test(line) ||
      /^([•▪●◆\-–]|\d+[.)、]|第.{1,6}[章节回])\s*/.test(s) ||
      /^(?:\[\d{1,4}\]|[图圖表]\s*\d|Fig(?:ure)?\.?\s*\d|Table\s*\d|参考文献|references\s*$)/i.test(s) ||
      /[。！？：；!?;:.”」』]$/.test(previous) ||
      (previous.length < 15 && !/[，、,]$/.test(previous))
    ) {
      if (paragraph) parts.push(paragraph)
      paragraph = ''
    }
    if (paragraph) {
      if (/[a-z]-$/i.test(paragraph) && /^[a-z]/.test(s)) paragraph = paragraph.slice(0, -1)
      else if (
        !/[\p{Script=Han}\u3000-\u303f，；：！？]$/u.test(paragraph) &&
        !/^[\p{Script=Han}，。、]/u.test(s)
      )
        paragraph += ' '
    }
    paragraph += s
    previous = s
  }
  if (paragraph) parts.push(paragraph)
  return parts
}

function pointerLine(line: string, lookup: (target: string) => void) {
  const out = []
  let cursor = 0
  for (const hit of pointers(line)) {
    if (hit.at < cursor) continue
    out.push(line.slice(cursor, hit.at))
    out.push(
      <button
        type="button"
        className="pdf-inline-pointer"
        key={hit.at}
        onClick={(e) => {
          e.stopPropagation()
          lookup(hit.text)
        }}
      >
        {hit.text}
      </button>,
    )
    cursor = hit.at + hit.text.length
  }
  out.push(line.slice(cursor))
  return out
}

export function Reflow({
  book,
  page,
  correction,
  size,
  lookup,
}: {
  book: PdfBook
  page: number
  correction?: string
  size: number
  lookup?: (target: string) => void
}) {
  const el = useRef<HTMLDivElement>(null)
  const [data, set] = useState<ReadingPage>()
  const [original, restore] = useState(false)
  const lines = data ? reflowText(original ? data.source : data.text) : undefined
  const [failed, fail] = useState(false)
  useLayoutEffect(() => {
    let alive = true
    fail(false)
    set(undefined)
    restore(false)
    const plain = (text: string) => ({ source: text, text, columns: 1 })
    const read = correction
      ? Promise.resolve(plain(correction))
      : (book.reflowPage?.(page) ?? book.text(page, true).then(plain))
    read.then(
      (t) => {
        if (alive) set(t)
      },
      () => {
        if (alive) fail(true)
      },
    )
    return () => {
      alive = false
    }
  }, [book, page, correction])
  useLayoutEffect(() => {
    if (data || failed) el.current?.dispatchEvent(new Event('latice-pdf-ready', { bubbles: true }))
  }, [data, failed])
  return (
    <div className="pdf-reflow" ref={el} style={{ fontSize: size }} data-reflow="">
      {data && data.columns > 1 && (
        <button
          className="pdf-order"
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            restore(!original)
          }}
        >
          {original ? uiText('按原始顺序阅读') : (data.columns === 2 ? uiText('双栏') : uiText('三栏')) + uiText(' · 先左后右')}
          <span>{original ? uiText('切换到分栏顺序') : uiText('使用原顺序')}</span>
        </button>
      )}
      {lines?.length ? (
        <div className="moyu-pdf-text">
          {lines.map((line, i) => (
            <p key={i}>{lookup ? pointerLine(line, lookup) : line}</p>
          ))}
        </div>
      ) : lines || failed ? (
        <div className="pdf-reflow-empty">
          <p>{failed ? uiText('本页文字层读取失败') : uiText('本页没有文字层')}</p>
          <button
            onClick={(e) => {
              e.stopPropagation()
              window.dispatchEvent(new Event('latice-pdf-ocr'))
            }}
          >
            {uiText('离线识别本页文字')}
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation()
              window.dispatchEvent(new Event('latice-pdf-layout'))
            }}
          >
            {uiText('更改版式')}
          </button>
        </div>
      ) : (
        <p role="status">{uiText('正在提取文字…')}</p>
      )}
    </div>
  )
}

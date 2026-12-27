import { uiText } from '../i18n'
import { createPortal } from 'react-dom'
import { useLayoutEffect, useRef, useState } from 'react'
import {
  AlignLeft,
  BookOpen,
  Check,
  File,
  Presentation,
  Rows2,
  Columns2,
  StickyNote,
  ChevronDown,
} from 'lucide-react'
import { Drawer } from '../Drawer'
import { Continuous } from '../pdf/Continuous'
import { analysePage, trimStrength, pageBox, sliderRail } from '../pdf/layout'
import { readJson } from '../library'
import type { ParsedDocument } from './common'
import './document-tools.css'

function ComicLeaf({
  html,
  trim,
  page,
  current,
  side,
}: {
  html: string
  trim: number
  page: number
  current: boolean
  side?: 'left' | 'right'
}) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = root.current!
    const img = box.querySelector('img')
    if (!img) return
    const size = () => {
      if (!img.naturalWidth || !img.naturalHeight) return
      const split = side && img.naturalWidth > 1.12 * img.naturalHeight
      const analysis = analysePage(img, !!trim, !!split)
      const base = trim ? trimStrength(analysis.box, trim) : pageBox
      // Include a narrow overlap to preserve speech balloons across the fold.
      // Bound the gutter estimate on pages with large white panels.
      const fold = Math.max(0.47, Math.min(0.53, analysis.split))
      const crop = split
        ? {
            ...base,
            x: base.x + (side === 'right' ? fold - 0.018 : 0) * base.width,
            width: base.width * (side === 'right' ? 1 - fold + 0.018 : fold + 0.018),
          }
        : base
      box.dataset.sideLabel = uiText(side === 'right' ? '右页' : '左页')
      if (split) box.dataset.comicHalf = side
      else delete box.dataset.comicHalf
      box.style.aspectRatio = String((img.naturalWidth * crop.width) / (img.naturalHeight * crop.height))
      img.style.width = 100 / crop.width + '%'
      img.style.transform = 'translate(' + -100 * crop.x + '%,' + -100 * crop.y + '%)'
    }
    if (img.complete) size()
    else img.addEventListener('load', size)
    return () => img.removeEventListener('load', size)
  }, [html, trim, side])
  return (
    <div
      ref={root}
      data-comic-page={page}
      data-comic-current={current || undefined}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

type Props = {
  doc: ParsedDocument
  id: string
  comic: boolean
  page: number
  ratio: number
  tools: boolean
  close: () => void
  onRead: (n: number, r: number) => void
  locating: boolean
}
type Options = { mode: 'single' | 'pair' | 'strip' | 'split' | 'slide' | 'text'; rtl: boolean; trim: number }
export default function DocumentPages({
  doc,
  id,
  comic,
  page,
  ratio,
  tools,
  close,
  onRead,
  locating,
}: Props) {
  const key = 'latice-pages-' + id
  const [options, set] = useState(() =>
    readJson<Options>(key, { mode: comic ? 'single' : 'slide', rtl: false, trim: 0 }),
  )
  const [wide, setWide] = useState(false)
  const root = useRef<HTMLElement>(null)
  const change = (patch: Partial<Options>) => {
    const next = { ...options, ...patch }
    localStorage.setItem(key, JSON.stringify(next))
    set(next)
  }
  const chapter = doc.chapters[page]
  const pair = options.mode === 'pair' && wide
  const strip = options.mode === 'strip'
  const slide = !comic && options.mode === 'slide' && !locating && chapter.slideHtml
  const split = comic && options.mode === 'split'
  const [half, chooseHalf] = useState(() => readJson(key + '-half', { page: -1, second: false }))
  const second = half.page === page && half.second
  const side = split ? (options.rtl !== second ? 'right' : 'left') : undefined
  useLayoutEffect(() => {
    if (!split) return
    const turn = (event: Event) => {
      const step = (event as CustomEvent<number>).detail
      if (step !== 1 && step !== -1) return
      const same = !!root.current?.querySelector('[data-comic-half]') && (step > 0 ? !second : second)
      const next = same ? page : page + step
      if (next < 0 || next >= doc.chapters.length) return
      if (same) event.preventDefault()
      const state = { page: next, second: same ? !second : step < 0 }
      localStorage.setItem(key + '-half', JSON.stringify(state))
      chooseHalf(state)
    }
    window.addEventListener('latice-pdf-column', turn)
    return () => window.removeEventListener('latice-pdf-column', turn)
  }, [page, split, second, doc, key])
  useLayoutEffect(() => {
    const target = root.current!
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 510))
    observer.observe(target)
    return () => observer.disconnect()
  }, [])
  function leaf(i: number) {
    return (
      <ComicLeaf
        key={i}
        side={side}
        html={doc.chapters[i].html}
        trim={options.trim}
        page={i}
        current={page === i}
      />
    )
  }
  const modes = comic
    ? ([
        ['single', '单页', '按屏宽显示，每次翻一页', File],
        ['pair', '双页', '横屏并排，每次翻两页', BookOpen],
        ['split', '跨页分读', '横向跨页分两次翻看，普通页保持整图', Columns2],
        ['strip', '连续条漫', '上下滑动，画面无缝衔接', Rows2],
      ] as const)
    : ([
        ['slide', '幻灯片', '保留图文位置与配色，复杂页面自动转为正文', Presentation],
        ['text', '文字阅读', '按屏宽重排，方便放大文字与摘录', AlignLeft],
      ] as const)
  return (
    <>
      <article
        ref={root}
        className={comic ? 'comic-pages' : undefined}
        data-pair={pair || undefined}
        data-comic-split={split || undefined}
        data-continuous={strip || undefined}
      >
        {comic ? (
          strip ? (
            <Continuous page={page} ratio={ratio} count={doc.chapters.length} onRead={onRead}>
              {leaf}
            </Continuous>
          ) : (
            <div className="comic-display" data-rtl={options.rtl}>
              {leaf(page)}
              {pair && doc.chapters[page + 1] && leaf(page + 1)}
            </div>
          )
        ) : slide ? (
          <SlideView html={slide} fallback={chapter.html} key={page} />
        ) : (
          <div dangerouslySetInnerHTML={{ __html: chapter.html }} />
        )}
      </article>
      {tools &&
        createPortal(
          <div
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <Drawer title={comic ? uiText('漫画版式') : uiText('幻灯片版式')} short done kind="document-format" close={close}>
              <div className="document-tools">
                {modes.map(([mode, name, hint, Icon]) => (
                  <button
                    key={mode}
                    aria-label={name}
                    aria-pressed={options.mode === mode}
                    onClick={() => change({ mode })}
                  >
                    <Icon />
                    <span>
                      {name}
                      <small>{uiText(hint)}</small>
                    </span>
                    {options.mode === mode && <Check />}
                  </button>
                ))}
                {comic && (options.mode === 'pair' || split) && (
                  <label className="row">
                    {uiText('右页在前')}
                    <input
                      type="checkbox"
                      checked={options.rtl}
                      onChange={(e) => change({ rtl: e.target.checked })}
                    />
                  </label>
                )}
                {comic && (
                  <label className="row">
                    {uiText('智能裁边')}
                    <input
                      type="checkbox"
                      checked={options.trim > 0}
                      onChange={(e) => change({ trim: e.target.checked ? 100 : 0 })}
                    />
                  </label>
                )}
                {comic && !!options.trim && (
                  <label className="scale-control">
                    {uiText('裁边幅度')}
                    <input
                      aria-label={uiText('裁边幅度')}
                      type="range"
                      min={5}
                      max={100}
                      step={5}
                      style={sliderRail(options.trim)}
                      value={options.trim}
                      onChange={(e) => change({ trim: +e.target.value })}
                    />
                    <output>{options.trim}%</output>
                  </label>
                )}
                {!comic && chapter.speakerNotes && (
                  <details className="speaker-notes" key={page}>
                    <summary>
                      <StickyNote size={19} />
                      <span>{uiText('本页演讲者备注')}</span>
                      <ChevronDown size={16} />
                    </summary>
                    <p>{chapter.speakerNotes}</p>
                    <small>{uiText('仅在此查看，不加入正文、搜索与阅读助手。')}</small>
                  </details>
                )}
                {options.mode === 'pair' && !wide && <small>{uiText('可用宽度不足，暂时按单页显示。')}</small>}
                {!comic && options.mode === 'slide' && !slide && (
                  <small>{uiText('本页正在使用文字阅读，以便完整显示内容。')}</small>
                )}
                {comic && (
                  <small>
                    {split ? uiText('分读时点两侧或使用翻页键切换半页。') : ''}
                    {uiText('版式按文件记住。点中央工具栏的「原图」可以放大查看当前页。')}
                  </small>
                )}
              </div>
            </Drawer>
          </div>,
          document.body,
        )}
    </>
  )
}

// Fit in final WebView metrics (including substitute fonts), never clip a
// paragraph or silently discard overflowing content on an unsupported slide.
function SlideView({ html, fallback }: { html: string; fallback: string }) {
  const root = useRef<HTMLDivElement>(null)
  const [plain, showPlain] = useState(false)
  useLayoutEffect(() => {
    const target = root.current!
    const fit = () => {
      if (!target.clientWidth) return
      // Batch geometry reads. Check children too because centered text can overflow upward.
      let boxes = Array.from(target.querySelectorAll<HTMLElement>('[data-slide-font]'))
      const width = target.clientWidth
      for (let pass = 0; pass < 9 && boxes.length; pass++) {
        for (const box of boxes)
          box.style.fontSize = Number(box.dataset.slideFont) * width * (1 - pass * 0.065) + 'px'
        boxes = boxes.filter((box) => {
          const bounds = box.getBoundingClientRect()
          const first = box.firstElementChild?.getBoundingClientRect()
          const last = box.lastElementChild?.getBoundingClientRect()
          return (
            box.scrollHeight > box.clientHeight + 1 ||
            box.scrollWidth > box.clientWidth + 1 ||
            (!!first && first.top < bounds.top - 0.5) ||
            (!!last && last.bottom > bounds.bottom + 0.5)
          )
        })
      }
      if (boxes.length) showPlain(true)
    }
    if (plain) return
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(target)
    return () => observer.disconnect()
  }, [html, plain])
  return (
    <div
      ref={root}
      className={plain ? undefined : 'slide-stage'}
      dangerouslySetInnerHTML={{ __html: plain ? fallback : html }}
    />
  )
}

import { interfaceLocale, uiText } from './i18n'
import { readingNumber } from './reading-labels'
import { useRef, useState, useLayoutEffect, type ReactNode } from 'react'
import './reading-bars.css'
import { Cover } from './BookCover'
import { sampleBook } from './library'
import type { Prefs } from './Panels'
import {
  List,
  Ellipsis,
  RotateCw,
  ArrowLeft,
  ArrowRight,
  EllipsisVertical,
  GalleryHorizontalEnd,
  ScrollText,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Headphones,
  ZoomIn,
  PenLine,
  Search,
  NotebookPen,
  Moon,
  Sun,
  SunDim,
  Settings2,
  MessageCircle,
} from 'lucide-react'
import { PageMotion, pageX } from './page-turn'
import { ReadingSeek, type SeekProps } from './ReadingSeek'

type Editor = { p: Prefs; patch: (values: Partial<Prefs>) => void; fixed: boolean }
export function ZoneMap() {
  return (
    <div className="turn-map" aria-label={uiText('点按区域示意图')}>
      <span>
        <ArrowLeft size={19} aria-hidden="true" />
        {uiText('上一页')}
      </span>
      <span>
        <EllipsisVertical size={19} aria-hidden="true" />
        {uiText('阅读工具栏')}
      </span>
      <span>
        <ArrowRight size={19} aria-hidden="true" />
        {uiText('下一页')}
      </span>
    </div>
  )
}

const samplePages = [
  [sampleBook('classic-25192')!, '见藐小微物，必细察其纹理。'],
  [sampleBook('classic-23873')!, '蒹葭苍苍，白露为霜。'],
] as const

// Exercise the reader's actual motion controller without changing reading progress.
function TurnSample({ p, preview }: { p: Prefs; preview: number }) {
  const viewport = useRef<HTMLSpanElement>(null)
  const [motion] = useState(() => new PageMotion())
  const [count, replay] = useState(0)
  const vertical = p.turnAxis === 'vertical'
  const first = useRef(true)
  useLayoutEffect(() => {
    const node = viewport.current!
    const axis = vertical ? 'scrollTop' : 'scrollLeft'
    const distance = vertical ? node.clientHeight : pageX(node, 1)
    if (first.current) {
      first.current = false
      return
    }
    const reverse = Math.abs(node[axis]) > Math.abs(distance) / 2
    motion.travel(node, axis, reverse ? 0 : distance, p)
    return () => motion.stop()
  }, [preview, count, p.turnSpeed, vertical, p.reverseSwipe])
  return (
    <button className="turn-sample" aria-label={uiText('预览翻页动效')} onClick={() => replay((n) => n + 1)}>
      <span className="turn-demo-window" aria-hidden="true">
        <span
          ref={viewport}
          className="turn-demo"
          data-vertical={vertical}
          data-reverse={!vertical && p.reverseSwipe}
        >
          {samplePages.map(([book, quote]) => (
            <span key={book.id} className="turn-demo-page">
              <Cover book={book} />
              <span>
                <strong>{book.title}</strong>
                <small>{quote}</small>
              </span>
            </span>
          ))}
        </span>
        <span className="turn-demo-edge" hidden />
      </span>
      <RotateCw size={18} aria-hidden="true" />
    </button>
  )
}

export function TurnOptions({ p, patch, fixed }: Editor) {
  const [preview, replay] = useState(0)
  const options = (key: 'turnAxis' | 'turnEffect', items: string[][]) => (
    <div className="choices" data-turn-choice={key}>
      {items.map(([value, label]) => (
        <button
          key={value}
          className={p[key] === value ? 'chosen' : ''}
          aria-pressed={p[key] === value}
          onClick={() => {
            patch({ [key]: value })
            if (key === 'turnEffect') replay((n) => n + 1)
          }}
        >
          {key === 'turnAxis' &&
            (value === 'horizontal' ? <GalleryHorizontalEnd size={19} /> : <ScrollText size={19} />)}
          {uiText(label)}
        </button>
      ))}
    </div>
  )
  const check = (key: 'volumeTurn' | 'volumeReverse' | 'reverseSwipe', label: string) => (
    <label className="row">
      {uiText(label)}
      <input type="checkbox" checked={p[key]} onChange={(e) => patch({ [key]: e.target.checked })} />
    </label>
  )
  return (
    <div className="turn-options">
      <h3>{uiText('阅读方式')}</h3>
      {options('turnAxis', [
        ['horizontal', '横向翻页'],
        ['vertical', fixed ? '上下翻页' : '纵向滚动'],
      ])}
      <p className="hint">
        {fixed
          ? uiText('放大后可拖动查看，轻点两侧仍可翻页。')
          : p.turnAxis === 'vertical'
            ? uiText('滑到章末，再上滑进入下一章。')
            : p.reverseSwipe
              ? uiText('向右轻扫翻到下一页。')
              : uiText('向左轻扫翻到下一页。')}
      </p>
      <h3>{uiText('轻点书页')}</h3>
      <ZoneMap />
      <p className="hint">
        {uiText(p.turnAxis === 'vertical'
          ? '点按区域固定。从书页右上方下拉，松手添加书签，再下拉一次取消。'
          : '点按区域固定。下拉书页，松手添加书签，再下拉一次取消。')}
      </p>
      <div className="turn-switches">
        {p.turnAxis === 'horizontal' && check('reverseSwipe', '向右滑动翻到下一页')}
        {check('volumeTurn', '音量键翻页')}
        {p.volumeTurn && check('volumeReverse', '对调音量加减键')}
      </div>
      {p.volumeTurn && (
        <p className="hint">
          {p.volumeReverse ? uiText('音量加翻下一页，减翻上一页。') : uiText('音量减翻下一页，加翻上一页。')}
          {uiText('按住连续翻页，打开菜单后可调音。')}
        </p>
      )}
      <h3 className="turn-caption">
        {uiText('翻页动效')}<small>{uiText('轻点预览')}</small>
      </h3>
      <TurnSample p={p} preview={preview} />
      {options('turnEffect', [
        ['slide', '推移'],
        ['cover', '纸页'],
        ['fade', '淡化'],
        ['none', '无'],
      ])}
      {p.turnEffect !== 'none' && (
        <label className="row">
          {uiText('动画速度')}
          <select
            className="field"
            value={p.turnSpeed}
            onChange={(e) => patch({ turnSpeed: Number(e.target.value) })}
          >
            <option value="135">{uiText('快')}</option>
            <option value="215">{uiText('标准')}</option>
            <option value="335">{uiText('慢')}</option>
          </select>
        </label>
      )}
    </div>
  )
}

export type ReaderAction =
  | '目录'
  | '搜索'
  | '书签笔记'
  | 'voice'
  | 'note'
  | 'ink'
  | 'tools'
  | 'ai'
  | 'annotate'
  | 'exit'
  | 'guide'
  | 'bookmark'
  | 'menu'
  | 'photo'
  | 'layout'
  | 'format'
  | 'scan'

type MenuProps = Editor &
  SeekProps & {
    visible: boolean
    listening?: ReactNode
    imageBook?: boolean
    formatTool?: string
    name: string
    pageLabel?: string
    title: string
    chapter: number
    total: number
    paged: boolean
    move: (d: number) => void
    action: (a: ReaderAction) => void
    settings: (tab: string) => void
    marked: boolean
    zoom: number
    resize: (n: number) => void
  }

export function ReadingMenu({
  visible,
  listening,
  imageBook,
  formatTool,
  name,
  pageLabel,
  p,
  patch,
  fixed,
  title,
  chapter,
  total,
  paged,
  position,
  seek,
  describe,
  move,
  action,
  settings,
  marked,
  zoom,
  resize,
}: MenuProps) {
  const [quick, expand] = useState(false)
  useLayoutEffect(() => {
    if (visible) expand(false)
  }, [visible])
  const dark = fixed ? p.nightPdf : p.theme === 4
  const night = () =>
    patch(
      fixed
        ? { nightPdf: !dark }
        : dark
          ? { theme: p.dayTheme === 4 ? 0 : p.dayTheme }
          : { dayTheme: p.theme, theme: 4 },
    )
  // Keep the last manual level when briefly following system brightness.
  const manualLevel = useRef(50)
  useLayoutEffect(() => {
    if (p.brightness >= 0) manualLevel.current = p.brightness
  }, [p.brightness])
  const level = p.brightness < 0 ? manualLevel.current : p.brightness
  const locale = interfaceLocale()
  // Short captions keep the six controls legible on compact screens. The
  // accessible names still describe the full actions.
  const options = locale === 'de' ? 'Optionen' : uiText(locale === 'ru' ? '外观' : '设置')
  const penCaption = ['de', 'fr', 'ru'].includes(locale) ? uiText('笔') : undefined
  const tools: [string, typeof List, ReaderAction, string?][] = [
    ['目录', List, '目录'],
    ['笔记', NotebookPen, 'note'],
    [fixed ? '批注' : '手写', PenLine, fixed ? 'annotate' : 'ink', penCaption],
    imageBook ? ['查看原图', ZoomIn, 'photo', uiText('原图')] : ['朗读', Headphones, 'voice'],
    ['AI 助手', MessageCircle, 'ai', 'AI'],
  ]
  const counter = pageLabel || chapter + 1 + ' / ' + total
  const detail = readingNumber(counter, paged || !!pageLabel)
  return (
    <div
      className="reading-bars"
      data-kind={visible ? 'reading-menu' : undefined}
      aria-hidden={!visible}
      inert={!visible}
    >
      <div className="rbar-top" role="group" aria-label={uiText('书籍工具')}>
        <button data-ui-label="返回书架" aria-label={uiText('返回书架')} onClick={() => action('exit')}>
          <ChevronLeft size={27} />
        </button>
        <button
          className="rbar-title"
          aria-label={uiText('查看目录')}
          aria-description={[name, title, detail].filter(Boolean).join(' · ')}
          onClick={() => action('目录')}
        >
          <strong className="cut">{name}</strong>
          <span className="rbar-sub">
            <span className="cut">{title}</span>
            <span title={detail}>{title ? counter : detail}</span>
          </span>
        </button>
        <button aria-label={uiText('搜索')} onClick={() => action('搜索')}>
          <Search />
        </button>
        <button
          className="rbar-flag"
          aria-label={marked ? uiText('移除本页书签') : uiText('添加书签')}
          aria-pressed={marked}
          onClick={() => action('bookmark')}
        >
          <Bookmark fill={marked ? 'currentColor' : 'none'} />
        </button>
        <button aria-label={uiText('更多')} onClick={() => action('tools')}>
          <Ellipsis />
        </button>
      </div>
      <div className="rbar-bottom" data-progress={!quick && !listening && p.showBar}>
        {quick ? (
          <div className="rbar-adjust" role="group" aria-label={uiText('快速调整')}>
            <div className="rbar-type">
              <button
                aria-label={fixed ? uiText('缩小') : uiText('减小字号')}
                disabled={fixed ? zoom <= 0.4 : p.size <= 12}
                onClick={() => (fixed ? resize(Math.max(0.4, zoom - 0.2)) : patch({ size: p.size - 1 }))}
              >
                {fixed ? '−' : 'A'}
              </button>
              {fixed ? (
                <button data-ui-label="适应宽度" aria-label={uiText('适应宽度')} onClick={() => resize(1)}>
                  {Math.round(zoom * 100)}%
                </button>
              ) : (
                <output aria-label={uiText('字号')}>{p.size}</output>
              )}
              <button
                aria-label={fixed ? uiText('放大') : uiText('增大字号')}
                disabled={fixed ? zoom >= 4 : p.size >= 48}
                onClick={() => (fixed ? resize(Math.min(4, zoom + 0.2)) : patch({ size: p.size + 1 }))}
              >
                {fixed ? '+' : 'A'}
              </button>
              <button onClick={night} aria-label={dark ? uiText('日间') : uiText('夜间')}>
                {dark ? <Sun /> : <Moon />} {dark ? uiText('日间') : uiText('夜间')}
              </button>
              <button aria-label={uiText('全部阅读设置')} onClick={() => settings(fixed ? '背景' : '文字')}>
                <Settings2 />
                {uiText('全部设置')}
              </button>
            </div>
            <div className="rbar-light">
              <SunDim />
              <input
                type="range"
                aria-label={uiText('阅读亮度')}
                aria-valuetext={p.brightness === -1 ? uiText('跟随系统') : level + '%'}
                style={{ backgroundSize: ((level - 3) / 97) * 100 + '% 4px,100% 4px' }}
                min={3}
                max={100}
                value={level}
                onChange={(e) => patch({ brightness: +e.target.value })}
              />
              <Sun />
              <button
                aria-pressed={p.brightness === -1}
                aria-label={uiText('跟随系统')}
                onClick={() => patch({ brightness: p.brightness === -1 ? level : -1 })}
              >
                {uiText('自动')}
              </button>
            </div>
            <div className="rbar-links">
              {fixed ? (
                <>
                  <button onClick={() => action('layout')}>{uiText('PDF 版式')}</button>
                  <button onClick={() => action('scan')}>{uiText('识别文字')}</button>
                </>
              ) : (
                <>
                  {imageBook ? (
                    <button onClick={() => action('photo')}>{uiText('原图')}</button>
                  ) : (
                    <button onClick={() => settings('文字')}>{uiText('字体')}</button>
                  )}
                  {formatTool && paged ? (
                    <button onClick={() => action('format')}>{imageBook ? uiText('漫画') : uiText('幻灯片')}</button>
                  ) : (
                    <button onClick={() => settings('排版')}>{uiText('排版')}</button>
                  )}
                </>
              )}
              <button onClick={() => settings('背景')}>{uiText('背景')}</button>
              <button onClick={() => settings('翻页')}>{uiText('翻页')}</button>
            </div>
          </div>
        ) : listening ? listening : p.showBar ? (
          <div className="rbar-progress">
            {total > 1 && (
              <button aria-label={uiText(paged ? '上一页' : '上一章')} disabled={!chapter} onClick={() => move(-1)}>
                <ChevronLeft />
              </button>
            )}
            <ReadingSeek position={position} seek={seek} describe={describe} compact />
            <button
              aria-label={uiText('阅读进度')}
              title={detail}
              className="rbar-percent"
              onClick={() => action('menu')}
            >
              {Math.floor(position * 100)}%
            </button>
            {total > 1 && (
              <button aria-label={uiText(paged ? '下一页' : '下一章')} disabled={chapter >= total - 1} onClick={() => move(1)}>
                <ChevronRight />
              </button>
            )}
          </div>
        ) : null}
        <div className="rbar-actions" role="group" aria-label={uiText('常用工具')}>
          {tools.map(([label, Icon, key, caption]) => (
            <button key={key} aria-label={uiText(label)} onClick={() => action(key)}>
              <Icon />
              {caption ?? uiText(label)}
            </button>
          ))}
          <button aria-label={uiText('阅读设置')} aria-expanded={quick} onClick={() => expand(!quick)}>
            <span aria-hidden="true">Aa</span>{options}
          </button>
        </div>
      </div>
    </div>
  )
}

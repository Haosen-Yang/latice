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
    <div className="turn-map" aria-label="点按区域示意图">
      <span>
        <ArrowLeft size={19} aria-hidden="true" />
        上一页
      </span>
      <span>
        <EllipsisVertical size={19} aria-hidden="true" />
        阅读工具栏
      </span>
      <span>
        <ArrowRight size={19} aria-hidden="true" />
        下一页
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
    <button className="turn-sample" aria-label="预览翻页动效" onClick={() => replay((n) => n + 1)}>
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
          {label}
        </button>
      ))}
    </div>
  )
  const check = (key: 'volumeTurn' | 'volumeReverse' | 'reverseSwipe', label: string) => (
    <label className="row">
      {label}
      <input type="checkbox" checked={p[key]} onChange={(e) => patch({ [key]: e.target.checked })} />
    </label>
  )
  return (
    <div className="turn-options">
      <h3>阅读方式</h3>
      {options('turnAxis', [
        ['horizontal', '横向翻页'],
        ['vertical', fixed ? '上下翻页' : '纵向滚动'],
      ])}
      <p className="hint">
        {fixed
          ? '放大后可拖动查看，轻点两侧仍可翻页。'
          : p.turnAxis === 'vertical'
            ? '滑到章末，再上滑进入下一章。'
            : p.reverseSwipe
              ? '向右轻扫翻到下一页。'
              : '向左轻扫翻到下一页。'}
      </p>
      <h3>轻点书页</h3>
      <ZoneMap />
      <p className="hint">
        点按区域固定。
        {p.turnAxis === 'vertical' ? '从书页右上方下拉' : '下拉书页'}，松手添加书签，再下拉一次取消。
      </p>
      <div className="turn-switches">
        {p.turnAxis === 'horizontal' && check('reverseSwipe', '向右滑动翻到下一页')}
        {check('volumeTurn', '音量键翻页')}
        {p.volumeTurn && check('volumeReverse', '对调音量加减键')}
      </div>
      {p.volumeTurn && (
        <p className="hint">
          {p.volumeReverse ? '音量加翻下一页，减翻上一页。' : '音量减翻下一页，加翻上一页。'}
          按住连续翻页，打开菜单后可调音。
        </p>
      )}
      <h3 className="turn-caption">
        翻页动效<small>轻点预览</small>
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
          动画速度
          <select
            className="field"
            value={p.turnSpeed}
            onChange={(e) => patch({ turnSpeed: Number(e.target.value) })}
          >
            <option value="135">快</option>
            <option value="215">标准</option>
            <option value="335">慢</option>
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
  const level = p.brightness < 0 ? 50 : p.brightness
  const unit = paged ? '页' : '章'
  const tools: [string, typeof List, ReaderAction][] = [
    ['目录', List, '目录'],
    ['笔记', NotebookPen, 'note'],
    [fixed ? '批注' : '手写', PenLine, fixed ? 'annotate' : 'ink'],
    imageBook ? ['原图', ZoomIn, 'photo'] : ['朗读', Headphones, 'voice'],
    ['AI 助手', MessageCircle, 'ai'],
  ]
  const detail = pageLabel
    ? (total > 1 ? '本章 ' : '') + pageLabel + ' 页'
    : chapter + 1 + ' / ' + total + ' ' + unit
  return (
    <div
      className="reading-bars"
      data-kind={visible ? 'reading-menu' : undefined}
      aria-hidden={!visible}
      inert={!visible}
    >
      <div className="rbar-top" role="group" aria-label="书籍工具">
        <button aria-label="返回书架" onClick={() => action('exit')}>
          <ChevronLeft size={27} />
        </button>
        <button className="rbar-title" aria-label="查看目录" onClick={() => action('目录')}>
          <strong className="cut">{name}</strong>
          <span className="rbar-sub">
            <span className="cut">{title}</span>
            <span>{detail}</span>
          </span>
        </button>
        <button aria-label="搜索" onClick={() => action('搜索')}>
          <Search />
        </button>
        <button
          className="rbar-flag"
          aria-label={marked ? '移除本页书签' : '添加书签'}
          aria-pressed={marked}
          onClick={() => action('bookmark')}
        >
          <Bookmark fill={marked ? 'currentColor' : 'none'} />
        </button>
        <button aria-label="更多" onClick={() => action('tools')}>
          <Ellipsis />
        </button>
      </div>
      <div className="rbar-bottom">
        {quick ? (
          <div className="rbar-adjust" role="group" aria-label="快速调整">
            <div className="rbar-type">
              <button
                aria-label={fixed ? '缩小' : '减小字号'}
                disabled={fixed ? zoom <= 0.4 : p.size <= 12}
                onClick={() => (fixed ? resize(Math.max(0.4, zoom - 0.2)) : patch({ size: p.size - 1 }))}
              >
                {fixed ? '−' : 'A'}
              </button>
              {fixed ? (
                <button aria-label="适应宽度" onClick={() => resize(1)}>
                  {Math.round(zoom * 100)}%
                </button>
              ) : (
                <span>{p.size}</span>
              )}
              <button
                aria-label={fixed ? '放大' : '增大字号'}
                disabled={fixed ? zoom >= 4 : p.size >= 48}
                onClick={() => (fixed ? resize(Math.min(4, zoom + 0.2)) : patch({ size: p.size + 1 }))}
              >
                {fixed ? '+' : 'A'}
              </button>
              <button onClick={night} aria-pressed={dark} aria-label={dark ? '日间' : '夜间'}>
                {dark ? <Sun /> : <Moon />} {dark ? '日间' : '夜间'}
              </button>
              <button aria-label="全部阅读设置" onClick={() => settings(fixed ? '背景' : '文字')}>
                <Settings2 />
                全部设置
              </button>
            </div>
            <div className="rbar-light">
              <SunDim />
              <input
                type="range"
                aria-label="阅读亮度"
                aria-valuetext={p.brightness === -1 ? '跟随系统' : level + '%'}
                style={{ backgroundSize: ((level - 3) / 97) * 100 + '% 4px,100% 4px' }}
                min={3}
                max={100}
                value={level}
                onChange={(e) => patch({ brightness: +e.target.value })}
              />
              <Sun />
              <button
                aria-pressed={p.brightness === -1}
                aria-label="跟随系统"
                onClick={() => patch({ brightness: p.brightness === -1 ? 50 : -1 })}
              >
                自动
              </button>
            </div>
            <div className="rbar-links">
              {fixed ? (
                <>
                  <button onClick={() => action('layout')}>PDF 版式</button>
                  <button onClick={() => action('scan')}>识别文字</button>
                </>
              ) : (
                <>
                  {imageBook ? (
                    <button onClick={() => action('photo')}>原图</button>
                  ) : (
                    <button onClick={() => settings('文字')}>字体</button>
                  )}
                  {formatTool && paged ? (
                    <button onClick={() => action('format')}>{imageBook ? '漫画' : '幻灯片'}</button>
                  ) : (
                    <button onClick={() => settings('排版')}>排版</button>
                  )}
                </>
              )}
              <button onClick={() => settings('背景')}>背景</button>
              <button onClick={() => settings('翻页')}>翻页</button>
            </div>
          </div>
        ) : listening ? listening : p.showBar ? (
          <div className="rbar-progress">
            {total > 1 && (
              <button aria-label={'上一' + unit} disabled={!chapter} onClick={() => move(-1)}>
                <ChevronLeft />
              </button>
            )}
            <ReadingSeek position={position} seek={seek} describe={describe} compact />
            <button
              aria-label="阅读进度"
              title={detail}
              className="rbar-percent"
              onClick={() => action('menu')}
            >
              {Math.floor(position * 100)}%
            </button>
            {total > 1 && (
              <button aria-label={'下一' + unit} disabled={chapter >= total - 1} onClick={() => move(1)}>
                <ChevronRight />
              </button>
            )}
          </div>
        ) : null}
        <div className="rbar-actions" role="group" aria-label="常用工具">
          {tools.map(([label, Icon, key]) => (
            <button key={key} aria-label={key === 'photo' ? '查看原图' : label} onClick={() => action(key)}>
              <Icon />
              {key === 'ai' ? 'AI' : label}
            </button>
          ))}
          <button aria-label="阅读设置" aria-expanded={quick} onClick={() => expand(!quick)}>
            <span aria-hidden="true">Aa</span>设置
          </button>
        </div>
      </div>
    </div>
  )
}

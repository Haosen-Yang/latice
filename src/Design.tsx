import { uiText } from './i18n'
import { useLayoutEffect, useState } from 'react'
import { android } from './android'
import { Cover } from './BookCover'
import { Check, CheckCircle2, ChevronDown, Circle, PlayCircle } from 'lucide-react'
import { previewLaunch } from './launch'
import { Drawer } from './Panels'
import { LanguageRow } from './i18n/LanguageRow'
import type { Book } from './library'
import './design.css'
import { WallpaperPicker, clearWallpaper } from './Wallpaper'
export { Wallpaper } from './Wallpaper'

const faces = [
  ['system', '自动', 'var(--ui-auto)'],
  ['native', '系统默认', 'system-ui, sans-serif'],
  ['sans', '思源黑体 · Inter', 'Inter, "Noto Sans SC", sans-serif'],
  ['serif', '思源宋体', '"Noto Serif SC", serif'],
  ['kai', '霞鹜文楷', '"LXGW WenKai Screen", serif'],
]
function FacePicker({ value, select }: { value: string; select: (face: string) => void }) {
  return (
    <details className="ui-type">
      <summary>
        {uiText('界面字体')}<span>{uiText(faces.find(([id]) => id === value)?.[1] || '')}</span>
        <ChevronDown size={17} />
      </summary>
      <div role="group" aria-label={uiText('界面字体')}>
        {faces.map(([id, name, family]) => (
          <button key={id} aria-label={uiText(name)} aria-pressed={id === value} onClick={() => select(id)}>
            <span style={{ fontFamily: family }} aria-hidden="true">
              {uiText('书架 Aa')}
            </span>
            <span>{uiText(name)}</span>
            {id === value && <Check size={19} />}
          </button>
        ))}
      </div>
    </details>
  )
}

const designs = [
  ['paper', '原生白', '#c55112', '#f5f6f9', '#ced5df'],
  ['blue', '极简蓝', '#4266dc', '#ebf2ff', '#90aafb'],
  ['mint', '薄荷绿', '#127966', '#e5f7f1', '#70d7be'],
  ['iris', '鸢尾紫', '#7352cb', '#f2edff', '#b89bfa'],
  ['sand', '暖杏橙', '#b65627', '#fff0dd', '#ffb079'],
  ['slate', '石墨灰', '#333a49', '#edf0f3', '#a8b3c5'],
  ['ink', '水墨山色', '#195949', '#f5ebd7', '#77a48b'],
]
export const initialDesign = {
  style: 'paper',
  uiFont: 'system',
  wallpaper: 0,
  wallpaperBlur: 0,
  wallpaperOpacity: 22,
  wallpaperFocus: 50,
  hero: true,
  showcase: true,
  density: 'normal',
  covers: 'auto',
  launch: 'system',
  reopen: true,
  label: true,
}
export type Design = typeof initialDesign
export function Appearance({
  section,
  reading,
  design: d,
  books = [],
  back,
  change,
  close,
  dark,
  automatic,
  night,
}: {
  section?: string
  reading?: (tab: string) => void
  books?: Book[]
  back?: () => void
  design: Design
  change: (next: Design) => void
  close: () => void
  dark: boolean
  automatic: boolean
  night: (dark: boolean | null) => void
}) {
  const patch = (v: Partial<Design>) => change({ ...d, ...v })
  const [resetError, report] = useState('')
  const [reset, confirmReset] = useState(false)
  useLayoutEffect(() => {
    if (!section || !android) return
    const selectors: Record<string, string> = {
      face: '.ui-type',
      wallpaper: '.wallpaper-settings',
      shelf: '.shelf-look',
    }
    const target =
      selectors[section] &&
      document.querySelector<HTMLElement>('dialog[data-kind="appearance"] ' + selectors[section])
    if (!target) return
    if (target instanceof HTMLDetailsElement) target.open = true
    target.scrollIntoView({ block: 'start' })
  }, [section])
  return (
    <Drawer kind="appearance" title={android ? uiText('外观与主题') : uiText('外观主题')} back={back} close={close} done>
      {!android && <LanguageRow />}
      {android ? (
        <>
          <div className="look-samples" aria-label={uiText('书架外观')} role="group">
            {(
              [
                ['浅色', false],
                ['深色', true],
                ['跟随系统', null],
              ] as const
            ).map(([name, value]) => {
              const selected = automatic ? value === null : value === dark
              const variant = d.covers === 'auto' ? (d.style === 'ink' ? 'classic' : 'edition') : d.covers
              return (
                <button key={name} aria-pressed={selected} onClick={() => night(value)}>
                  <span
                    className="look-scene"
                    aria-hidden="true"
                    data-tone={value === null ? 'auto' : value ? 'dark' : 'light'}
                  >
                    <i />
                    <i />
                    <span className="look-stack">
                      {books.slice(0, 2).map((b) => (
                        <Cover key={b.id} book={b} variant={variant} />
                      ))}
                    </span>
                    <i />
                  </span>
                  <span>{uiText(name)}</span>
                  {selected ? <CheckCircle2 /> : <Circle />}
                </button>
              )
            })}
          </div>
          <div className="look-hue">
            <h3>{uiText('主题色')}</h3>
            <span>{uiText(designs.find(([id]) => id === d.style)?.[1] || '')}</span>
          </div>
          <div className="look-colors" role="group" aria-label={uiText('主题色')}>
            {designs.map(([id, title]) => (
              <button
                key={id}
                aria-label={uiText(title)}
                aria-pressed={d.style === id}
                onClick={() => patch({ style: id })}
              >
                <i data-hue={id}>{d.style === id && <Check />}</i>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="choices" role="group" aria-label={uiText('书架外观')}>
            {(
              [
                ['跟随系统', null],
                ['浅色', false],
                ['深色', true],
              ] as const
            ).map(([name, value]) => {
              const selected = automatic ? value === null : value === dark
              return (
                <button
                  key={name}
                  className={selected ? 'chosen' : ''}
                  aria-pressed={selected}
                  onClick={() => night(value)}
                >
                  {uiText(name)}
                </button>
              )
            })}
          </div>
          <h3>{uiText('主题色')}</h3>
          <div className="theme-grid">
            {designs.map(([id, title, accent, paper, tone]) => (
              <button key={id} aria-pressed={d.style === id} onClick={() => patch({ style: id })}>
                <span
                  className="pigment"
                  aria-hidden="true"
                  style={{ background: paper, color: accent, borderColor: tone }}
                >
                  <i />
                </span>
                <span>
                  {uiText(title)}
                  {d.style === id && <Check size={16} />}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      {android && <WallpaperPicker design={d} patch={patch} books={books} />}
      {android ? (
        <FacePicker value={d.uiFont} select={(uiFont) => patch({ uiFont })} />
      ) : (
        <label className="ui-face row">
          {uiText('界面字体')}
          <select aria-label={uiText('界面字体')} value={d.uiFont} onChange={(e) => patch({ uiFont: e.target.value })}>
            <option value="system">{uiText('自动')}</option>
            <option value="native">{uiText('系统默认')}</option>
            <option value="sans">{uiText('思源黑体 · Inter')}</option>
            <option value="serif">{uiText('思源宋体')}</option>
            <option value="kai">{uiText('霞鹜文楷')}</option>
          </select>
        </label>
      )}
      <p className="hint">
        {android
          ? uiText('用于书架、工具栏和笔记。正文可单独设置。')
          : uiText('书架、工具栏和笔记使用此字体。正文字体可在阅读设置中单独更改。')}
      </p>
      {android && reading && (
        <div className="look-reading">
          <button onClick={() => reading('背景')}>
            {uiText('阅读背景')}
            <ChevronDown />
          </button>
          <button onClick={() => reading('文字')}>
            {uiText('正文字体')}
            <ChevronDown />
          </button>
        </div>
      )}
      {!android && (
        <>
          <div className="launch-setting">
            <h3>{uiText('启动动画')}</h3>
            <button type="button" onClick={previewLaunch}>
              <PlayCircle />
              {uiText('预览动画')}
            </button>
          </div>
          <div className="choices" role="group" aria-label={uiText('启动动画')}>
            {(
              [
                ['system', '跟随系统'],
                ['always', '始终播放'],
                ['off', '关闭'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                aria-pressed={d.launch === value}
                className={d.launch === value ? 'chosen' : ''}
                onClick={() => patch({ launch: value })}
              >
                {uiText(label)}
              </button>
            ))}
          </div>
          {d.launch !== 'off' && (
            <div className="pref-list">
              <label className="row">
                {uiText('返回前台时重播')}
                <input
                  type="checkbox"
                  checked={d.reopen}
                  onChange={(e) => patch({ reopen: e.target.checked })}
                />
              </label>
            </div>
          )}
          {d.launch !== 'off' && (
            <p className="hint">
              {d.launch === 'system' && uiText('系统开启减少动态效果时跳过启动动画。')}
              {d.reopen && uiText('离开书架 15 秒后返回会重播，阅读和记笔记时跳过。')}
            </p>
          )}
        </>
      )}
      <h3 className="shelf-look">{uiText('试读书封面')}</h3>
      {android && books.some((b) => b.example !== undefined) && (
        <div className="look-editions" data-spacing={d.density}>
          {books
            .filter((b) => b.example !== undefined)
            .slice(0, 4)
            .map((b) => (
              <Cover
                key={b.id}
                book={b}
                variant={d.covers === 'auto' ? (d.style === 'ink' ? 'classic' : 'edition') : d.covers}
              />
            ))}
        </div>
      )}
      <div className="choices">
        {[
          ['auto', '跟随主题'],
          ['edition', '精装'],
          ['modern', '几何'],
          ['classic', '水墨'],
        ].map(([key, text]) => (
          <button
            key={key}
            className={d.covers === key ? 'chosen' : ''}
            onClick={() => patch({ covers: key })}
          >
            {uiText(text)}
          </button>
        ))}
      </div>
      <h3>{uiText('书架密度')}</h3>
      <div className="choices">
        {[
          ['loose', '宽松'],
          ['normal', '标准'],
          ['dense', '紧凑'],
        ].map(([key, text]) => (
          <button
            key={key}
            className={d.density === key ? 'chosen' : ''}
            onClick={() => patch({ density: key })}
          >
            {uiText(text)}
          </button>
        ))}
      </div>
      <div className="pref-list">
        <label className="row">
          {uiText('显示书库精选')}
          <input
            type="checkbox"
            checked={d.showcase}
            onChange={(e) => patch({ showcase: e.target.checked })}
          />
        </label>
        <label className="row">
          {uiText('显示继续阅读')}
          <input type="checkbox" checked={d.hero} onChange={(e) => patch({ hero: e.target.checked })} />
        </label>
        <label className="row">
          {uiText('显示作者与文件格式')}
          <input type="checkbox" checked={d.label} onChange={(e) => patch({ label: e.target.checked })} />
        </label>
      </div>
      <p className="hint">{uiText('书架风格与正文配色可分别设置。导入的书籍会保留原封面。')}</p>
      {reset && (
        <p className="hint">
          {android ? uiText('将恢复默认主题、字体和书架布局。') : uiText('将恢复默认主题、字体、书架和启动动画。')}
          {d.wallpaper ? uiText('所选背景也会移除，原图仍保留在相册中。') : ''}
        </p>
      )}
      <div className={android ? 'look-reset' : 'row'}>
        {reset && <button onClick={() => confirmReset(false)}>{uiText('取消')}</button>}
        <button
          className={reset ? 'warn' : 'text-btn'}
          onClick={async () => {
            if (android && !reset) {
              confirmReset(true)
              return
            }
            if (android && d.wallpaper) {
              try {
                await clearWallpaper()
              } catch {
                report('背景图片未能移除，请重新尝试。')
                return
              }
            }
            report('')
            confirmReset(false)
            change(initialDesign)
            night(null)
          }}
        >
          {reset ? uiText('确认恢复') : uiText('恢复默认外观')}
        </button>
        {resetError && <p role="alert">{resetError}</p>}
      </div>
    </Drawer>
  )
}
const editions = [
  ['#e4f4f4', '#152e42', 'SIX RECORDS OF A FLOATING LIFE'],
  ['#0e3440', '#f0f4da', 'THE CLASSIC OF MOUNTAINS AND SEAS'],
  ['#f04e37', '#241815', 'A CALL TO ARMS'],
  ['#2448ad', '#f8f4dd', 'THREE HUNDRED TANG POEMS'],
  ['#f5dce1', '#542545', 'BOOK OF SONGS'],
  ['#fac866', '#392e25', 'RECORDS OF THE GRAND HISTORIAN'],
]
const art = [
  <g>
    <circle cx="198" cy="208" r="48" fill="#fa8d63" />
    {['#b5dedc', '#90ccce', '#5cb2c4', '#3896b5', '#227799', '#115479', '#153755'].map((c, i) => (
      <path
        key={c}
        d={
          'M-10 ' +
          (217 + i * 30) +
          ' C105 ' +
          (313 + i * 20) +
          ' 175 ' +
          (118 + i * 42) +
          ' 310 ' +
          (205 + i * 30) +
          'V460H-10Z'
        }
        fill={c}
      />
    ))}
  </g>,
  <g>
    <circle cx="108" cy="260" r="89" fill="#f5b46b" />
    {['#65af9f', '#389082', '#156b6b', '#124856', '#092733'].map((c, i) => (
      <path
        key={i}
        d={
          'M-10 ' +
          (234 + i * 35) +
          'L' +
          (55 + i * 9) +
          ' ' +
          (260 + i * 37) +
          'L' +
          (205 - i * 15) +
          ' ' +
          (170 + i * 48) +
          'L310 ' +
          (267 + i * 30) +
          'V460H-10Z'
        }
        fill={c}
      />
    ))}
    <g stroke="#f7d594" strokeWidth="1.2" fill="none">
      {Array.from({ length: 10 }, (_, i) => (
        <path key={i} d={'M-10 ' + (300 + i * 12) + 'q96 -98 169 2t158 -46'} />
      ))}
    </g>
  </g>,
  <g>
    {Array.from({ length: 17 }, (_, i) => (
      <path
        key={i}
        fill={i % 2 ? '#2c1920' : '#f9b78b'}
        transform={'rotate(' + i * 10 + ' 59 422)'}
        d="M59 422 44 177 61 173Z"
      />
    ))}
    <circle cx="59" cy="422" r="60" fill="#251c1e" />
    <circle cx="59" cy="422" r="29" fill="#f97157" />
  </g>,
  <g>
    <circle cx="188" cy="261" r="79" fill="#f5eace" />
    <circle cx="46" cy="170" r="4" fill="#b1defc" />
    <circle cx="84" cy="222" r="2" fill="#b1defc" />
    <path d="M-10 325Q160 195 310 386V460H-10" fill="#121f58" />
    <path d="M-10 463Q120 247 310 301V460H-10" fill="#497ddd" />
    <g fill="none" stroke="#a2c8f9" strokeWidth="1.8">
      {Array.from({ length: 21 }, (_, i) => (
        <path key={i} d={'M-10 ' + (330 + i * 9) + 'q170 58 320 ' + (-77 + i * 5)} />
      ))}
    </g>
  </g>,
  <g>
    {[
      [41, 353, 91, '#e68789'],
      [212, 362, 86, '#965c99'],
      [150, 248, 74, '#eb5765'],
    ].map(([x, y, size, c], i) => (
      <g key={i} transform={'translate(' + x + ' ' + y + ') rotate(' + i * 21 + ')'}>
        {Array.from({ length: 7 }, (_, j) => (
          <ellipse
            key={j}
            fill={String(c)}
            cy={-Number(size) * 0.59}
            rx={Number(size) * 0.34}
            ry={Number(size) * 0.67}
            transform={'rotate(' + (j * 360) / 7 + ')'}
          />
        ))}
        <circle r={+size * 0.25} fill="#fbcb62" />
      </g>
    ))}
  </g>,
  <g>
    {Array.from({ length: 11 }, (_, i) => (
      <path
        key={i}
        d={'M' + (12 + i * 19) + ' 470V282a128 128 0 0 1 256 0V470Z'}
        fill={i === 10 ? '#49372d' : '#fac866'}
        stroke={i % 3 === 0 ? '#503525' : '#b96231'}
        strokeWidth="7"
      />
    ))}
  </g>,
]
export function ModernCover({ book }: { book: Book }) {
  const i = book.example!,
    [paper, ink, english] = editions[i]
  return (
    <svg
      className="geometry"
      viewBox="0 0 300 450"
      xmlns="http://www.w3.org/2000/svg"
      style={{ background: paper, color: ink }}
    >
      {art[i]}
      <g fontFamily="Arial, Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">
        <text x="28" y="37" letterSpacing="1" fontSize={english.length > 27 ? 10 : 12} fontWeight="600">
          {english}
        </text>
        <text
          x="24"
          y={i === 2 ? 126 : 106}
          letterSpacing={book.title.length > 4 ? 0 : 3}
          fontSize={i === 2 ? 88 : book.title.length > 4 ? 47 : book.title.length === 2 ? 68 : 55}
          fontWeight="800"
        >
          {book.title}
        </text>
        <text x="30" y={i === 2 ? 161 : 145} fontSize="19" letterSpacing="3">
          {book.author}
        </text>
      </g>
    </svg>
  )
}

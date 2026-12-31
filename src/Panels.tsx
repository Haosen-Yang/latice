import { uiText, interfaceLocale } from './i18n'
import { readableInk } from './BookArticle'
import { android } from './android'
import { TurnOptions } from './mobile-reading'
import { Drawer } from './Drawer'
export { Drawer } from './Drawer'
import { Typefaces, fontFamily } from './Typefaces'
export { fontFamily } from './Typefaces'
import { useAppearance } from './appearance'
import { ResourceControl } from './Resources'
import { Plus, Minus, Cloud } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X, Check, Copy, RefreshCw, Link2 } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { activateSync, disconnect, syncNow, useSync } from './sync'
import { readJson } from './library'

export type Panel =
  | 'stats'
  | 'organize'
  | 'bookInfo'
  | 'allText'
  | 'devices'
  | 'appearance'
  | 'settings'
  | 'sync'
  | 'ai'
  | 'toc'
  | 'note'
  | 'menu'
  | 'groups'
  | 'group'
  | 'manage'
  | 'search'
  | 'import'
  | 'rename'
  | null
export type Props = { close: () => void }
export const themes = [
  ['瓷白', '#fdfdfb', '#262720'],
  ['暖纸', '#faf5e8', '#3b3328'],
  ['豆青', '#e1ecdf', '#283e34'],
  ['浅灰', '#e9ecee', '#2b353b'],
  ['夜读', '#222727', '#d2d3cd'],
]
export const defaults = {
  font: '思源宋体',
  fontId: '',
  latin: 'Source Serif 4',
  latinId: '',
  latinCustom: '',
  size: 20,
  line: 1.9,
  width: 700,
  theme: 0,
  customFont: '',
  bg: '#eee6d3',
  ink: '#302b20',
  letter: 0.5,
  indent: true,
  publisherLayout: true as boolean | 'original',
  epubDirection: 'auto' as 'auto' | 'vertical-rl' | 'horizontal',
  publisherColors: true,
  clock: 'bl',
  battery: 'br',
  progress: 'bc',
  chapter: 'tl',
  bookTitle: 'hide',
  page: 'hide',
  barSize: 13,
  weight: 400,
  paragraph: 0.75,
  margin: 22,
  top: 18,
  align: 'justify',
  image: false,
  opacity: 18,
  fit: 'cover',
  toolbar: 'top',
  nightPdf: false,
  showBar: true,
  mode: 'scroll',
  turnAxis: 'horizontal',
  turnEffect: 'slide',
  turnSpeed: 215,
  reverseSwipe: false,
  volumeTurn: false,
  volumeReverse: false,
  keepAwake: false,
  brightness: -1,
  dayTheme: 0,
  showStatus: true,
  // In Android full screen, page information is opt-in, independent of the desktop layout.
  pageStatus: false,
}
export type Prefs = typeof defaults
export const readColors = (p: Prefs) => (p.theme === 5 ? ['自定', p.bg, p.ink] : themes[p.theme])
const positions = {
  hide: '隐藏',
  tl: '左上',
  tc: '上方居中',
  tr: '右上',
  bl: '左下',
  bc: '下方居中',
  br: '右下',
}
export const items = [
  ['书名', 'bookTitle'],
  ['章节', 'chapter'],
  ['时间', 'clock'],
  ['电量', 'battery'],
  ['进度', 'progress'],
  ['页码', 'page'],
] as const
export function Paper({ prefs: p }: { prefs: Prefs }) {
  const { image } = useAppearance()
  return p.image && image ? (
    <div
      className="paper-image"
      style={{
        backgroundImage: 'url(' + image + ')',
        opacity: p.opacity / 100,
        backgroundSize: p.fit === 'repeat' ? '240px auto' : p.fit,
        backgroundRepeat: p.fit === 'repeat' ? 'repeat' : 'no-repeat',
      }}
    />
  ) : null
}
type SettingProps = {
  prefs: Prefs
  change: (p: Prefs) => void
  initialTab?: string
  epub?: boolean
  backToMenu?: () => void
  fixed?: boolean
  own?: boolean
  perBook?: (value: boolean) => void
}
export function Settings({
  prefs: p,
  change,
  close,
  fixed = false,
  epub = !fixed,
  own,
  perBook,
  initialTab,
  backToMenu,
}: SettingProps & Props) {
  const [tab, choose] = useState(initialTab ?? (fixed ? '背景' : '文字'))
  const strip = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const tabs = strip.current
    const selected = tabs?.querySelector('.chosen')
    if (!tabs || !selected) return
    const reveal = () => {
      if (tabs.scrollWidth <= tabs.clientWidth) return
      const { left, right } = tabs.getBoundingClientRect()
      const rect = selected.getBoundingClientRect()
      if (rect.left < left || rect.right > right) tabs.scrollLeft += (rect.left + rect.right - left - right) / 2
    }
    // A rotation can clip the selected tab even when the selection has not changed.
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(tabs)
    return () => observer.disconnect()
  }, [tab])
  const { family, image } = useAppearance(p.fontId)
  const english = useAppearance(p.latinId)
  const [profiles, setProfiles] = useState(() =>
    readJson<{ name: string; value: Prefs }[]>('moyu-styles', []),
  )
  const [name, rename] = useState('')
  const [removing, confirmRemoval] = useState('')
  const [beforeReset, remember] = useState<{ prefs: Prefs; own?: boolean }>()
  // A new edit, a synced change or a switch to another scope must invalidate undo.
  const previous = p === defaults && own === beforeReset?.own ? beforeReset?.prefs : undefined
  const patch = (values: Partial<Prefs>) => change({ ...p, ...values })
  const [, background, color] = readColors(p)
  const save = (styles: typeof profiles) => {
    confirmRemoval('')
    setProfiles(styles)
    localStorage.setItem('moyu-styles', JSON.stringify(styles))
  }
  const range = (label: string, key: keyof Prefs, min: number, max: number, step = 1) => {
    const value = Number(p[key])
    const adjust = (amount: number) => patch({ [key]: Number((value + amount).toFixed(2)) })
    return (
      <div className="range-row">
        <span>{uiText(label)}</span>
        <div className="scale-control">
          <button type="button" title={uiText('减小') + uiText(label)} disabled={value <= min} onClick={() => adjust(-step)}>
            <Minus />
          </button>
          <input
            style={
              {
                '--rail':
                  'linear-gradient(90deg,var(--accent) ' +
                  (100 * (value - min)) / (max - min) +
                  '%,var(--line) 0)',
              } as React.CSSProperties
            }
            type="range"
            aria-label={uiText(label)}
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={(e) => patch({ [key]: Number(e.target.value) })}
          />
          <button type="button" title={uiText('增大') + uiText(label)} disabled={value >= max} onClick={() => adjust(step)}>
            <Plus />
          </button>
        </div>
        <output>{value}</output>
      </div>
    )
  }
  const toggle = (label: string, key: keyof Prefs) => (
    <label className="row">
      {uiText(label)}
      <input type="checkbox" checked={!!p[key]} onChange={(e) => patch({ [key]: e.target.checked })} />
    </label>
  )
  return (
    <Drawer kind="settings" title={uiText('阅读设置')} close={close} back={backToMenu} done>
      {perBook && !android && (
        <label className="row scope">
          {uiText('仅对此书使用独立设置')}
          <input type="checkbox" checked={own} onChange={(e) => perBook(e.target.checked)} />
        </label>
      )}
      <div ref={strip} className="choices section-tabs" role="group" aria-label={uiText('阅读选项')}>
        {[...(fixed ? [] : ['文字', '排版']), '背景', ...(android ? ['翻页'] : []), '界面', '方案'].map(
          (t) => (
            <button
              key={t}
              aria-pressed={tab === t}
              className={tab === t ? 'chosen' : ''}
              onClick={(e) => {
                choose(t)
                confirmRemoval('')
                e.currentTarget.closest('.sheet-body')?.scrollTo(0, 0)
              }}
            >
              {uiText(t)}
            </button>
          ),
        )}
      </div>
      {android && perBook && (
        <label className="row scope" data-book-scope="">
          {uiText('仅对本书生效')}
          <input type="checkbox" checked={own} onChange={(e) => perBook(e.target.checked)} />
        </label>
      )}
      {tab === '翻页' && <TurnOptions p={p} patch={patch} fixed={fixed} />}
      {(android ? !fixed && (tab === '文字' || tab === '背景') : tab !== '界面' && tab !== '翻页') && (
        <div
          className="preview"
          style={{
            background,
            color,
            fontSize: p.size,
            fontWeight: p.weight,
            fontFamily: fontFamily(p, family, english.family),
            lineHeight: p.line,
            letterSpacing: p.letter,
          }}
        >
          <Paper prefs={p} />
          {android ? (
            epub && tab === '背景' && p.publisherColors !== false ? (
              <>
                海上生<span style={{ color: readableInk('#24659a', background) }}>明月</span>，天涯共此时。
              </>
            ) : (
              '海上生明月，天涯共此时。'
            )
          ) : (
            '见藐小微物，必细察其纹理。'
          )}
          <span className="latin-sample">
            {android ? 'A Room of One’s Own' : 'A Room of One’s Own · 1929'}
          </span>
        </div>
      )}
      {tab === '文字' && (
        <>
          <Typefaces p={p} patch={patch} />
          <div className="ranges">
            {range('字号', 'size', 12, 48)}
            {range('字重', 'weight', 300, 900, 100)}
            {range('字距', 'letter', -1, 6, 0.5)}
            {range('行距', 'line', 1.15, 3, 0.05)}
          </div>
          <p className="hint">{uiText('可导入 TTF、OTF、WOFF、WOFF2。缺少系统字体时会自动替换。')}</p>
        </>
      )}
      {tab === '排版' && (
        <>
          {epub && (
            <>
              <h3>{uiText('EPUB 排版')}</h3>
              <div className="choices" role="group" aria-label={uiText('EPUB 排版')}>
                {(
                  [
                    ['original', '原书精排'],
                    [true, '智能优化'],
                    [false, '自定义'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={label}
                    aria-pressed={p.publisherLayout === mode}
                    className={p.publisherLayout === mode ? 'chosen' : ''}
                    onClick={() => patch({ publisherLayout: mode })}
                  >
                    {uiText(label)}
                  </button>
                ))}
              </div>
              <p className="hint">
                {p.publisherLayout === false
                  ? uiText('按你的设置统一对齐、缩进和字形。')
                  : p.publisherLayout === 'original'
                    ? uiText('优先使用书中内嵌的字体、字号比例、缩进和图文布局。')
                    : uiText('保留标题、诗行和重点样式，使用你喜欢的字体和行距。')}
              </p>
              <h3>{uiText('文字方向')}</h3>
              <div className="choices" role="group" aria-label={uiText('文字方向')}>
                {(
                  [
                    ['auto', '随原书'],
                    ['horizontal', '横排'],
                    ['vertical-rl', '竖排'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={label}
                    aria-pressed={(p.epubDirection ?? 'auto') === mode}
                    className={(p.epubDirection ?? 'auto') === mode ? 'chosen' : ''}
                    onClick={() => patch({ epubDirection: mode })}
                  >
                    {uiText(label)}
                  </button>
                ))}
              </div>
            </>
          )}
          <h3>{uiText('正文对齐')}</h3>
          <div className="choices">
            {[
              ['left', '左对齐'],
              ['justify', '两端对齐'],
              ['center', '居中'],
            ].map(([key, label]) => (
              <button
                key={key}
                aria-pressed={p.align === key}
                className={p.align === key ? 'chosen' : ''}
                onClick={() => patch({ align: key })}
              >
                {uiText(label)}
              </button>
            ))}
          </div>
          <div className="ranges">
            {range('段间距', 'paragraph', 0, 2.5, 0.05)}
            {range('左右留白', 'margin', 4, 80, 2)}
            {range('上下留白', 'top', 0, 80, 2)}
            {range('最大栏宽', 'width', 420, 1400, 20)}
          </div>
          {toggle('首行缩进两字', 'indent')}
          {!android && (
            <>
              <h3>{uiText('左右滑动')}</h3>
              <div className="choices">
                <button
                  className={p.mode === 'scroll' ? 'chosen' : ''}
                  onClick={() => patch({ mode: 'scroll' })}
                >
                  {uiText('切换章节')}
                </button>
                <button
                  className={p.mode === 'screen' ? 'chosen' : ''}
                  onClick={() => patch({ mode: 'screen' })}
                >
                  {uiText('翻动一屏')}
                </button>
              </div>
            </>
          )}
        </>
      )}
      {tab === '背景' && (
        <>
          <h3>{uiText('阅读配色')}</h3>
          <div className="swatches">
            {[...themes, ['自定', p.bg, p.ink]].map(([label, background, color], i) => (
              <button
                key={label}
                aria-label={uiText(label)}
                aria-pressed={p.theme === i}
                onClick={() => patch({ theme: i })}
              >
                <span style={{ background, color }} aria-hidden="true">
                  {android ? (
                    <b className="swatch-face" style={{ fontFamily: fontFamily(p, family, english.family) }}>
                      Aa
                    </b>
                  ) : (
                    'Aa'
                  )}
                  {p.theme === i && <Check size={14} />}
                </span>
                {uiText(label)}
              </button>
            ))}
          </div>
          {p.theme === 5 && (
            <div className="row">
              <label>
                {uiText('背景')} <input type="color" value={p.bg} onChange={(e) => patch({ bg: e.target.value })} />
              </label>
              <label>
                {uiText('文字')} <input type="color" value={p.ink} onChange={(e) => patch({ ink: e.target.value })} />
              </label>
            </div>
          )}
          {epub && (
            <>
              {toggle('保留原书文字颜色', 'publisherColors')}
              <p className="hint">{uiText('彩色标题和重点词会随纸色调整深浅。关闭后统一使用正文字色。')}</p>
            </>
          )}
          <h3>{uiText('背景图片')}</h3>
          <ResourceControl
            kind="image"
            onReady={() => patch({ image: true })}
            onClear={() => patch({ image: false })}
          />
          {image && (
            <>
              {toggle('显示图片', 'image')}
              {p.image && (
                <>
                  <div className="ranges">{range('不透明度', 'opacity', 0, 100)}</div>
                  <div className="choices">
                    {[
                      ['cover', '铺满'],
                      ['contain', '完整显示'],
                      ['repeat', '平铺'],
                    ].map(([key, label]) => (
                      <button
                        key={key}
                        aria-pressed={p.fit === key}
                        className={p.fit === key ? 'chosen' : ''}
                        onClick={() => patch({ fit: key })}
                      >
                        {uiText(label)}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
          {fixed && (
            <>
              {toggle('PDF 反色夜读', 'nightPdf')}
              <p className="hint">{uiText('配色和背景图仅用于页边。反色夜读也会反转图片颜色。')}</p>
            </>
          )}
        </>
      )}
      {tab === '界面' && (
        <>
          {android && toggle('阅读时屏幕常亮', 'keepAwake')}
          {!android && (
            <>
              <h3>{uiText('工具栏位置')}</h3>
              <div className="choices">
                <button
                  aria-pressed={p.toolbar === 'top'}
                  className={p.toolbar === 'top' ? 'chosen' : ''}
                  onClick={() => patch({ toolbar: 'top' })}
                >
                  {uiText('顶部')}
                </button>
                <button
                  aria-pressed={p.toolbar === 'bottom'}
                  className={p.toolbar === 'bottom' ? 'chosen' : ''}
                  onClick={() => patch({ toolbar: 'bottom' })}
                >
                  {uiText('底部')}
                </button>
              </div>
            </>
          )}
          <div className="pref-list">
            {toggle(android ? '工具栏显示进度条' : '显示翻页与进度条', 'showBar')}
            {android ? toggle('全屏时显示页边信息', 'pageStatus') : toggle('显示状态信息', 'showStatus')}
          </div>
          {(android ? p.pageStatus : p.showStatus) && (
            <>
              <div className="status-map">
                {' '}
                <div className="status-paper" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </div>
                {['tl', 'tc', 'tr', 'bl', 'bc', 'br'].map((pos) => (
                  <div key={pos}>
                    {items
                      .filter(([, k]) => p[k] === pos)
                      .map(([s]) => (
                        <span key={s}>{uiText(s)}</span>
                      ))}
                  </div>
                ))}
              </div>
              <div className="pref-list">
                {items.map(([label, prop]) => (
                  <label className="row" key={prop}>
                    {uiText(label)}
                    <select
                      aria-label={uiText(label) + uiText('位置')}
                      className="field"
                      value={p[prop]}
                      onChange={(e) => patch({ [prop]: e.target.value })}
                    >
                      {Object.entries(positions).map(([k, v]) => (
                        <option key={k} value={k}>
                          {uiText(v)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <div className="ranges">{range('状态字号', 'barSize', 10, 19)}</div>
              <p className="hint">
                {android
                  ? uiText('选择位置或隐藏单项。无法读取电量时会隐藏电池图标。')
                  : uiText('状态信息可分别放在页面上、下方的左中右三个位置。不支持电量读取的浏览器会隐藏电池图标。')}
              </p>
            </>
          )}
        </>
      )}
      {tab === '方案' && (
        <>
          <h3>{uiText('保存当前搭配')}</h3>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim()) return
              save([...profiles.filter((a) => a.name !== name.trim()), { name: name.trim(), value: p }])
              rename('')
            }}
          >
            <input
              className="field"
              aria-label={uiText('方案名称')}
              placeholder={uiText('方案名称，如睡前阅读')}
              value={name}
              maxLength={16}
              onChange={(e) => rename(e.target.value)}
            />
            <button className="secondary" disabled={!name.trim()}>
              {profiles.some((a) => a.name === name.trim()) ? uiText('更新') : uiText('保存')}
            </button>
          </form>
          <div className="profile">
            {profiles.map(({ name, value }) => (
              <div key={name}>
                <button onClick={() => change({ ...defaults, ...value })}>
                  <span
                    className="profile-sample"
                    style={{
                      background: readColors(value)[1],
                      color: readColors(value)[2],
                      fontFamily: fontFamily(value),
                    }}
                  >
                    Aa
                  </span>
                  <span>
                    {name}
                    <small>
                      {value.size} px · {uiText(value.font)} · {uiText(readColors(value)[0])}
                    </small>
                  </span>
                </button>
                {removing === name ? (
                  <span className="profile-removal" role="group" aria-label={uiText('删除方案') + ' · ' + name}>
                    <button className="text-btn" onClick={() => confirmRemoval('')}>{uiText('取消')}</button>
                    <button className="text-btn" onClick={() => save(profiles.filter((a) => a.name !== name))}>
                      {uiText('确认删除')}
                    </button>
                  </span>
                ) : (
                  <button title={uiText('删除方案') + ' · ' + name} onClick={() => confirmRemoval(name)}>
                    <X size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <p className="hint">{uiText('点方案名称即可应用。所有方案共用一张背景图。')}</p>
        </>
      )}
      <hr />
      <div className="row reset-reading">
        <button
          className="text-btn"
          disabled={!!previous}
          onClick={() => {
            remember({ prefs: p, own })
            change(defaults)
          }}
        >
          {uiText('恢复默认设置')}
        </button>
        {previous && (
          <button
            className="text-btn"
            onClick={() => {
              change(previous)
              remember(undefined)
            }}
          >
            {uiText('撤销')}
          </button>
        )}
      </div>
    </Drawer>
  )
}
export const syncLabels = {
  online: '已同步',
  off: '未配对',
  offline: '连接中断，将自动重试',
  working: '同步中…',
}
export function Pairing({ close }: Props) {
  const { token, status, lastSync } = useSync()
  const [urls, setUrls] = useState<string[]>([])
  const [origin, setOrigin] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const link = origin + '#pair=' + token
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    fetch('/api/network')
      .then(async (r) => {
        const { urls } = await r.json()
        if (!urls?.length) throw Error()
        setUrls(urls)
        setOrigin(urls.includes(location.origin + '/') ? location.origin + '/' : urls[0])
      })
      .catch(() => setError('未获得局域网地址。请检查电脑是否已联网，并使用启动脚本运行服务。'))
  }, [])
  async function copy() {
    input.current?.select()
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(link)
      else if (!document.execCommand('copy')) throw Error()
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('链接已选中，请手动复制。')
    }
  }
  return (
    <Drawer kind="sync" title={uiText('设备同步')} close={close}>
      <div className="connection-symbol">
        <Cloud size={44} strokeWidth={1.45} />
      </div>
      <p className="detail">
        {uiText('电脑和手机连接同一 Wi-Fi，保持电脑上的阅读服务运行。在另一台设备上扫码或打开配对链接，即可自动同步进度。')}
      </p>
      {error && <p className="error">{uiText(error)}</p>}
      {!token ? (
        <button className="primary full" disabled={!origin} onClick={activateSync}>
          <Link2 />
          {uiText('生成配对链接')}
        </button>
      ) : (
        <>
          <div className="row">
            <b>{uiText(syncLabels[status])}</b>
            {!!lastSync && <small>{new Date(lastSync).toLocaleTimeString(interfaceLocale())}</small>}
            <button className="text-btn" onClick={() => void syncNow()}>
              <RefreshCw size={15} />
              {uiText('立即同步')}
            </button>
          </div>
          {origin && (
            <>
              {urls.length > 1 && (
                <label className="row">
                  {uiText('连接地址')}
                  <select className="field" value={origin} onChange={(e) => setOrigin(e.target.value)}>
                    {urls.map((url) => (
                      <option key={url} value={url}>
                        {new URL(url).host}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="qr">
                <QRCodeSVG value={link} size={202} level="M" marginSize={4} />
              </div>
              <input
                ref={input}
                className="field"
                value={link}
                aria-label={uiText('配对链接')}
                readOnly
                onClick={(e) => e.currentTarget.select()}
              />
              <button className="primary full" onClick={copy}>
                {copied ? <Check /> : <Copy />}
                {copied ? uiText('已复制') : uiText('复制配对链接')}
              </button>
            </>
          )}
        </>
      )}
      <hr />
      <h3>{uiText('同步范围')}</h3>
      <p className="detail">
        {uiText('只同步阅读位置。请在两端导入内容相同的文件，公版书可以直接试读。书签、笔记和 AI 密钥留在本机。')}
      </p>
      <p className="hint">{uiText('配对链接可读写该空间的进度。请仅在可信局域网使用 HTTP，妥善保管链接。')}</p>
      {token && (
        <button className="secondary full" onClick={disconnect}>
          {uiText('断开本机同步')}
        </button>
      )}
    </Drawer>
  )
}

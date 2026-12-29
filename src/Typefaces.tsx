import { uiText } from './i18n'
import { android } from './android'
import { useEffect, useState } from 'react'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import catalog from '../scripts/font-list.json'
import type { Prefs } from './Panels'
import { ResourceControl } from './Resources'
import { useAppearance } from './appearance'
import './typefaces.css'

const device: Record<string, string> = {
  系统: 'system-ui,sans-serif',
  黑体: '"Microsoft YaHei","PingFang SC",sans-serif',
  宋体: '"Songti SC",STSong,SimSun,"Noto Serif CJK SC",serif',
  楷体: '"Kaiti SC",STKaiti,KaiTi,serif',
  等线: 'DengXian,sans-serif',
  仿宋: 'FangSong,STFangsong,serif',
  幼圆: 'YouYuan,sans-serif',
  隶书: 'LiSu,serif',
  微软雅黑: '"Microsoft YaHei",sans-serif',
  苹方: '"PingFang SC",sans-serif',
  华文中宋: 'STZhongsong,serif',
  华文楷体: 'STKaiti,serif',
  华文行楷: 'STXingkai,serif',
  华文新魏: 'STXinwei,serif',
  华文细黑: 'STXihei,sans-serif',
  华文琥珀: 'STHupo,serif',
  华文隶书: 'STLiti,serif',
  华文宋体: 'STSong,serif',
  华文仿宋: 'STFangsong,serif',
  方正舒体: 'FZShuTi,serif',
  方正姚体: 'FZYaoti,serif',
  微软雅黑细体: '"Microsoft YaHei Light",sans-serif',
  Georgia: 'Georgia,serif',
  'Times New Roman': '"Times New Roman",serif',
  Arial: 'Arial,sans-serif',
  'Palatino Linotype': '"Palatino Linotype",serif',
  Baskerville: 'Baskerville,serif',
  Garamond: 'Garamond,serif',
  Cambria: 'Cambria,serif',
  Calibri: 'Calibri,sans-serif',
  Helvetica: 'Helvetica,sans-serif',
  Verdana: 'Verdana,sans-serif',
  Tahoma: 'Tahoma,sans-serif',
  'Segoe UI': '"Segoe UI",sans-serif',
  'Courier New': '"Courier New",monospace',
  等宽: 'Consolas,Menlo,monospace',
}
const built: Record<string, string> = Object.fromEntries(
  catalog.map(({ name, family }) => [name, '"' + family + '"']),
)
const pendingSheets = new Map<string, Promise<void>>()
function ensureReadingFace(font: string) {
  if (!android || !document.documentElement.hasAttribute('data-prepared-books')) return
  const sheet = catalog.find((f) => f.name === font || f.family === font)?.sheet
  if (!sheet) return
  const existing = pendingSheets.get(sheet)
  if (existing) return existing
  const pending = new Promise<void>((resolve) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = '/fonts/' + sheet + '.css'
    link.onload = () => resolve()
    link.onerror = () => {
      pendingSheets.delete(sheet)
      link.remove()
      resolve() // Keep the normal CJK fallback available if a sheet is missing.
    }
    document.head.appendChild(link)
  })
  pendingSheets.set(sheet, pending)
  return pending
}

// Start alongside the chapter read, even if a tap beats the shelf's idle job.
// Otherwise a whole paginated chapter can lay out once in the system fallback
// and again as soon as the bundled face arrives.
export async function prepareReadingFonts(p: Prefs, format: string) {
  if (!android || !document.documentElement.hasAttribute('data-prepared-books')) return
  if (/^(PDF|CBZ|CBR|PPTX?)$/.test(format)) return
  const { font, customFont, size, weight, latin } = p
  if (font !== '思源宋体') return ensureReadingFace(font === '自定' ? customFont : font)
  const faces = [...new Set([weight, 600])].map((n) =>
    document.fonts.load(n + ' ' + size + 'px "Noto Serif SC"', '书'),
  )
  if (latin === 'Source Serif 4') {
    for (const n of new Set([weight, 700]))
      faces.push(document.fonts.load(n + ' ' + size + 'px "Source Serif 4"', 'a'))
  }
  // A damaged optional font should still allow the book to open.
  await Promise.all(faces).catch(() => {})
}

const categories: Record<string, string> = {
  sans: '无衬线',
  serif: '衬线',
  mono: '等宽',
  hand: '书写',
  display: '标题',
}
const localName = (value: string) => JSON.stringify(value.trim())
const sansReading = new Set([
  ...catalog.filter((face) => face.lang === 'zh' && face.category === 'sans').map((face) => face.name),
  ...Object.keys(device).filter((name) => device[name].endsWith(',sans-serif')),
])
// A generic family at the end of an English or device font can capture
// Chinese text before the chosen CJK face, especially in Android WebView.
const namedFaces = (font?: string) => font?.replace(/,(?:sans-serif|serif|monospace)$/, '')
export function fontFamily(p: Prefs, local?: string, latinLocal?: string) {
  const base =
    p.font === '本地' ? local : p.font === '自定' ? localName(p.customFont) : built[p.font] || device[p.font]
  const latin =
    p.latin === '本地'
      ? latinLocal
        ? latinLocal + 'Latin'
        : undefined
      : p.latin === '自定'
        ? localName(p.latinCustom || '')
        : built[p.latin] || device[p.latin]
  const sans = sansReading.has(p.font)
  const common = sans ? '"Noto Sans SC"' : '"Noto Serif SC"'
  const supplement = sans ? '"Latice Han Sans"' : '"Latice Han Serif"'
  const chinese = namedFaces(base)
  return [
    namedFaces(latin),
    chinese,
    p.font === '霞鹜文楷' ? '"Latice Han Kai"' : undefined,
    chinese === common ? undefined : common,
    supplement,
    sans ? '"Latice Han Gothic"' : undefined,
    '"Latice Han Extended"',
    'system-ui',
    'sans-serif',
  ]
    .filter(Boolean)
    .join(',')
}
type Props = { p: Prefs; patch: (values: Partial<Prefs>) => void }
export function Typefaces({ p, patch }: Props) {
  const [expanded, expand] = useState<'zh' | 'en' | null>(null)
  useEffect(() => {
    if (expanded === 'zh') {
      for (const font of catalog) if (font.sheet) void ensureReadingFace(font.name)
    }
  }, [expanded])
  const [term, search] = useState('')
  const [category, filter] = useState('all')
  const cn = useAppearance(p.fontId),
    en = useAppearance(p.latinId)
  const english = expanded === 'en'
  const language = english ? 'en' : 'zh'
  const picked = english ? p.latin || '跟随正文' : p.font
  const current = english ? en : cn
  const subset = catalog.filter((face) => face.lang === language)
  const available = Object.entries(device).filter(([key]) =>
    english ? /^[A-Z]/.test(key) || key === '等宽' : /^[^A-Z]/.test(key) && key !== '等宽',
  )
  const choose = (name: string) => patch(english ? { latin: name } : { font: name })
  const matching = (name: string) => name.toLowerCase().includes(term.trim().toLowerCase())
  const installed = category === 'system'
  const choices = installed
    ? available.map(([name, family]) => ({ name, family }))
    : subset.filter((face) => category === 'all' || category === face.category)
  const label = (lang: 'en' | 'zh') => {
    const name = lang === 'zh' ? p.font : p.latin || '跟随正文'
    const src = lang === 'zh' ? cn : en
    if (name === '本地') return src.fontName?.replace(/\.(otf|ttf|woff2?)$/i, '') || uiText('系统')
    if (name === '自定') return (lang === 'zh' ? p.customFont : p.latinCustom) || uiText(name)
    return uiText(name)
  }
  return (
    <div className="typefaces">
      <div className="face-rows">
        {(['zh', 'en'] as const).map((lang) => (
          <button
            key={lang}
            aria-expanded={expanded === lang}
            onClick={() => {
              filter('all')
              search('')
              expand(expanded === lang ? null : lang)
            }}
          >
            <span>
              {lang === 'zh' ? uiText('中文字体') : uiText('英文与数字')}{' '}
              <small>{catalog.filter((f) => f.lang === lang).length} {uiText('款')}</small>
            </span>
            <b className="cut">{label(lang)}</b>
            <ChevronDown size={16} />
          </button>
        ))}
      </div>
      {expanded ? (
        <div className="face-browser">
          <label className="find">
            <Search />
            <input
              type="search"
              placeholder={english ? uiText('搜索英文字体') : uiText('搜索中文字体')}
              value={term}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className="face-filters" role="group" aria-label={uiText('字体分类')}>
            {[
              ['all', '内置'],
              ...Array.from(new Set(subset.map((f) => f.category)), (key) => [key, categories[key]]),
              ['system', '设备'],
            ].map(([key, text]) => (
              <button key={key} aria-pressed={category === key} onClick={() => filter(key)}>
                {uiText(text)}
              </button>
            ))}
          </div>
          <div className="face-options" data-language={language} key={language + category + term}>
            {!term && category === 'all' && (
              <button
                className="face-tile"
                aria-pressed={picked === (english ? '跟随正文' : '系统')}
                onClick={() => choose(english ? '跟随正文' : '系统')}
              >
                <span>{english ? 'Aa 123' : uiText('默认字样')}</span>
                <small>{english ? uiText('跟随正文') : uiText('系统')}</small>
              </button>
            )}
            {choices
              .filter(({ name, family }) => matching(name + ' ' + uiText(name) + ' ' + family))
              .map(({ name, family }) => (
                <button
                  key={name}
                  className="face-tile"
                  aria-label={uiText(name)}
                  aria-pressed={picked === name}
                  onClick={() => choose(name)}
                >
                  <span style={{ fontFamily: installed ? family : built[name] }}>
                    {english ? (android ? 'Chapter 1' : 'Read 123') : android ? uiText('月上柳梢') : uiText('阅读时光')}
                  </span>
                  <small>{uiText(name)}</small>
                  {picked === name && <Check size={13} />}
                </button>
              ))}
            {!choices.some(({ name, family }) => matching(name + ' ' + uiText(name) + ' ' + family)) && (
              <p className="hint">{uiText('此分类没有匹配的字体。')}</p>
            )}
          </div>
          {installed && <p className="hint">{uiText('设备字体需要本机已安装，缺失时浏览器会替换为可用字体。')}</p>}
          <div className="row">
            <button className="text-btn" onClick={() => choose('自定')}>
              {uiText('输入设备字体名')}
            </button>
            <button className="secondary" onClick={() => expand(null)}>
              {uiText('收起')} <X size={14} />
            </button>
          </div>
        </div>
      ) : (
        <div className="choices quickfaces">
          {['系统', '黑体', '宋体', '楷体', ...(cn.family ? ['本地'] : [])].map((name) => (
            <button
              className={p.font === name ? 'chosen' : ''}
              style={{ fontFamily: device[name] }}
              key={name}
              onClick={() => choose(name)}
            >
              {uiText(name)}
            </button>
          ))}
        </div>
      )}
      {picked === '自定' && (
        <input
          className="field"
          placeholder={uiText('输入设备已安装的字体名称')}
          value={english ? p.latinCustom : p.customFont}
          onChange={(e) => patch(english ? { latinCustom: e.target.value } : { customFont: e.target.value })}
        />
      )}
      <ResourceControl
        kind="font"
        selectedFont={picked === '本地' ? current.fontId : undefined}
        onSelect={(id) => patch(english ? { latin: '本地', latinId: id } : { font: '本地', fontId: id })}
        onReady={() => choose('本地')}
        onClear={() =>
          patch({
            ...(p.font === '本地' ? { font: '系统', fontId: '' } : {}),
            ...(p.latin === '本地' ? { latin: '跟随正文', latinId: '' } : {}),
          })
        }
      />
      {english && <p className="hint">{uiText('当前选择仅应用于英文和数字。选择「跟随正文」可恢复统一字体。')}</p>}
    </div>
  )
}

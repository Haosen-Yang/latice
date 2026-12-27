import { uiText } from '../i18n'
import { useState, useEffect, useRef } from 'react'
import { Download } from 'lucide-react'
import { Drawer } from '../Panels'
import { saveFile, harmony } from '../harmony/platform'
import { errorMessage, type Book, type Content } from '../library'
import { extractDocument, type Format } from './convert'
import './extract.css'

const labels = { txt: 'TXT', md: 'Markdown', epub: 'EPUB' }
type Props = { book: Book; content: Content; chapter: number; back?: () => void; close: () => void }

export function Extract({ book, content, chapter, close, back }: Props) {
  const total = content.pdf?.count ?? content.doc!.chapters.length
  const unit = content.pdf || content.doc?.layout === 'slides' ? '页' : '章'
  const [format, setFormat] = useState<Format>(harmony ? 'md' : content.pdf ? 'txt' : 'epub')
  const [range, setRange] = useState(0)
  const [from, setFrom] = useState(String(chapter + 1))
  const [to, setTo] = useState(String(total))
  const [progress, report] = useState<number>()
  const [status, message] = useState('')
  const task = useRef<AbortController | undefined>(undefined)
  const first = range === 2 ? Number(from) : range === 1 ? 1 : chapter + 1
  const last = range === 2 ? Number(to) : range === 1 ? total : chapter + 1
  const valid =
    Number.isInteger(first) && Number.isInteger(last) && first > 0 && first <= last && last <= total
  const count = last - first + 1
  const busy = progress !== undefined
  useEffect(() => () => task.current?.abort(), [])
  async function run() {
    if (!valid || task.current) return
    message('')
    const controller = new AbortController()
    task.current = controller
    report(0)
    try {
      const result = await extractDocument(
        book,
        content,
        { first: first - 1, last: last - 1, format },
        controller.signal,
        report,
      )
      if (controller.signal.aborted) return
      saveFile(result.name, new Blob([result.bytes], { type: result.mime }))
      const skipped = result.skipped
        ? '，跳过 ' + result.skipped + ' 个没有可提取内容的' + (unit === '页' ? '页面' : '章节')
        : ''
      message('已生成 ' + result.name + skipped)
    } catch (e) {
      if (!controller.signal.aborted) message(errorMessage(e))
    } finally {
      if (task.current === controller) task.current = undefined
      if (!controller.signal.aborted) report(undefined)
    }
  }
  return (
    <Drawer kind="extract" back={back} short title={uiText('导出正文')} close={close}>
      <div className="extract-panel">
        <strong className="cut">{book.title}</strong>
        <p className="hint">
          {uiText('当前第')} {chapter + 1} {unit} {uiText('· 共')} {total} {unit}
        </p>
        <fieldset disabled={busy} onChange={() => message('')}>
          <h3>{uiText('导出范围')}</h3>
          <div className="choices" role="group" aria-label={uiText('导出范围')}>
            {['本' + unit, '全部', '指定范围'].map((label, i) => (
              <button
                disabled={i > 0 && total === 1}
                key={label}
                className={i === range ? 'chosen' : ''}
                aria-pressed={i === range}
                onClick={() => {
                  setRange(i)
                  message('')
                }}
              >
                {uiText(label)}
              </button>
            ))}
          </div>
          {range === 2 && (
            <>
              <div className="extract-range">
                <label>
                  {uiText('从')}
                  <input
                    className="field"
                    type="number"
                    inputMode="numeric"
                    aria-label={uiText('起始') + unit}
                    min="1"
                    max={total}
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                </label>
                <label>
                  {uiText('至')}
                  <input
                    type="number"
                    className="field"
                    inputMode="numeric"
                    aria-label={uiText('结束') + unit}
                    min={first}
                    max={total}
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                  />
                </label>
                <span>{unit}</span>
              </div>
              {!valid && (
                <p className="hint" role="alert">
                  {uiText('请填写 1 至')} {total} {uiText('之间的整数，结束')}{unit}{uiText('不能早于起始')}{unit}。
                </p>
              )}
            </>
          )}
          <h3>{uiText('文件格式')}</h3>
          {harmony ? (
            <p>Markdown</p>
          ) : (
            <div className="choices" role="group" aria-label={uiText('导出格式')}>
              {(['txt', 'md', 'epub'] as const).map((key) => (
                <button
                  className={format === key ? 'chosen' : ''}
                  aria-pressed={format === key}
                  key={key}
                  onClick={() => {
                    setFormat(key)
                    message('')
                  }}
                >
                  {labels[key]}
                </button>
              ))}
            </div>
          )}
        </fieldset>
        <p className="hint">
          {content.pdf
            ? uiText('仅提取 PDF 文字层，不保留原排版或批注。扫描件需先识别文字。')
            : format === 'txt'
              ? uiText('提取纯文字，不包含图片和批注。')
              : format === 'md'
                ? uiText('保留标题与段落。部分软件不支持内嵌图片。')
                : uiText('保留目录、文字和插图，按章节重排。不含批注。')}
        </p>
        {busy ? (
          <button
            className="secondary full"
            onClick={() => {
              task.current?.abort()
              task.current = undefined
              report(undefined)
              message('已停止导出。')
            }}
          >
            {uiText('停止导出 ·')} {progress} / {count}
          </button>
        ) : (
          <button disabled={!valid} className="primary full" onClick={run}>
            <Download size={18} />
            {uiText('导出为')} {labels[format]}
          </button>
        )}
        {status && (
          <p role="status" className="hint">
            {status}
          </p>
        )}
      </div>
    </Drawer>
  )
}

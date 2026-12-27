import { uiText } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Drawer } from '../Drawer'
import type {InkSheet,Stroke} from './ink'
import {sheetAt,sheetCount} from './ink-edit'
import {inkImage} from './ink-recognition'
import {signature,examples,matchExample,learn} from './ink-glyph'
import './scan.css'
import { pageRegions, cropRegion } from '../pdf/scan'
import {adjustScan} from '../pdf/enhance'
import {RotateCw} from 'lucide-react'

type Props = {
  photos?: string[]
  ink?: Stroke[]
  sheets?: InkSheet[]
  pdf?: boolean
  source?: (canvas: HTMLCanvasElement, signal: AbortSignal) => Promise<void>
  correction?: string
  selection?: boolean
  apply: (s: string) => Promise<void> | void
  close: () => void
}
export function ScanText({
  photos = [],
  ink = [],
  sheets,
  pdf,
  source,
  correction,
  selection,
  apply,
  close,
}: Props) {
  const [i, select] = useState(0)
  const [result, edit] = useState('')
  const [message, report] = useState('正在准备离线识别…')
  const [remember,toggle]=useState(false)
  const [working, wait] = useState(true)
  const [saving, lock] = useState(false)
  const [attempt, retry] = useState(0)
  const [columns, arrange] = useState(1)
  const [angle, rotate] = useState(0)
  const [enhance, improve] = useState(false)
  const [backup, keep] = useState('')
  const preview = useRef<HTMLCanvasElement>(null)
  const pages = ink.length ? sheetCount(ink, sheets) : 0
  const count = pdf ? 1 : photos.length + pages
  useEffect(() => {
    let alive = true
    let worker: import('tesseract.js').Worker | undefined
    const canvas = preview.current!
    const controller = new AbortController()
    if (!pdf || !attempt) edit('')
    report('正在准备离线识别…')
    wait(true)
    async function start() {
      if (pdf && source) {
        await source(canvas, controller.signal)
        if (!alive) return
        if (!attempt && correction) {
          edit(correction)
          report('可直接校订已保存的本页文字，或重新识别。')
          return
        }
      } else if (pdf || i < photos.length) {
        let input: HTMLCanvasElement | HTMLImageElement | null
        if (pdf) input = document.querySelector<HTMLCanvasElement>('.reader .moyu-pdf-page canvas')
        else {
          const img = new Image()
          img.src = photos[i]
          await img.decode()
          input = img
        }
        if (!alive) return
        if (!input || !input.width || !input.height) throw Error('请等页面载入后重试')
        const scale = Math.min(1.6, 2100 / Math.max(input.width, input.height))
        canvas.width = Math.round(input.width * scale)
        canvas.height = Math.round(input.height * scale)
        const ctx = canvas.getContext('2d', { alpha: false })!
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(input, 0, 0, canvas.width, canvas.height)
      } else {
        const page = i - photos.length
        const strokes = sheetAt(ink, page)
        inkImage(canvas,strokes)
        if(!attempt&&selection) {
          const match=matchExample(strokes,examples())
          if(match){
            edit(match)
            report('与本机记住的笔迹相似，请核对。')
            return
          }
        }
      }
      const tilt = pdf ? adjustScan(canvas,angle,enhance) : 0
      const regions = pageRegions(canvas, pdf ? columns : 1)
      let current = 0
      const { createWorker, OEM } = await import('tesseract.js')
      if (!alive) return
      const path = location.origin + '/ocr/'
      worker = await createWorker(['chi_sim', 'eng'], OEM.LSTM_ONLY, {
        langPath: path,
        corePath: path + 'tesseract-core-lstm.wasm.js',
        workerPath: path + 'worker.min.js',
        workerBlobURL: false,
        cacheMethod: 'none',
        errorHandler: () => {
          if (alive) report('识别失败，请重试。')
        },
        logger: (e) => {
          if (alive && e.status === 'recognizing text')
            report('正在识别 ' + Math.round(((current + e.progress) * 100) / regions.length) + '%')
        },
      })
      if (!alive) {
        void worker.terminate()
        return
      }
      const pieces: string[] = []
      let uncertain = false
      for (const rectangle of regions) {
        if (!alive) return
        const region = regions.length === 1 ? canvas : cropRegion(canvas, rectangle)
        try {
          const { data } = await worker.recognize(region)
          if (pdf && data.text.trim() && data.confidence<64) uncertain=true
          pieces.push(data.text.trim())
        } finally {
          if (region !== canvas) region.width = region.height = 0
        }
        current++
      }
      if (!alive) return
      const text = pieces
        .filter(Boolean)
        .join('\n\n')
        .replace(/(\p{Script=Han}) +(?=\p{Script=Han})/gu, '$1')
      if (text || !pdf) edit(text)
      report(
        text
          ? (tilt ? '已纠偏 '+Math.abs(tilt)+'°。' : '') + (uncertain?'部分文字把握较低，请对照原图校订。':'请核对识别结果，可直接修改。')
          : pdf && result
            ? '未识别到清晰文字，已保留原内容。'
            : '未识别到清晰文字，可在下方手动输入。',
      )
    }
    start()
      .catch(() => {
        if (alive) report('识别失败，请检查图片或稍后再试。')
      })
      .finally(() => {
        if (alive) {
          wait(false)
          void worker?.terminate()
          worker = undefined
        }
      })
    return () => {
      alive = false
      controller.abort()
      void worker?.terminate()
    }
  }, [i, attempt])
  return createPortal(
    <Drawer
      title={uiText('识别文字')}
      kind="scan"
      close={() => {
        if (!saving) close()
      }}
    >
      <div className="scan-page">
        <p>{uiText('中英文离线识别，图片仅在本机处理。')}{pages > 0 ? uiText('手写和公式可能识别不准。') : ''}</p>
        {count > 1 && (
          <select
            aria-label={uiText('识别来源')}
            disabled={working || saving}
            value={i}
            onChange={(e) => select(+e.target.value)}
          >
            {Array.from({ length: count }, (_, j) => (
              <option key={j} value={j}>
                {j < photos.length ? uiText('图片 ') + (j + 1) : uiText('手写第 ') + (j + 1 - photos.length) + uiText(' 页')}
              </option>
            ))}
          </select>
        )}
        <canvas ref={preview} />
        {pdf && (
          <label className="pdf-scan-mode">
            <span>{uiText('识别顺序')}</span>
            <select
              aria-label={uiText('识别顺序')}
              disabled={working || saving}
              value={columns}
              onChange={(e) => {
                arrange(Number(e.target.value))
                report('轻点「重新识别」按所选顺序读取本页。')
              }}
            >
              <option value={1}>{uiText('整页')}</option>
              <option value={2}>{uiText('双栏 · 从左到右')}</option>
              <option value={3}>{uiText('三栏 · 从左到右')}</option>
            </select>
          </label>
        )}
        {pdf && (
          <section className="pdf-scan-tools">
            <button type="button" disabled={working||saving} aria-label={uiText('顺时针旋转 90 度')} onClick={()=>{
              rotate((angle+90)%360)
              report('轻点「重新识别」应用旋转，不改变原文件。')
            }}>
              <RotateCw size={17}/>{angle?uiText('旋转 ')+angle+'°':uiText('旋转')}
            </button>
            <label>{uiText('淡字增强与纠偏')}
              <input type="checkbox" checked={enhance} disabled={working||saving} onChange={e=>{
                improve(e.target.checked)
                report('轻点「重新识别」应用设置，仅处理本次识别的图像。')
              }}/>
            </label>
          </section>
        )}
        <p role="status">{uiText(message)}</p>
        <textarea
          aria-label={uiText('识别结果')}
          disabled={working || saving}
          value={result}
          onChange={(e) => edit(e.target.value)}
          rows={7}
        />
        {selection&&!!result.trim()&&result.trim().length<=32&&!!signature(ink)&&
          <label className="jn-learn">{uiText('在本机记住这个写法')}
          <input type="checkbox" checked={remember} onChange={e=>toggle(e.target.checked)}/></label>}
        {remember&&selection&&<p>{uiText('仅保存选区轮廓和文字，可在手写检索中清除。')}</p>}
        <div>
          <button
            className="secondary"
            disabled={working || saving}
            onClick={() => {
              if (pdf && result) keep(result)
              retry((n) => n + 1)
            }}
          >
            {uiText('重新识别')}
          </button>
          <button
            className="primary"
            disabled={!result.trim() || working || saving || (selection && result.trim().length > 600)}
            onClick={async () => {
              lock(true)
              try {
                if(selection&&remember&&result.trim().length<=32&&!learn(ink,result.trim())) {
                  report('本机暂存空间不足，可以关闭记忆后继续。')
                  lock(false)
                  return
                }
                await apply(result.trim())
                close()
              } catch {
                report('保存失败，请保留文字并重试。')
                lock(false)
              }
            }}
          >
            {selection
              ? result.trim().length > 600
                ? uiText('请缩短至 600 字')
                : uiText('转为文本框')
              : pdf
                ? correction
                  ? uiText('更新本页文字')
                  : uiText('存到本页笔记')
                : uiText('追加到笔记')}
          </button>
        </div>
        {pdf && backup && backup !== result && !working && (
          <button
            className="pdf-undo-scan"
            disabled={saving}
            onClick={() => {
              edit(backup)
              keep('')
              report('已恢复重新识别前的文字。')
            }}
          >
            {uiText('恢复上次文字')}
          </button>
        )}
      </div>
    </Drawer>,
    document.body,
  )
}

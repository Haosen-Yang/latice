import { uiText } from '../i18n'
import { useEffect, useMemo, useState } from 'react'
import { Drawer } from '../Drawer'
import { originalFile, type Book, type Content, type Position } from '../library'
import { rememberDocument, forgetDocument } from '../reading-cache'
import {
  decodeText,
  textChapters,
  autoText,
  encodings,
  readTextOptions,
  textKey,
  type TextOptions,
} from './text'
import type { ParsedDocument } from './common'
import { plainText } from './text-codec'
import './document-tools.css'

interface Props {
  book: Book
  doc: ParsedDocument
  place: Position
  close: () => void
  apply: (content: Content | File, initial: Position) => void
}
export default function TextTools({ book, doc, place, close, apply }: Props) {
  const [options, set] = useState(() => readTextOptions(book.id))
  const [original, load] = useState<{ file: File; bytes: Uint8Array }>()
  const [message, report] = useState('')
  const [busy, wait] = useState(false)
  const patch = (settings: Partial<TextOptions>) => {
    report('')
    set({ ...options, ...settings })
  }
  const copy = !!book.marks?.length || !!book.trash?.length
  useEffect(() => {
    let active = true
    void originalFile(book)
      .then(async (file) => {
        const bytes = new Uint8Array(await file.slice(0, 65536).arrayBuffer())
        if (active) load({ file, bytes })
      })
      .catch(() => {
        if (active) report('无法读取原文件，请重新导入。')
      })
    return () => {
      active = false
    }
  }, [book.id])
  const detected = useMemo(() => (original ? plainText(original.bytes, true) : undefined), [original])
  const preview = useMemo(() => {
    if (!original || !detected) return
    const text = options.encoding === 'auto' ? detected.text : decodeText(original.bytes, options, true)
    const items = textChapters(text, options)
    return {
      sample: items[0]?.html.slice(0, 480) || '',
      titles: items
        .filter((c) => c.html.startsWith('<h2>'))
        .slice(0, 3)
        .map((c) => c.title),
    }
  }, [original, options, detected])
  const invalid =
    options.headings === 'custom' && (!options.pattern.trim() || options.pattern.split('#').length > 2)
  async function save() {
    if (!original || busy || invalid) return
    wait(true)
    try {
      const { phoneText } = await import('./index')
      const chapters = await phoneText(new Uint8Array(await original.file.arrayBuffer()), options)
      if (!chapters.length) throw Error('没有可读内容，试试另一种编码。')
      if (copy) {
        // Never reinterpret another edition's note or bookmark offsets.
        const file = new File(
          [
            '<!doctype html><meta charset="utf-8">',
            ...chapters.map((c, i) =>
              i && !c.html.startsWith('<h2>') ? '<h2>第 ' + (i + 1) + ' 节</h2>' + c.html : c.html,
            ),
          ],
          book.title + ' · 整理版.html',
          { type: 'text/html' },
        )
        close()
        apply(file, place)
        return
      }
      const updated = { ...doc, chapters }
      const existing = doc.chapters[place.chapter]?.title
      const match = chapters.findIndex((c) => c.title === existing)
      const approx = place.percent * chapters.length
      const chapter = match >= 0 ? match : Math.min(chapters.length - 1, Math.floor(approx))
      const ratio = match >= 0 ? place.ratio : approx - chapter
      localStorage.setItem(textKey(book.id), JSON.stringify(options))
      forgetDocument(book.id)
      rememberDocument(book.id, updated)
      apply({ doc: updated }, { chapter, ratio, percent: (chapter + ratio) / chapters.length })
    } catch (error) {
      report(error instanceof Error ? error.message : '重新排版失败，请换一种设置。')
      wait(false)
    }
  }
  return (
    <Drawer
      title={uiText('文本整理')}
      kind="text-tools"
      close={() => {
        if (!busy) close()
      }}
      action={
        <button className="phone-done" onClick={() => void save()} disabled={!original || busy || invalid}>
          {busy ? uiText('稍候') : copy ? uiText('另存') : uiText('应用')}
        </button>
      }
    >
      <div className="document-tools">
        <label>
          {uiText('文字编码')}
          <select
            aria-label={uiText('文字编码')}
            value={options.encoding}
            onChange={(e) => patch({ encoding: e.target.value as TextOptions['encoding'] })}
          >
            {Object.entries(encodings).map(([v, t]) => (
              <option key={v} value={v}>
                {v === 'auto' && detected ? uiText('自动识别 · ') + detected.label.toUpperCase() : t}
              </option>
            ))}
          </select>
        </label>
        <label>
          {uiText('分章方式')}
          <select
            aria-label={uiText('分章方式')}
            value={options.headings}
            onChange={(e) => patch({ headings: e.target.value as TextOptions['headings'] })}
          >
            <option value="auto">{uiText('自动识别中英文标题')}</option>
            <option value="number">{uiText('数字标题 · 01、')}</option>
            <option value="markdown">{uiText('井号标题 · #')}</option>
            <option value="custom">{uiText('自定义行首')}</option>
            <option value="none">{uiText('仅按长度分段')}</option>
          </select>
        </label>
        {options.headings === 'custom' && (
          <>
            <label>
              {uiText('标题开头')}
              <input
                type="text"
                aria-label={uiText('标题开头')}
                value={options.pattern}
                maxLength={40}
                placeholder={uiText('例如  段落 # ')}
                onChange={(e) => patch({ pattern: e.target.value })}
              />
            </label>
            <small>{uiText('可用一个 # 代表中文或阿拉伯数字。例如「卷#」能匹配「卷三」「卷 12」。')}</small>
          </>
        )}
        <label className="row">
          {uiText('合并段中断行')}
          <input type="checkbox" checked={options.join} onChange={(e) => patch({ join: e.target.checked })} />
        </label>
        <label className="row">
          {uiText('清除隐藏控制符')}
          <input
            type="checkbox"
            checked={options.clean}
            onChange={(e) => patch({ clean: e.target.checked })}
          />
        </label>
        <div className="doc-preview-title">
          <strong>{uiText('开头预览')}</strong>
          <button onClick={() => patch(autoText)}>{uiText('恢复默认')}</button>
        </div>
        {preview?.titles.length ? (
          <small>{preview.titles.join('　·　')}</small>
        ) : options.headings !== 'none' && preview ? (
          <small>{uiText('开头暂未匹配到章节标题')}</small>
        ) : null}
        {preview && <div className="text-sample" dangerouslySetInnerHTML={{ __html: preview.sample }} />}
        <small>
          {copy
            ? uiText('这本书已有笔记或书签。另存为 HTML 整理版，保留原书和标记。')
            : uiText('只在本机调整这本书，不改动原文件。分章会影响其他设备的进度定位。')}
        </small>
        {message && <p role="alert">{uiText(message)}</p>}
      </div>
    </Drawer>
  )
}

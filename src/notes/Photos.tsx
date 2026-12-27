import { uiText } from '../i18n'
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, ImagePlus, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react'
import { localPhoto, photoLimit, preparePhoto } from './photo-data'
import './photos.css'

type Change = (photos: string[], removed?: number) => void

export function PhotoPicker({
  editor,
  value = [],
  change,
  busy,
}: {
  editor: RefObject<HTMLTextAreaElement | null>
  value?: string[]
  change: Change
  busy?: (loading: boolean) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const pending = useRef(false)
  const [loading, setLoading] = useState(false)
  const [warning, warn] = useState('')
  const latest = useRef({ value, change })
  useLayoutEffect(() => {
    latest.current = { value, change }
  })

  async function add(files: File[]) {
    if (pending.current || !files.length || editor.current?.disabled) return
    const slots = photoLimit - latest.current.value.length
    if (files.length > slots) {
      warn('每条笔记最多 6 张图片' + (slots ? '，还可添加 ' + slots + ' 张' : ''))
      return
    }
    pending.current = true
    setLoading(true)
    busy?.(true)
    warn('')
    try {
      const ready: string[] = []
      for (const file of files) {
        ready.push(await preparePhoto(file))
        if (!input.current) return
      }
      if (latest.current.value.length + ready.length <= photoLimit) {
        latest.current.change([...latest.current.value, ...ready])
      } else warn('每条笔记最多 6 张图片')
    } catch (err) {
      warn(err instanceof Error ? err.message : '图片无法读取')
    } finally {
      pending.current = false
      setLoading(false)
      busy?.(false)
    }
  }

  useLayoutEffect(() => {
    if (!warning) return
    const timer = setTimeout(() => warn(''), 4500)
    return () => clearTimeout(timer)
  }, [warning])

  useLayoutEffect(() => {
    const field = editor.current
    if (!field) return
    function leave() {
      field?.classList.remove('photo-drag')
    }
    function over(e: DragEvent) {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      e.stopPropagation()
      field?.classList.add('photo-drag')
    }
    function accept(e: DragEvent | ClipboardEvent) {
      leave()
      const data = 'clipboardData' in e ? e.clipboardData : e.dataTransfer
      if (!data?.files.length) return
      e.preventDefault()
      e.stopPropagation()
      void add(Array.from(data.files))
    }
    const root = field.closest<HTMLElement>('.quick-note') ?? field
    root.addEventListener('dragover', over)
    root.addEventListener('dragleave', leave)
    root.addEventListener('drop', accept)
    root.addEventListener('paste', accept)
    return () => {
      leave()
      root.removeEventListener('dragover', over)
      root.removeEventListener('dragleave', leave)
      root.removeEventListener('drop', accept)
      root.removeEventListener('paste', accept)
    }
  })

  return (
    <span className="photo-picker">
      <button
        type="button"
        aria-label={uiText('添加图片')}
        title={uiText('添加图片，也可粘贴或拖入正文')}
        disabled={loading}
        onClick={() => input.current?.click()}
      >
        <ImagePlus size={20} />
      </button>
      <input
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        ref={input}
        onChange={(e) => {
          void add(Array.from(e.currentTarget.files || []))
          e.currentTarget.value = ''
        }}
      />
      {(loading || warning) && <span role="status">{loading ? uiText('正在处理图片…') : uiText(warning)}</span>}
    </span>
  )
}

export function PhotoStrip({
  photos = [],
  change,
  inline,
  size,
}: {
  photos?: string[]
  change?: Change
  inline?: number
  size?: number
}) {
  const [index, select] = useState<number | null>(null)
  const [zoomed, zoom] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const opened = index !== null && !!photos[index]
  useLayoutEffect(() => {
    const viewer = dialog.current
    if (!viewer) return
    viewer.showModal()
    return () => viewer.close()
  }, [opened])
  useLayoutEffect(() => {
    const box = canvas.current
    if (box && zoomed) {
      box.scrollTop = (box.scrollHeight - box.clientHeight) / 2
      box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2
    }
  }, [zoomed, index])
  if (!photos.length || !photos.every(localPhoto)) return null

  function show(i: number | null) {
    if (i !== null && !photos[i]) return
    zoom(false)
    select(i)
  }
  function move(from: number, to: number) {
    const next = [...photos]
    next.splice(to, 0, ...next.splice(from, 1))
    change?.(next)
    select(to)
  }
  return (
    <span
      style={size ? { width: size + '%' } : undefined}
      className={inline === undefined ? 'photo-strip' : 'wt-image'}
      onClick={(e) => e.stopPropagation()}
    >
      {photos.map(
        (photo, i) =>
          (inline === undefined || i === inline) && (
            <button type="button" key={i} aria-label={uiText('查看图片 ') + (i + 1)} onClick={() => show(i)}>
              <img alt="" src={photo} loading="lazy" draggable={false} />
            </button>
          ),
      )}
      {opened &&
        index !== null &&
        createPortal(
          <dialog
            className="photo-viewer"
            ref={dialog}
            aria-label={uiText('图片预览')}
            onCancel={(e) => {
              e.stopPropagation()
              show(null)
            }}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'ArrowLeft') show(index - 1)
              if (e.key === 'ArrowRight') show(index + 1)
            }}
          >
            <div className="photo-navigation">
              <button type="button" aria-label={uiText('关闭图片')} onClick={() => show(null)}>
                <X />
              </button>
              <span aria-live="polite">
                {index + 1} / {photos.length}
              </span>
              <button
                type="button"
                aria-label={zoomed ? uiText('缩小图片') : uiText('放大图片')}
                onClick={() => zoom(!zoomed)}
              >
                {zoomed ? <ZoomOut /> : <ZoomIn />}
              </button>
            </div>
            <div key={index} ref={canvas} className="photo-canvas" data-zoom={zoomed}>
              <img
                src={photos[index]}
                alt={uiText('图片 ') + (index + 1)}
                onClick={() => zoom(!zoomed)}
                draggable={false}
              />
            </div>
            {(change || photos.length > 1) && (
              <div className="photo-actions">
                <button type="button" aria-label={uiText('上一张')} disabled={!index} onClick={() => show(index - 1)}>
                  <ChevronLeft />
                </button>
                {change && (
                  <>
                    <button
                      type="button"
                      title={uiText('前移图片')}
                      aria-label={uiText('前移图片')}
                      disabled={!index}
                      onClick={() => move(index, index - 1)}
                    >
                      {uiText('前移')}
                    </button>
                    <button
                      type="button"
                      data-ui-title="移除图片" title={uiText('移除图片')}
                      onClick={() => {
                        change(
                          photos.filter((_, i) => i !== index),
                          index,
                        )
                        show(null)
                      }}
                    >
                      <Trash2 />
                    </button>
                    <button
                      type="button"
                      title={uiText('后移图片')}
                      aria-label={uiText('后移图片')}
                      disabled={index === photos.length - 1}
                      onClick={() => move(index, index + 1)}
                    >
                      {uiText('后移')}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  aria-label={uiText('下一张')}
                  disabled={index === photos.length - 1}
                  onClick={() => show(index + 1)}
                >
                  <ChevronRight />
                </button>
              </div>
            )}
          </dialog>,
          document.body,
        )}
    </span>
  )
}

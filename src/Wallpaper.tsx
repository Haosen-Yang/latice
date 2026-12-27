import { uiText } from './i18n'
import { openDB } from 'idb'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ChevronRight, ImagePlus, Trash2, RotateCcw } from 'lucide-react'
import { Cover } from './BookCover'
import type { Design } from './Design'
import type { Book } from './library'
import { preparePhoto } from './notes/photo-data'
import './wallpaper.css'

// The shelf image has its own store. Reading paper, imported books and backups
// never reference it. Reuse the decoded source when returning from a book.
function library() {
  return openDB('latice-appearance', 1, {
    upgrade(db) {
      db.createObjectStore('images')
    },
  })
}
let current: { id: number; source: string } | undefined
async function readSource(id: number) {
  if (current?.id === id) return current
  const db = await library()
  try {
    const photo = await db.get('images', 'shelf')
    if (photo?.id === id) {
      current = photo
      return photo
    }
  } finally {
    db.close()
  }
}
export async function clearWallpaper() {
  const db = await library()
  try {
    await db.delete('images', 'shelf')
    current = undefined
  } finally {
    db.close()
  }
}
function useImage(id: number) {
  const [image, setImage] = useState(current)
  useEffect(() => {
    let active = true
    if (!id) setImage(undefined)
    else
      readSource(id).then(
        (photo) => {
          if (active) setImage(photo)
        },
        () => {
          if (active) setImage(undefined)
        },
      )
    return () => {
      active = false
    }
  }, [id])
  return id && image?.id === id ? image.source : ''
}
function settings(design: Design): CSSProperties {
  return {
    '--wallpaper-alpha': design.wallpaperOpacity / 100,
    '--wallpaper-position': design.wallpaperFocus + '%',
    '--wallpaper-blur': design.wallpaperBlur + 'px',
  } as CSSProperties
}
export function Wallpaper({ design }: { design: Design }) {
  const source = useImage(design.wallpaper)
  return source ? (
    <div aria-hidden="true" style={settings(design)} className="shelf-wallpaper">
      <img src={source} alt="" decoding="async" />
    </div>
  ) : null
}

export function WallpaperPicker({
  design,
  patch,
  books,
}: {
  design: Design
  patch: (value: Partial<Design>) => void
  books: Book[]
}) {
  const input = useRef<HTMLInputElement>(null)
  const [pending, busy] = useState(false)
  const [error, report] = useState('')
  const source = useImage(design.wallpaper)
  const variant = design.covers === 'auto' ? (design.style === 'ink' ? 'classic' : 'edition') : design.covers
  async function choose(file?: File) {
    busy(true)
    report('')
    try {
      if (!file) {
        await clearWallpaper()
        patch({ wallpaper: 0 })
      } else {
        const photo = { id: Date.now(), source: await preparePhoto(file) }
        const db = await library()
        try {
          await db.put('images', photo, 'shelf')
        } finally {
          db.close()
        }
        current = photo
        patch({ wallpaper: photo.id })
      }
    } catch (e) {
      report(e instanceof Error ? e.message : '图片未能保存，请重新选择。')
    } finally {
      busy(false)
    }
  }
  return (
    <section className="wallpaper-settings" aria-label={uiText('书架与笔记背景')} aria-busy={pending}>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        aria-label={uiText('选择界面背景图片')}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void choose(file)
        }}
      />
      <button className="wallpaper-row" disabled={pending} onClick={() => input.current?.click()}>
        <ImagePlus />
        {uiText('界面背景')}<span>{pending ? uiText('处理中…') : design.wallpaper ? uiText('更换图片') : uiText('从相册选择')}</span>
        <ChevronRight />
      </button>
      {error && <p role="alert">{uiText(error)}</p>}
      {!!design.wallpaper && (
        <>
          {source && (
            <>
              <div
                className="wallpaper-preview"
                style={settings(design)}
                aria-label={uiText('书架背景预览')}
                onPointerDown={(e) => {
                  if (e.isPrimary && e.button === 0) {
                    e.currentTarget.setPointerCapture(e.pointerId)
                    e.currentTarget.dataset.origin = String(
                      e.clientX + (design.wallpaperFocus * e.currentTarget.clientWidth) / 100,
                    )
                  }
                }}
                onPointerMove={(e) => {
                  const panel = e.currentTarget
                  if (!panel.hasPointerCapture(e.pointerId)) return
                  const delta = Number(panel.dataset.origin) - e.clientX
                  const focus = Math.max(0, Math.min(100, Math.round((delta * 100) / panel.clientWidth)))
                  if (focus !== design.wallpaperFocus) patch({ wallpaperFocus: focus })
                }}
              >
                <img src={source} alt="" />
                <div>
                  <strong>{uiText('书库')}</strong>
                  <span>{books.length} {uiText('本书')}</span>
                </div>
                {books.slice(0, 2).map((b) => (
                  <Cover key={b.id} book={b} variant={variant} />
                ))}
              </div>
              {(
                [
                  ['wallpaperOpacity', '不透明度', 4, 38, '%'],
                  ['wallpaperBlur', '模糊', 0, 12, ''],
                  ['wallpaperFocus', '取景位置', 0, 100, '%'],
                ] as const
              ).map(([key, label, min, max, unit]) => (
                <label className="wallpaper-range" key={key}>
                  {uiText(label)}
                  <input
                    aria-label={uiText('背景') + uiText(label)}
                    type="range"
                    min={min}
                    style={
                      {
                        '--wallpaper-progress': ((design[key] - min) * 100) / (max - min) + '%',
                      } as CSSProperties
                    }
                    max={max}
                    step={1}
                    value={design[key]}
                    onChange={(e) => patch({ [key]: e.target.valueAsNumber })}
                  />
                  <output>
                    {design[key]}
                    {unit}
                  </output>
                </label>
              ))}
            </>
          )}
          <div className="wallpaper-actions">
            <button
              className="wallpaper-reset"
              disabled={
                pending ||
                (design.wallpaperFocus === 50 && design.wallpaperBlur === 0 && design.wallpaperOpacity === 22)
              }
              onClick={() => patch({ wallpaperFocus: 50, wallpaperBlur: 0, wallpaperOpacity: 22 })}
            >
              <RotateCcw />
              {uiText('还原调整')}
            </button>
            <button className="wallpaper-remove" disabled={pending} onClick={() => choose()}>
              <Trash2 />
              {uiText('移除背景图片')}
            </button>
          </div>
        </>
      )}
      <p className="hint">{design.wallpaper ? uiText('左右拖动预览图调整取景。') : uiText('用于首页、书库和笔记。')}</p>
    </section>
  )
}

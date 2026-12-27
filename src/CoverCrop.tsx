import { uiText } from './i18n'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Check, RotateCw, ZoomIn } from 'lucide-react'
import { Drawer } from './Drawer'

const width = 480,
  height = 720
type Point = { x: number; y: number }
type Pose = Point & { zoom: number; turn: number }
const home: Pose = { x: 0, y: 0, zoom: 1, turn: 0 }
const clamp = (v: number, range: number) => Math.max(-range, Math.min(v, range))
function fit(image: HTMLImageElement, pose: Pose) {
  const rotated = pose.turn % 2
  const w = rotated ? image.naturalHeight : image.naturalWidth
  const h = rotated ? image.naturalWidth : image.naturalHeight
  const scale = Math.max(width / w, height / h) * pose.zoom
  const x = clamp(pose.x, Math.max(0, (w * scale - width) / 2))
  const y = clamp(pose.y, Math.max(0, (h * scale - height) / 2))
  return { ...pose, x, y, scale }
}
function fingers(points: Map<number, Point>) {
  const [a, b] = points.values()
  if (!b) return { ...a, d: 0 }
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }
}
export default function CoverCrop({
  file,
  cancel,
  save,
}: {
  file: File
  cancel: () => void
  save: (url: string) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [image, setImage] = useState<HTMLImageElement>()
  const [failed, fail] = useState(false)
  const [pose, move] = useState(home)
  const points = useRef(new Map<number, Point>())
  useEffect(() => {
    let active = true
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.src = url
    img.decode().then(
      () => {
        if (active) setImage(img)
      },
      () => {
        if (active) fail(true)
      },
    )
    return () => {
      active = false
      URL.revokeObjectURL(url)
    }
  }, [file])
  useLayoutEffect(() => {
    if (!image) return
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) {
      fail(true)
      return
    }
    const { x, y, scale } = fit(image, pose)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, width, height)
    ctx.translate(width / 2 + x, height / 2 + y)
    ctx.rotate((Math.PI * pose.turn) / 2)
    const w = image.naturalWidth * scale,
      h = image.naturalHeight * scale
    ctx.drawImage(image, -w / 2, -h / 2, w, h)
  }, [image, pose])
  function finger(e: PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    return {
      x: ((e.clientX - r.left) * width) / r.width - width / 2,
      y: ((e.clientY - r.top) * height) / r.height - height / 2,
    }
  }
  function drag(e: PointerEvent<HTMLCanvasElement>) {
    if (!image || !points.current.has(e.pointerId)) return
    const before = fingers(points.current)
    points.current.set(e.pointerId, finger(e))
    const after = fingers(points.current)
    move((p) => {
      const zoom = before.d > 0 ? Math.max(1, Math.min(4, (p.zoom * after.d) / before.d)) : p.zoom
      const x = after.x + ((p.x - before.x) * zoom) / p.zoom,
        y = after.y + ((p.y - before.y) * zoom) / p.zoom
      return fit(image, { ...p, x, y, zoom })
    })
  }
  function finish() {
    try {
      const url = canvas.current!.toDataURL('image/jpeg', 0.9)
      if (!url.startsWith('data:image/jpeg')) throw Error()
      save(url)
    } catch {
      fail(true)
    }
  }
  return (
    <Drawer
      kind="bookCrop"
      close={cancel}
      back={cancel}
      title={uiText('调整封面')}
      action={
        <button
          aria-label={uiText('使用封面')}
          type="button"
          className="phone-done"
          disabled={!image || failed}
          onClick={finish}
        >
          <Check size={20} />
        </button>
      }
    >
      <div className="jacket-crop">
        {failed ? (
          <p role="alert">{uiText('图片读取失败，请返回重选一张尺寸较小的图片。')}</p>
        ) : (
          <>
            <canvas
              width={width}
              height={height}
              ref={canvas}
              aria-label={uiText('拖动或双指缩放图片')}
              onPointerDown={(e) => {
                if (!image || points.current.size >= 2) return
                e.currentTarget.setPointerCapture(e.pointerId)
                points.current.set(e.pointerId, finger(e))
              }}
              onLostPointerCapture={(e) => {
                points.current.delete(e.pointerId)
              }}
              onPointerMove={drag}
            />
            <p className="hint">{image ? uiText('拖动调整位置，双指缩放。') : uiText('正在读取图片…')}</p>
            <label>
              <ZoomIn size={19} />
              <input
                aria-label={uiText('封面缩放')}
                type="range"
                min={1}
                max={4}
                step={0.01}
                value={pose.zoom}
                disabled={!image}
                onChange={(e) => {
                  const zoom = Number(e.target.value)
                  if (image)
                    move((p) =>
                      fit(image, { ...p, zoom, x: (p.x * zoom) / p.zoom, y: (p.y * zoom) / p.zoom }),
                    )
                }}
              />
              {Math.round(pose.zoom * 100)}%
            </label>
            <div>
              <button onClick={() => move({ ...home, turn: (pose.turn + 1) % 4 })}>
                <RotateCw size={17} />
                {uiText('旋转')}
              </button>
              <button onClick={() => move(home)}>{uiText('还原')}</button>
            </div>
          </>
        )}
      </div>
    </Drawer>
  )
}

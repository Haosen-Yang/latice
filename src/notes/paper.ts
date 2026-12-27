// Paper and ink share logical coordinates so previews and exports match the pad.
export const templates = [
  '空白',
  '横线',
  '方格',
  '点阵',
  '宽行',
  '小方格',
  '康奈尔',
  '待办',
  '英语格',
  '田字格',
  '周计划',
  '双栏',
]
export const tints = [
  ['纯白', '#ffffff'],
  ['暖米', '#fff7e4'],
  ['雾蓝', '#edf5fe'],
  ['浅绿', '#edf7f0'],
  ['淡粉', '#fff0f1'],
]
export const portraitHeight = 1400
export type PaperGuide = { fill: string; rule: string; spacing: number; strength: number }
export function validGuide(guide: PaperGuide) {
  const color = (s: string) => typeof s === 'string' && /^#[a-f\d]{6}$/i.test(s)
  return (
    !!guide &&
    color(guide.fill) &&
    color(guide.rule) &&
    Number.isInteger(guide.spacing) &&
    guide.spacing >= 24 &&
    guide.spacing <= 120 &&
    Number.isInteger(guide.strength) &&
    guide.strength >= 5 &&
    guide.strength <= 80
  )
}

export function drawPaper(
  ctx: CanvasRenderingContext2D,
  style: number,
  tint: number,
  height: number,
  custom?: PaperGuide,
) {
  const guide = custom && validGuide(custom) ? custom : undefined
  const ruleColor =
    guide &&
    guide.rule +
      Math.round(guide.strength * 2.55)
        .toString(16)
        .padStart(2, '0')
  ctx.save()
  ctx.fillStyle = guide?.fill ?? tints[tint]?.[1] ?? '#fff'
  ctx.fillRect(0, 0, 1000, height)
  ctx.lineCap = 'butt'
  ctx.strokeStyle = ruleColor ?? '#55708f4d'
  ctx.lineWidth = 1.8
  const line = (x: number, y: number, r: number, b: number) => {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(r, b)
    ctx.stroke()
  }
  const rows = (dy: number, left = 0, right = 1000, top = dy, bottom = height) => {
    for (let y = top; y < bottom; y += dy) line(left, y, right, y)
  }
  if (style === 1 || style === 4) rows(guide?.spacing ?? (style === 1 ? 60 : 90))
  if (style === 2 || style === 5) {
    const step = guide?.spacing ?? (style === 2 ? 50 : 32)
    rows(step)
    for (let x = step; x < 1000; x += step) line(x, 0, x, height)
  }
  if (style === 3) {
    const step = guide?.spacing ?? 50
    ctx.fillStyle = ruleColor ?? '#58769466'
    ctx.beginPath()
    for (let y = step / 2; y < height; y += step)
      for (let x = step / 2; x < 1000; x += step) {
        ctx.moveTo(x + 2.3, y)
        ctx.arc(x, y, 2.3, 0, Math.PI * 2)
      }
    ctx.fill()
  }
  if (style === 6) {
    const bottom = height - (height > 800 ? 230 : 135)
    rows(60, 270, 948, 160, bottom - 15)
    ctx.strokeStyle = '#45678f88'
    ctx.lineWidth = 2.5
    line(52, 100, 948, 100)
    line(260, 100, 260, bottom)
    line(52, bottom, 948, bottom)
  }
  if (style === 7) {
    for (let y = 115; y < height - 22; y += 92) {
      ctx.strokeRect(59, y - 38, 34, 34)
      line(126, y, 935, y)
    }
  }
  if (style === 8) {
    for (let y = 55; y < height - 88; y += 140) {
      for (let i = 0; i < 4; i++) {
        ctx.strokeStyle = i === 2 ? '#cf666e88' : '#6384aa77'
        line(38, y + i * 26, 962, y + i * 26)
      }
    }
  }
  if (style === 9) {
    const bottom = Math.floor((height - 80) / 112) * 112 + 40
    ctx.strokeStyle = '#d2606077'
    for (let x = 52; x <= 948; x += 112) line(x, 40, x, bottom)
    rows(112, 52, 948, 40, bottom + 1)
    ctx.setLineDash([6, 7])
    ctx.strokeStyle = '#d2606040'
    for (let x = 108; x < 948; x += 112) line(x, 40, x, bottom)
    rows(112, 52, 948, 96, bottom)
  }
  if (style === 10) {
    const block = (height - 80) / 4
    ctx.strokeRect(40, 40, 920, height - 80)
    line(500, 40, 500, height - 40)
    rows(block, 40, 960, 40 + block, height - 40)
    ctx.fillStyle = '#425a71'
    ctx.font = '500 35px "Noto Sans SC",system-ui,sans-serif'
    ;['周一', '周二', '周三', '周四', '周五', '周六', '周日', '备忘'].forEach((day, i) =>
      ctx.fillText(day, 65 + (i % 2) * 460, 93 + Math.floor(i / 2) * block),
    )
  }
  if (style === 11) {
    rows(60, 42, 476, 105)
    rows(60, 524, 958, 105)
    line(500, 45, 500, height - 45)
  }
  ctx.restore()
}

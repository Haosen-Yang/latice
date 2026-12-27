// Canvas coordinates are shared with the reader's editable, cross-device note format.
export class InkStroke {
  color: string = '#252831'
  width: number = 4
  marker: boolean = false
  points: number[][] = []
}
export class InkPatch {
  session: string
  index: number
  remove: number
  add: InkStroke[]
  constructor(session: string, index: number, remove: number, add: InkStroke[]) {
    this.session = session
    this.index = index
    this.remove = remove
    this.add = add
  }
}

export function hits(line: InkStroke, x: number, y: number): boolean {
  const distance = 12 + line.width * (line.marker ? 2 : 0.8)
  for (let i = 0; i < line.points.length; i++) {
    const a = line.points[i]
    const b = i === 0 ? a : line.points[i - 1]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)))
    if ((a[0] + dx * t - x) ** 2 + (a[1] + dy * t - y) ** 2 <= distance * distance) return true
  }
  return false
}

export class InkModel {
  session: string
  reference: string
  lines: InkStroke[]
  live: InkStroke | null = null
  undoSteps: InkStroke[][] = []
  redoSteps: InkStroke[][] = []
  private original: InkStroke[] = []
  activeId: number = -1
  erasing: boolean = false

  constructor(session: string, initial: InkStroke[], reference: string = '') {
    this.reference = reference
    this.session = session
    this.lines = initial
  }

  down(id: number, color: string, width: number, marker: boolean, erasing: boolean): void {
    this.activeId = id
    this.original = this.lines
    this.erasing = erasing
    this.live = new InkStroke()
    this.live.color = color
    this.live.width = width
    this.live.marker = marker
  }

  sample(id: number, x: number, y: number, force: number): boolean {
    if (this.activeId !== id || !this.live || !Number.isFinite(x) || !Number.isFinite(y)) return false
    const px = Math.round(Math.min(1000, Math.max(0, x)) * 10) / 10
    const py = Math.round(Math.min(600, Math.max(0, y)) * 10) / 10
    if (this.erasing) {
      const kept = this.lines.filter((line) => !hits(line, px, py))
      if (kept.length === this.lines.length) return false
      this.lines = kept
      return true
    }
    const points = this.live.points
    const last = points[points.length - 1]
    if (last && Math.abs(last[0] - px) + Math.abs(last[1] - py) < 0.4) return false
    const pressure = force > 0 ? Math.round((0.4 + Math.min(force, 1) * 1.2) * 100) / 100 : 1
    points.push([px, py, pressure])
    return true
  }

  finish(id: number): InkPatch | null {
    if (this.activeId !== id || !this.live) return null
    if (!this.erasing && this.live.points.length > 0) this.lines = this.lines.concat([this.live])
    this.activeId = -1
    this.live = null
    if (this.lines === this.original) return null
    this.undoSteps.push(this.original)
    if (this.undoSteps.length > 40) this.undoSteps.shift()
    this.redoSteps = []
    return this.diff(this.original)
  }

  history(undo: boolean): InkPatch | null {
    if (this.live) return null
    const stack = undo ? this.undoSteps : this.redoSteps
    const next = stack.pop()
    if (!next) return null
    const before = this.lines
    if (undo) this.redoSteps.push(before)
    else this.undoSteps.push(before)
    this.lines = next
    return this.diff(before)
  }

  // Only transfer changed strokes across ArkWeb after a completed gesture.
  private diff(before: InkStroke[]): InkPatch {
    let start = 0
    while (start < before.length && start < this.lines.length && before[start] === this.lines[start]) start++
    let prev = before.length
    let current = this.lines.length
    while (prev > start && current > start && before[prev - 1] === this.lines[current - 1]) {
      prev--
      current--
    }
    return new InkPatch(this.session, start, prev - start, this.lines.slice(start, current))
  }
}

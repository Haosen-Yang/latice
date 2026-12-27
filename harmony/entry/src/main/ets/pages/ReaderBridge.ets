import { InkStroke, InkModel } from '../pen/InkModel'

interface InkInput {
  lines: InkStroke[]
  reference: string
}

// No path, request URL, script, secret or file handle can be supplied by the document.
export class ReaderBridge {
  private kind: string = ''
  private name: string = ''
  private chunks: string[] = []
  private size: number = 0
  private layer: (name:string)=>void
  private edit: (model:InkModel)=>void
  private save: (name:string, body:string[])=>void
  private explain: ()=>void

  constructor(layer:(name:string)=>void, edit:(model:InkModel)=>void,
    save:(name:string, body:string[])=>void, explain:()=>void) {
    this.layer = layer
    this.edit = edit
    this.save = save
    this.explain = explain
  }

  setLayer(value: string): void {
    if (['shelf','dialog','search','reading'].includes(value)) this.layer(value)
  }

  help(): void {
    this.explain()
  }

  begin(kind: string, name: string): boolean {
    this.chunks = []
    this.size = 0
    this.kind = ''
    if (kind === 'file') {
      if (!/^[^\\/:*?"<>|\x00-\x1f]{1,145}\.(json|md|png)$/.test(name)) return false
    } else if (kind !== 'ink' || !/^\d{1,12}$/.test(name)) return false
    this.kind = kind
    this.name = name
    return true
  }

  append(chunk: string): boolean {
    if (!this.kind || typeof chunk !== 'string' || chunk.length>48000) return false
    this.size+=chunk.length
    if (this.size > 128*1024*1024) {
      this.chunks = []
      this.kind = ''
      return false
    }
    this.chunks.push(chunk)
    return true
  }

  finish(): boolean {
    const kind = this.kind
    const payload = this.chunks
    this.kind = ''
    this.chunks = []
    if (!payload.length) return false
    if (kind === 'file') {
      this.save(this.name,payload)
      return true
    }
    if (kind === 'ink') {
      try {
        const data = JSON.parse(payload.join('')) as InkInput
        if (!Array.isArray(data.lines) || typeof data.reference !== 'string') return false
        this.edit(new InkModel(this.name, data.lines, data.reference.slice(0,2500)))
        return true
      } catch (_) {
        return false
      }
    }
    return false
  }
}

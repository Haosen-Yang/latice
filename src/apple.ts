import type { Stroke } from './notes/ink'

export const nativeApple = import.meta.env.MODE === 'apple'

type Action =
  | { kind: 'open'; id: string }
  | { kind: 'recover'; lines: Stroke[]; reference: string }
  | { kind: 'library' | 'notes' | 'note' | 'ink' | 'devices' | 'ai' | 'settings' }
  | { kind: 'import'; file: File }
type Incoming =
  | Exclude<Action, { kind: 'import' }>
  | { kind: 'start'; name: string }
  | { kind: 'chunk'; data: string }
  | { kind: 'done' | 'abort' }
  | { kind: 'strokes'; id: string; lines: Stroke[] }
  | { kind: 'finish'; save: boolean }
type Sender = { postMessage: (value: object) => Promise<unknown> }
declare global {
  interface Window {
    laticeApple?: { receive: (message: Incoming) => Promise<void> }
  }
}

function bridge() {
  return (window as Window & { webkit?: { messageHandlers?: { latice?: Sender } } }).webkit?.messageHandlers
    ?.latice
}

function failure() {
  window.dispatchEvent(new CustomEvent('moyu-alert', { detail: '无法与本机应用通信，请重新打开 latice。' }))
}

export function applePost(value: object) {
  const host = bridge()
  if (!host) return false
  void host.postMessage(value).catch(failure)
  return true
}

let upload: { name: string; parts: ArrayBuffer[] } | undefined
export function connectApple(action: (input: Action) => Promise<void>) {
  window.laticeApple = {
    async receive(message) {
      switch (message.kind) {
        case 'start':
          upload = { name: message.name, parts: [] }
          return
        case 'abort':
          upload = undefined
          return
        case 'chunk': {
          if (!upload) throw Error('尚未开始导入')
          const raw = atob(message.data)
          const bytes = new Uint8Array(raw.length)
          for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
          upload.parts.push(bytes.buffer)
          return
        }
        case 'done': {
          if (!upload) throw Error('文件未就绪')
          const file = new File(upload.parts, upload.name)
          upload = undefined
          return action({ kind: 'import', file })
        }
        case 'strokes':
          window.moyuReceive?.(
            'ink',
            JSON.stringify({
              session: message.id,
              index: 0,
              remove: Number.MAX_SAFE_INTEGER,
              add: message.lines,
            }),
          )
          return
        case 'finish':
          window.moyuReceive?.('finish', message.save ? 'save' : 'back')
          return
        default:
          return action(message)
      }
    },
  }
  return () => {
    delete window.laticeApple
  }
}

// Wait for each file write before passing more bytes through WebKit.
export async function saveAppleFile(name: string, file: Blob) {
  const host = bridge()
  if (!host) return failure()
  let started = false
  try {
    await host.postMessage({ kind: 'export', name, size: file.size })
    started = true
    const step = 256 * 1024
    for (let offset = 0; offset < file.size; offset += step) {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(',')[1])
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file.slice(offset, offset + step))
      })
      await host.postMessage({ kind: 'write', data })
    }
    await host.postMessage({ kind: 'share' })
  } catch {
    if (started) await host.postMessage({ kind: 'cancel' }).catch(() => {})
    window.dispatchEvent(
      new CustomEvent('moyu-alert', { detail: '文件未导出，请检查可用空间，或等待上次导出完成。' }),
    )
  }
}

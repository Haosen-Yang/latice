export const android = import.meta.env.MODE === 'android'

declare global {
  interface Window {
    LaticeFiles?: {
      begin(name: string, size: number): boolean
      append(base64: string): boolean
      finish(): boolean
      cancel(): void
    }
    laticeSystemBack?: () => boolean
    laticeCutout?: (top: number, right: number, bottom: number, left: number) => void
  }
}

if (android) {
  window.laticeSystemBack = () => {
    const intro = document.querySelector('.launch')
    if (intro) {
      intro.dispatchEvent(new Event('cancel'))
      return true
    }
    if (!document.dispatchEvent(new Event('latice-cancel-open', { cancelable: true }))) return true
    const active = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).at(-1)
    if (active) {
      const back = active.querySelector<HTMLButtonElement>('.back-level')
      if (back) back.click()
      else active.dispatchEvent(new Event('cancel', { cancelable: true }))
      return true
    }
    if (!document.querySelector('.reader, .shelf-search, .app:not([data-library-view="0"])')) return false
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    return true
  }
}

// Pass small blocks only, so backing up a whole library does not need one oversized JS string.
export async function saveAndroidFile(name: string, blob: Blob) {
  const host = window.LaticeFiles
  let started = false
  try {
    if (!host || !host.begin(name, blob.size)) throw Error()
    started = true
    const step = 192 * 1024
    for (let i = 0; i < blob.size; i += step) {
      const part = await new Promise<string>((resolve, reject) => {
        const file = new FileReader()
        file.onload = () => resolve(String(file.result).split(',')[1])
        file.onerror = () => reject(file.error)
        file.readAsDataURL(blob.slice(i, i + step))
      })
      if (!host.append(part)) throw Error()
    }
    if (!host.finish()) throw Error()
  } catch {
    if (started) host?.cancel()
    window.dispatchEvent(
      new CustomEvent('moyu-alert', { detail: '文件导出失败，请检查可用空间或稍后再试。' }),
    )
  }
}

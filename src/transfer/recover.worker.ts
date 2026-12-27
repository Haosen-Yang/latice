import { capture, type Capture } from './recovery'

self.onmessage = async ({ data }: { data: Capture }) => {
  try {
    self.postMessage({ result: await capture(data) })
  } catch (e) {
    const message =
      e instanceof DOMException && e.name === 'QuotaExceededError'
        ? '本机空间不足，已有快照未改动。请清理空间后重试。'
        : e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
          ? e.message
          : '未能生成快照，已有内容未改动。请检查本机存储。'
    self.postMessage({ error: message })
  }
}

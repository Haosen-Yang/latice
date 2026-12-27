import { common } from '@kit.AbilityKit'
import { fileIo, picker } from '@kit.CoreFileKit'
import { util } from '@kit.ArkTS'

// This origin is resolved entirely by ArkWeb's local request interceptor.
export const LOCAL = 'https://moyu.invalid/'
const MIMES: Record<string,string> = {
  'html':'text/html','js':'application/javascript','mjs':'application/javascript','css':'text/css',
  'woff2':'font/woff2','woff':'font/woff','ttf':'font/ttf','otf':'font/otf',
  'json':'application/json','webmanifest':'application/manifest+json',
  'png':'image/png','svg':'image/svg+xml','jpg':'image/jpeg','jpeg':'image/jpeg','webp':'image/webp',
  'wasm':'application/wasm','epub':'application/epub+zip'
}

export function resource(context: common.UIAbilityContext, url: string): WebResourceResponse {
  const response = new WebResourceResponse()
  try {
    const path = decodeURIComponent(url.slice(LOCAL.length).split('?')[0].split('#')[0]) || 'index.html'
    if (path.includes('..') || path.includes('\\') || path.includes(':') ||
      path.startsWith('/') || path.includes('\x00')) throw new Error('bad path')
    const data = context.resourceManager.getRawFileContentSync('www/' + path)
    const mime = MIMES[path.slice(path.lastIndexOf('.')+1).toLowerCase()] || 'application/octet-stream'
    response.setResponseMimeType(mime)
    if (mime.startsWith('text/') || mime==='application/javascript') response.setResponseEncoding('utf-8')
    response.setResponseCode(200)
    response.setReasonMessage('OK')
    response.setResponseHeader([{headerKey:'Content-Type',headerValue:mime},
      {headerKey:'Cache-Control',headerValue:'no-store'}])
    response.setResponseData(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength))
  } catch (_) {
    response.setResponseCode(404)
    response.setReasonMessage('Not Found')
    response.setResponseMimeType('text/plain')
    response.setResponseData('Local resource unavailable')
  }
  return response
}

export async function selectFiles(context: common.UIAbilityContext, event: OnShowFileSelectorEvent): Promise<void> {
  const options = new picker.DocumentSelectOptions()
  options.maxSelectNumber = event.fileSelector.getMode() === FileSelectorMode.FileOpenMultipleMode ? 50 : 1
  let uris: string[] = []
  try {
    uris = await new picker.DocumentViewPicker(context).select(options)
  } catch (_) {
    // Closing the system chooser must also release the HTML file input.
  }
  event.result.handleFileList(uris)
}

export async function exportFile(context: common.UIAbilityContext, name: string, blocks: string[]): Promise<boolean> {
  const options = new picker.DocumentSaveOptions()
  options.newFileNames = [name]
  const files = await new picker.DocumentViewPicker(context).save(options)
  if (files.length === 0) return false
  let output: fileIo.File | undefined = undefined
  try {
    output = await fileIo.open(files[0], fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC)
    const base64 = new util.Base64Helper()
    for (let i=0; i<blocks.length; i++) {
      const bytes = base64.decodeSync(blocks[i])
      let offset = 0
      while (offset < bytes.byteLength) {
        const n = await fileIo.write(output.fd, bytes.buffer.slice(bytes.byteOffset+offset,bytes.byteOffset+bytes.byteLength))
        if (n <= 0) throw new Error('Write failed')
        offset+=n
      }
    }
  } catch (_) {
    throw new Error("Could not export this file")
  } finally {
    if (output) {
      try { await fileIo.close(output) } catch (_) { throw new Error("Could not finish saving") }
    }
  }
  return true
}

import { Converter } from 'opencc-js'

// Phrase dictionaries are initialized only on an explicit conversion.
const converters = new Map<string, ReturnType<typeof Converter>>()
self.onmessage = (e: MessageEvent<{ text: string; target: 'cn' | 'tw' }>) => {
  const { text, target } = e.data
  let convert = converters.get(target)
  if (!convert) {
    convert = Converter(target === 'cn' ? { from: 'tw', to: 'cn' } : { from: 'cn', to: 'tw' })
    converters.set(target, convert)
  }
  self.postMessage({ target, text: convert(text) })
}

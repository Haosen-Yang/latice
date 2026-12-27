import { pinyin } from 'pinyin-pro'
import { lookupWords, type WordRequest } from './word-lookup'

self.onmessage = async (e: MessageEvent<WordRequest>) => {
  const { target, seq } = e.data
  try {
    const result = await lookupWords(e.data, target, (term) => pinyin(term))
    self.postMessage({ ...result, seq })
  } catch {
    self.postMessage({ target, seq, partial: true })
  }
}

declare global {
  interface Window {
    LaticeVoice?: {
      prepare(): void
      speak(id: number, text: string, lang: string, name: string, rate: number): void
      stop(): void
      prefetch?(id: number, text: string): void
      media?(state: string, book: string, chapter: string, speed: number, until: number): void
    }
    laticeVoices?: (items: [string, string][]) => void
    laticeSpeechEnd?: (id: number, ok: boolean) => void
    laticeSpeechWord?: (id: number, offset: number) => void
    laticeSpeechControl?: (action: string) => void
  }
}

const bridge = import.meta.env.MODE === 'android' ? window.LaticeVoice : undefined
export const systemVoice = !!bridge
class NativeSpeech extends EventTarget {
  private voices: SpeechSynthesisVoice[] = []
  private serial = 0
  private current?: SpeechSynthesisUtterance
  constructor() {
    super()
    window.laticeVoices = (items) => {
      this.voices = items.map(([name, lang]) => ({
        name,
        lang,
        default: false,
        voiceURI: 'local:' + name,
        localService: true,
      }))
      this.dispatchEvent(new Event('voiceschanged'))
    }
    window.laticeSpeechWord = (id, offset) => {
      if (id === this.serial && this.current)
        this.current.onboundary?.({ charIndex: offset } as SpeechSynthesisEvent)
    }
    window.laticeSpeechEnd = (id, ok) => {
      if (id !== this.serial || !this.current) return
      const target = this.current
      this.current = undefined
      if (ok) target.onend?.(new Event('end') as SpeechSynthesisEvent)
      else target.onerror?.(new Event('error') as SpeechSynthesisErrorEvent)
    }
  }
  getVoices() {
    return this.voices
  }
  prefetch(next: string) {
    if (this.current && next) bridge?.prefetch?.(this.serial, next)
  }
  speak(utterance: SpeechSynthesisUtterance) {
    this.current = utterance
    bridge!.speak(++this.serial, utterance.text, utterance.lang, utterance.voice?.name || '', utterance.rate)
  }
  cancel() {
    this.current = undefined
    bridge!.stop()
  }
}
export const player = bridge
  ? new NativeSpeech()
  : typeof SpeechSynthesisUtterance === 'function'
    ? window.speechSynthesis
    : undefined
export function utterance(text: string) {
  return bridge ? ({ text } as SpeechSynthesisUtterance) : new SpeechSynthesisUtterance(text)
}

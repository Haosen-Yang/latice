import type { Book, Mark } from '../library'

export type Entry = { book: Book; mark: Mark; key: string }
export type Schedule = { level: number; due: number }

// Read tags only from user notes. A URL fragment, C# or quoted source text isn't a tag.
export function noteTags(note: string) {
  const tags = new Set<string>()
  for (const match of note.matchAll(/(?:^|[\s，。；、,;（(【])(?:#|＃)([\p{L}\p{N}][\p{L}\p{N}\p{M}_-]*)/gu))
    tags.add(match[1].normalize().toLowerCase())
  return [...tags]
}

export function hasCard({ mark }: Entry) {
  return !!(
    mark.quote.trim() ||
    mark.note.trim() ||
    mark.ink?.length ||
    mark.photos?.length ||
    mark.sheets?.some((s) => s.transcript || s.photo)
  )
}

function cue(text: string) {
  // Never expose a short answer in its entirety.
  const chars = Array.from(text)
  return chars.length < 5
    ? '你记下了什么？'
    : chars.slice(0, Math.min(22, Math.floor(chars.length / 2))).join('') + '…'
}

export function reviewText(mark: Pick<Mark, 'note' | 'quote' | 'ink' | 'photos' | 'hasTitle' | 'sheets'>) {
  const note = mark.note.trim()
  const body = mark.hasTitle ? note.slice(note.indexOf('\n') + 1).trim() : note
  const quote = mark.quote.trim()
  // Only explicit fill-in cards turn highlights into blanks. Ordinary annotations
  // retain their existing prompts and never accidentally become review questions.
  const blank = /^##[ \t]+填空题[ \t]*\r?\n+([\s\S]+)$/.exec(body)
  if (blank && /==[^\n=]+==/.test(blank[1])) {
    const question = blank[1].trim()
    return { front: question.replace(/==[^\n=]+==/g, '（　　）'), answer: question, source: quote }
  }
  const template = /^##[ \t]+(.+?)\r?\n+\s*\*\*答案\*\*\s*([\s\S]+?)(?:\s*\*\*依据\*\*\s*([\s\S]*))?$/.exec(
    body,
  )
  if (template)
    return {
      front: template[1].trim(),
      answer: template[2].trim(),
      source: [template[3]?.replace(/^>\s*/, '').trim(), quote].filter(Boolean).join('\n'),
    }
  const qa = /^问[：:\t 　]+([\s\S]+?)\r?\n答[：:\t 　]+([\s\S]+)$/.exec(body)
  if (qa) return { front: qa[1].trim(), answer: qa[2].trim(), source: quote }
  const transcript = mark.sheets
    ?.map((page) => page.transcript)
    .filter(Boolean)
    .join('\n')
  if (transcript && !note) return { front: quote || '这页写了什么？', answer: transcript, source: '' }
  if (quote && (note || mark.ink?.length || mark.photos?.length))
    return { front: quote, answer: note, source: '' }
  if (quote) return { front: cue(quote), answer: quote, source: '' }
  const split = note.indexOf('\n')
  if (split > 0)
    return {
      front: note.slice(0, split).replace(/^#{1,6}\s+/, ''),
      answer: note.slice(split + 1).trim(),
      source: '',
    }
  if (mark.photos?.length) return { front: note || '图片里有什么？', answer: '', source: '' }
  if (mark.ink?.length) return { front: note || '这次画了什么？', answer: '', source: '' }
  return { front: cue(note), answer: note, source: '' }
}

// Calendar days keep tomorrow due at local midnight, even after a late-night review.
export const intervals = [1, 3, 7, 14, 30, 60]
export function nextSchedule(level: number, remembered: boolean, now = new Date()): Schedule {
  if (!remembered) return { level: 0, due: 0 }
  const i = Math.min(level, intervals.length - 1)
  return {
    level: i + 1,
    due: new Date(now.getFullYear(), now.getMonth(), now.getDate() + intervals[i]).getTime(),
  }
}

export const scheduleKey = (key: string) => 'moyu-review-1/' + key

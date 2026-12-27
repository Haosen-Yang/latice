import { openDB, type DBSchema } from 'idb'
import type { Turn } from './agent'
import { eventNote } from './story'
import { answerWithLinks } from './web'

export type Chat = {
  id: string
  context: string
  label: string
  provider: string
  time: number
  turns: Turn[]
  saved: boolean
}

interface Journal extends DBSchema {
  chats: { key: string; value: Chat }
}
function openJournal() {
  return openDB<Journal>('moyu-conversations', 1, {
    upgrade(db) {
      db.createObjectStore('chats', { keyPath: 'id' })
    },
  })
}
let journal: ReturnType<typeof openJournal> | undefined
const db = () => (journal ??= openJournal())

// Only explicitly resumed threads become eligible for model context after a reload.
const recent = new Map<string, Chat>()
const chosen = new Map<string, string>()

export function current(context: string) {
  return recent.get(chosen.get(context) || '')
}

export function choose(context: string, chat?: Chat) {
  if (!chat) {
    chosen.delete(context)
    return
  }
  if (chat.context !== context) throw Error('请先切回原来的提问范围。')
  recent.delete(chat.id)
  if (recent.size >= 20) drop(recent.values().next().value!)
  recent.set(chat.id, chat)
  chosen.set(context, chat.id)
}

function drop(chat: Chat) {
  if (chosen.get(chat.context) === chat.id) chosen.delete(chat.context)
  recent.delete(chat.id)
}

export function clearSession() {
  recent.clear()
  chosen.clear()
}

export async function listChats() {
  const rows = new Map((await (await db()).getAll('chats')).map((c) => [c.id, c]))
  for (const c of recent.values()) if (!c.saved) rows.set(c.id, c)
  return [...rows.values()].sort((a, b) => b.time - a.time)
}

export async function erase(chat?: Chat) {
  const storage = await db()
  if (chat) {
    await storage.delete('chats', chat.id)
    drop(chat)
  } else {
    await storage.clear('chats')
    clearSession()
  }
}

export async function pin(chat: Chat) {
  const next = { ...chat, saved: true }
  await (await db()).add('chats', next)
  if (recent.has(next.id)) recent.set(next.id, next)
  return next
}

export function newId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
}

export async function record(
  previous: Chat | undefined,
  info: Pick<Chat, 'label' | 'provider' | 'context'>,
  turns: Turn[],
) {
  const next: Chat = {
    ...info,
    id: previous?.id || newId(),
    time: Math.max(Date.now(), (previous?.time || 0) + 1),
    turns,
    saved: previous?.saved || false,
  }
  choose(info.context, next)
  if (!next.saved) return
  try {
    const tx = (await db()).transaction('chats', 'readwrite')
    const latest = await tx.store.get(next.id)
    // A second tab may have deleted this thread or added its own answer.
    if (latest?.time !== previous?.time) throw Error('此对话已在其他窗口中更改。')
    await tx.store.put(next)
    await tx.done
  } catch (error) {
    if (recent.get(next.id) === next) {
      drop(next)
      const temporary = { ...next, saved: false, id: newId() }
      if (!current(info.context)) choose(info.context, temporary)
      else recent.set(temporary.id, temporary)
    }
    throw error
  }
}

// Treat answers, questions and quotes as untrusted text in Markdown readers.
function plain(text: string) {
  return text
    .replace(/[\\*_[\]~\x60#|]/g, '\\$&')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/\r?\n/g, '  \n')
}

export function markdown(chat: Chat) {
  const parts = [
    '# ' + plain(chat.label),
    plain(chat.provider) + ' · ' + new Date(chat.time).toLocaleString(),
  ]
  for (const [index, turn] of chat.turns.entries()) {
    parts.push(
      '## 第 ' + (index + 1) + ' 轮',
      '**提问**',
      plain(turn.question),
      '**回答**',
      plain(answerWithLinks(turn.answer, turn.web)),
    )
    if (turn.trail?.length) parts.push('### 原文轨迹', plain(eventNote(turn.trail, turn.sources)))
    for (const action of turn.actions) {
      if (action.kind === 'note' && action.table && action.status !== 'dismissed')
        parts.push('### 对照表', plain(action.note))
      if (action.kind === 'note' && action.learning && action.status !== 'dismissed') {
        parts.push(action.learning.kind === 'quiz' ? '### 自测练习' : '### 知识提纲', plain(action.note))
      }
    }
    const cited = turn.sources.filter((s) => turn.answer.includes('[' + s.id + ']'))
    if (cited.length) parts.push('### 本轮引用')
    for (const s of cited) {
      parts.push(plain('[' + s.id + '] ' + s.title + ' · ' + s.label))
      parts.push('> ' + plain(s.note || s.quote || s.text).replaceAll('\n', '\n> '))
    }
  }
  return parts.join('\n\n') + '\n'
}

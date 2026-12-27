import { listBooks, notebook, shelfChanges } from '../library'
import { mediaFirst } from './mark-plan'
import { defaults, type Prefs } from '../Panels'
import { planRestore } from '../notes/backup'
import { localOrganizer, restoreOrganizer } from './organizer'
import { recordSync, syncFailure } from './dav-history'
import { archiveFields, exportLibrary, inspectLibrary, type Incoming } from './package'
import { restoreLibrary } from './restore'
import { publish, retrieve, type Scope, type Version, type Progress } from './vault'
import type { Space } from '../webdav'
import catalog from '../../scripts/font-list.json'

type Choices = Record<Scope, boolean>
const label: Record<Scope, string> = {
  notes: '笔记与书签',
  books: '导入的图书',
  prefs: '阅读设置',
}
export const describe = (x: Version) =>
  Object.keys(x.assets)
    .map((k) => label[k as Scope] + (k === 'books' && x.bookCount ? ' ' + x.bookCount + ' 本' : ''))
    .join('、')
export const automaticKey = 'latice-auto-notes'
export const matches = (profile: Space) => JSON.stringify([profile.url, profile.user, profile.space])
const same = (profile: Space) => {
  const current = JSON.parse(localStorage.getItem('latice-webdav') || 'null')
  return !!current && matches(profile) === matches(current)
}
const portableFonts = new Set([...catalog.map((f) => f.name), '系统', '黑体', '宋体', '楷体', '仿宋', '等宽'])
// Never import or export the settings object wholesale. Local file IDs, custom font names,
// app secrets, wallpapers, history, device brightness and API settings stay on the device.
export function portable(p: Prefs) {
  const pick: Record<string, unknown> = {}
  const ranges: Record<string, number[]> = {
    size: [10, 64],
    line: [1, 4],
    width: [240, 1600],
    theme: [0, 5],
    dayTheme: [0, 5],
    letter: [-2, 12],
    barSize: [8, 30],
    weight: [100, 900],
    paragraph: [0, 6],
    margin: [0, 100],
    top: [0, 140],
    turnSpeed: [100, 500],
  }
  for (const [name, [min, max]] of Object.entries(ranges)) {
    const v = p[name as keyof Prefs]
    if (
      typeof v === 'number' &&
      v >= min &&
      v <= max &&
      (!['theme', 'dayTheme'].includes(name) || Number.isInteger(v))
    )
      pick[name] = v
  }
  const slots = ['hide', 'tl', 'tc', 'tr', 'bl', 'bc', 'br']
  for (const name of ['clock', 'battery', 'progress', 'chapter', 'bookTitle', 'page'] as const)
    if (slots.includes(p[name])) pick[name] = p[name]
  for (const [name, values] of Object.entries({
    mode: ['screen', 'scroll'],
    turnAxis: ['vertical', 'horizontal'],
    turnEffect: ['slide', 'cover', 'fade', 'none'],
    align: ['justify', 'left', 'center'],
    publisherLayout: ['original'],
    toolbar: ['top', 'bottom'],
  })) {
    const value = p[name as keyof Prefs]
    if (typeof value === 'string' && values.includes(value)) pick[name] = value
  }
  for (const name of [
    'indent',
    'pageStatus',
    'publisherLayout',
    'publisherColors',
    'showStatus',
    'nightPdf',
    'showBar',
    'reverseSwipe',
    'volumeTurn',
    'volumeReverse',
  ] as const)
    if (typeof p[name] === 'boolean') pick[name] = p[name]
  for (const name of ['bg', 'ink'] as const)
    if (typeof p[name] === 'string' && /^#[a-f0-9]{6}$/i.test(p[name])) pick[name] = p[name]
  for (const name of ['font', 'latin'] as const) if (portableFonts.has(p[name])) pick[name] = p[name]
  return pick
}
const localPrefs = (): Prefs => ({
  ...defaults,
  ...JSON.parse(localStorage.getItem('moyu-pref') || '{}'),
})
let pending: AbortController | undefined
export function stopBackup() {
  pending?.abort()
}
window.addEventListener('latice-stop-backup', stopBackup)
export async function saveCloud(
  profile: Space,
  options: Choices,
  report: Progress,
  {
    daily = false,
    verify = false,
    bookIds,
  }: { daily?: boolean; verify?: boolean; bookIds?: ReadonlySet<string> } = {},
) {
  if (pending) throw Error('已有备份正在进行，请稍后再试。')
  if (!same(profile)) throw Error('同步空间已切换，请重新打开。')
  const controller = new AbortController()
  pending = controller
  try {
    const local = options.notes || options.books ? await listBooks() : []
    const assets: Partial<Record<Scope, Blob>> = {}
    if (options.notes) {
      const marked = local.filter((b) => b.marks?.length)
      // Timestamps belong to the index, not the content. Stable oldest-first
      // serialization lets appending a note reuse previously uploaded chunks.
      const organizer = localOrganizer()
      if (marked.length || organizer.rules.length || organizer.folders.length) {
        const items = marked.map((b) => {
          const { id, title, marks } = archiveFields(b)
          return { id, title, marks: marks!.sort((a, b) => a.id - b.id).map(mediaFirst) }
        })
        assets.notes = new Blob([JSON.stringify({ version: 'moyu-notes/1', items, organizer })])
      }
    }
    if (options.prefs) assets.prefs = new Blob([JSON.stringify(portable(localPrefs()))])
    let bookCount: number | undefined
    if (options.books) {
      const items = local
        .filter((b) => b.id !== notebook.id && b.example === undefined && (!bookIds || bookIds.has(b.id)))
        .map((b) => ({
          ...b,
          marks: undefined,
          trash: undefined,
          opened: undefined,
        }))
      if (bookIds && items.length !== bookIds.size) throw Error('所选图书有变动，请重新选择。')
      if (!items.length) throw Error('没有可备份的图书，请选书或取消勾选图书。')
      bookCount = items.length
      assets.books = await exportLibrary(items, {}, (n, total) => {
        controller.signal.throwIfAborted()
        report('整理图书 ' + n + ' / ' + total)
      })
    }
    if (!Object.keys(assets).length && daily) return '还没有保存的笔记或书签'
    const { changed, repaired } = await publish(profile, assets, report, controller.signal, {
      verify,
      bookCount,
    })
    const saved = (Object.keys(assets) as Scope[]).map((k) => label[k]).join('、')
    const msg =
      (changed ? '已备份' + saved : '与最新备份一致，未重复上传') +
      (verify ? ' · 校验通过' : '') +
      (repaired ? ' · 已补回 ' + repaired + ' 个缺失的数据块' : '')
    recordSync('网盘备份', msg)
    return msg
  } catch (error) {
    syncFailure('网盘备份', error)
    throw error
  } finally {
    pending = undefined
  }
}
export async function dailyBackup(profile: Space) {
  const scope = matches(profile)
  if (
    localStorage.getItem(automaticKey) !== scope ||
    !same(profile) ||
    pending ||
    document.hidden ||
    !navigator.onLine
  )
    return
  const now = Date.now()
  const checked = Number(localStorage.getItem(automaticKey + '-checked') || 0)
  if (checked <= now && now - checked < 24 * 3600 * 1000) return
  try {
    const msg = await saveCloud(profile, { notes: true, books: false, prefs: false }, () => {}, {
      daily: true,
    })
    if (localStorage.getItem(automaticKey) !== scope) return
    localStorage.setItem(automaticKey + '-checked', String(now))
    localStorage.setItem(automaticKey + '-message', msg)
  } catch {
    if (localStorage.getItem(automaticKey) === scope)
      localStorage.setItem(automaticKey + '-message', '最近自动备份未完成，联网后重试')
  }
}
export async function previewCloud(
  profile: Space,
  version: Version,
  selected: Choices,
  report: Progress,
  signal: AbortSignal,
) {
  const local = await listBooks()
  if (!local.some((b) => b.id === notebook.id)) local.push(notebook)
  const file = (key: Scope) => retrieve(profile, version, key, report, signal)
  const rows: Incoming[] = selected.books
    ? await inspectLibrary(await file('books'), local, {}, () => {
        signal.throwIfAborted()
      })
    : []
  // Books and notes are separate permissions. A document payload cannot smuggle in notes or progress.
  if (rows.some((r) => r.book.id === notebook.id || r.book.marks?.length || r.progress))
    throw Error('书籍备份中包含未选择的数据。')
  const combined = new Map(local.map((b) => [b.id, b]))
  for (const row of rows) if (!row.existed) combined.set(row.book.id, row.book)
  let copies = 0
  let missing = 0,
    skipped = 0
  let organizer: ReturnType<typeof restoreOrganizer>
  if (selected.notes) {
    const raw = await (await file('notes')).text()
    const plan = planRestore(raw, [...combined.values()], 'copy')
    copies = plan.copies.size
    if (plan.organizer !== undefined) organizer = restoreOrganizer(plan.organizer)
    missing = plan.missing.length
    skipped = plan.duplicates
    for (const [id, marks] of plan.changes) {
      const original = combined.get(id)!
      const incoming = archiveFields({ ...original, marks }).marks!
      const row = rows.find((r) => r.book.id === id)
      if (row) {
        row.book.marks = incoming
        row.addedMarks = incoming.length
      } else
        rows.push({
          book: { ...original, marks: incoming },
          addedMarks: incoming.length,
          existed: true,
        })
    }
  }
  const settings = selected.prefs ? portable(JSON.parse(await (await file('prefs')).text())) : undefined
  const added = rows.filter((r) => !r.existed).length
  const notes = rows.reduce((n, r) => n + r.addedMarks, 0)
  signal.throwIfAborted()
  return {
    rows,
    notes,
    added,
    settings,
    missing,
    skipped,
    copies,
    organizer,
  }
}
export type Plan = Awaited<ReturnType<typeof previewCloud>>
export function selectedRestore(plan: Plan, bookIds?: ReadonlySet<string>): Plan {
  if (!bookIds) return plan
  const rows = plan.rows.filter((row) => row.existed || bookIds.has(row.book.id))
  return {
    ...plan,
    rows,
    added: rows.filter((row) => !row.existed).length,
    notes: rows.reduce((n, row) => n + row.addedMarks, 0),
  }
}
export async function applyCloud(plan: Plan, profile: Space, applyPrefs?: (p: Prefs) => void) {
  if (!same(profile)) throw Error('同步空间已切换，请重新打开。')
  const rows = plan.rows.filter((r) => !r.existed || r.addedMarks > 0)
  const result =
    rows.length || plan.organizer
      ? await restoreLibrary(rows, plan.organizer)
      : { added: 0, notes: 0, foldersChanged: false }
  if (rows.length) {
    if (shelfChanges) shelfChanges.dispatchEvent(new MessageEvent('message', { data: 'changed' }))
    else window.dispatchEvent(new Event('focus'))
  }
  let prefs = ''
  if (plan.settings && applyPrefs) {
    try {
      const before = localPrefs()
      localStorage.setItem('latice-before-restore', JSON.stringify(portable(before)))
      applyPrefs({ ...before, ...plan.settings })
      prefs = '，已恢复阅读设置'
    } catch {
      prefs = '，本机空间不足，未能保存阅读设置'
    }
  }
  if (result.foldersChanged) prefs += '，已合并笔记本与智能规则'
  const msg = '已添加 ' + result.added + ' 本图书、' + result.notes + ' 条笔记与书签' + prefs
  recordSync('备份恢复', msg)
  return msg
}
export function undoPrefs(applyPrefs: (p: Prefs) => void) {
  const previous = localStorage.getItem('latice-before-restore')
  if (!previous) return
  applyPrefs({ ...localPrefs(), ...portable(JSON.parse(previous)) })
  localStorage.removeItem('latice-before-restore')
}

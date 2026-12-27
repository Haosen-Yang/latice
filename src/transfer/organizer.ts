import type { Rule, Lens } from '../notes/smart'
import { sameAsset, type Parts, type Catalog } from './mirror-store'

const rulesKey = 'latice-smart-notebooks'
const foldersKey = 'latice-note-folders'
const lenses = new Set<Lens>(['photo', 'pen', 'task', 'linked', 'recent', 'pin'])
const invalid = '笔记本或智能规则格式有误，已停止合并。'
const json = JSON.stringify
export type Organizer = { rules: Rule[]; folders: string[] }
const name = (s: unknown, max: number): s is string => typeof s === 'string' && !!s.trim() && s.length <= max
export function organizerFields(value: Organizer): Organizer {
  if (
    !Array.isArray(value?.rules) ||
    !Array.isArray(value.folders) ||
    !value.folders.every((f) => name(f, 512)) ||
    value.rules.length > 1000 ||
    value.folders.length > 8000
  )
    throw Error(invalid)
  const unique = new Set<string>()
  const rules = value.rules.map((r) => {
    if (
      !name(r?.name, 40) ||
      unique.has(r.name) ||
      typeof r.query !== 'string' ||
      r.query.length > 120 ||
      !Array.isArray(r.types) ||
      r.types.some((t) => !lenses.has(t)) ||
      r.types.length > lenses.size ||
      (!r.query.trim() && !r.types.length)
    )
      throw Error(invalid)
    unique.add(r.name)
    return { name: r.name, query: r.query, types: [...new Set(r.types)] }
  })
  return { rules, folders: [...new Set(value.folders)] }
}
export function localOrganizer() {
  return organizerFields({
    rules: JSON.parse(localStorage.getItem(rulesKey) ?? '[]'),
    folders: JSON.parse(localStorage.getItem(foldersKey) ?? '[]'),
  })
}
const empty: Organizer = { folders: [], rules: [] }
const byName = (rules: Rule[]) => new Map(rules.map((r) => [r.name, r]))
const same = (a?: Rule, b?: Rule) => a?.query === b?.query && json(a?.types) === json(b?.types)
function insertCopy(rules: Map<string, Rule>, rule: Rule) {
  for (let i = 1; ; i++) {
    const suffix = '（副本' + (i === 1 ? '' : i) + '）'
    const name = rule.name.slice(0, 40 - suffix.length).replace(/[\uD800-\uDBFF]$/, '') + suffix
    const existing = rules.get(name)
    if (same(existing, rule)) return
    if (!existing) {
      rules.set(name, { ...rule, name })
      return
    }
  }
}
// Deleting a folder or rule stays local, like deleting a note. Keep cloud-only
// rows the device already removed out of its UI on subsequent syncs.
export function mergeOrganizer(local: Organizer, cloud: Organizer, base = empty, restore = false) {
  const old = byName(base.rules)
  const here = byName(local.rules)
  const merged = byName(restore ? local.rules : cloud.rules)
  const incoming = restore ? cloud.rules : local.rules
  for (const rule of incoming) {
    const current = merged.get(rule.name)
    if (same(current, rule)) continue
    const seen = old.get(rule.name)
    if (!current || (!restore && same(current, seen))) merged.set(rule.name, rule)
    else if (restore || !same(rule, seen)) insertCopy(merged, rule)
  }
  const folders = [
    ...new Set(restore ? [...local.folders, ...cloud.folders] : [...cloud.folders, ...local.folders]),
  ]
  const upload = organizerFields({ rules: [...merged.values()], folders })
  const localFolders = new Set(local.folders)
  const seenFolders = new Set(base.folders)
  const next = restore
    ? upload
    : {
        rules: upload.rules.filter((r) => here.has(r.name) || !old.has(r.name)),
        folders: folders.filter((f) => localFolders.has(f) || !seenFolders.has(f)),
      }
  return { next, upload }
}
function apply(before: Organizer, next: Organizer) {
  if (json(next) === json(before)) return false
  if (json(localOrganizer()) !== json(before)) throw Error('本机刚刚修改了笔记本，请重新合并。')
  localStorage.setItem(foldersKey, json(next.folders))
  try {
    localStorage.setItem(rulesKey, json(next.rules))
  } catch (e) {
    localStorage.setItem(foldersKey, json(before.folders))
    throw e
  }
  window.dispatchEvent(new CustomEvent('latice-cloud-applied', { detail: { organizer: true } }))
  return true
}
export function restoreOrganizer(value: Organizer) {
  const before = localOrganizer()
  const { next } = mergeOrganizer(before, organizerFields(value), empty, true)
  if (json(next) === json(before)) return
  return {
    apply: () => apply(before, next),
    rollback: () => {
      if (json(next) === json(localOrganizer())) apply(next, before)
    },
    rules: next.rules.length - before.rules.length,
    folders: next.folders.length - before.folders.length,
  }
}
export async function syncOrganizer(parts: Parts, remote: Catalog, base: Catalog, restore: boolean) {
  const local = localOrganizer()
  const head = remote.organizer ?? (restore ? undefined : base.organizer)
  if (!head && !local.rules.length && !local.folders.length) return
  const item = await parts.fromJson(local)
  if (!restore && sameAsset(item.ref, head)) {
    base.organizer = remote.organizer = item.ref
    return
  }
  const cloud = head ? organizerFields(await parts.json(head)) : empty
  const seen =
    !restore && base.organizer
      ? sameAsset(base.organizer, head)
        ? cloud
        : organizerFields(await parts.json(base.organizer))
      : empty
  const { upload, next } = mergeOrganizer(local, cloud, seen, restore)
  if (!restore) {
    const { blob, ref } = await parts.fromJson(upload)
    if (blob.size > 1024 * 1024) throw Error('笔记本和智能规则超过 1 MiB，请精简后重试。')
    base.organizer = remote.organizer = sameAsset(ref, head) ? ref : await parts.put(blob, ref)
  }
  return () => apply(local, next)
}

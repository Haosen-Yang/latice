import { openDB } from 'idb'

export function fileBytes(n: number) {
  if (!n) return '0 KB'
  if (n < 1000) return '<1 KB'
  const u = n < 1e6 ? 1 : n < 1e9 ? 2 : 3
  const size = n / 1000 ** u
  return Math.round(size * 10) / 10 + ' ' + ['B', 'KB', 'MB', 'GB'][u]
}

export async function describeOriginals(ids: string[]) {
  const db = await openDB('moyu-library')
  const info = new Map<string, string>()
  try {
    const tx = db.transaction('originals')
    await Promise.all(
      ids.map(async (id) => {
        const source = await tx.store.get(id)
        if (source instanceof Blob)
          info.set(id, fileBytes(source.size) + ' · ' + (source instanceof File ? source.name : '文档'))
        else if (source?.bytes instanceof ArrayBuffer)
          info.set(id, fileBytes(source.bytes.byteLength) + ' · ' + source.name)
      }),
    )
    await tx.done
    return info
  } finally {
    db.close()
  }
}

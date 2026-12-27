import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

async function readUpdate(req) {
  const chunks = []
  let bytes = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length
    if (bytes > 2048) {
      req.resume()
      return { status: 413, error: '进度数据过大' }
    }
    chunks.push(chunk)
  }
  try {
    return { data: JSON.parse(Buffer.concat(chunks)) }
  } catch {
    return { status: 400, error: '进度必须使用 JSON 格式' }
  }
}

const fraction = (n) => Number.isFinite(n) && n >= 0 && n <= 1
const index = (n) => Number.isSafeInteger(n) && n >= 0

export function openProgress(dataDir) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(dataDir, 'progress.sqlite'))
  db.exec(`
    CREATE TABLE IF NOT EXISTS positions (
      space TEXT, bookId TEXT, chapter INTEGER, ratio REAL, percent REAL, updatedAt INTEGER,
      PRIMARY KEY (space, bookId)
    ) WITHOUT ROWID
  `)
  const list = db.prepare('SELECT * FROM positions WHERE space=?')
  const find = db.prepare('SELECT * FROM positions WHERE space=? AND bookId=?')
  const save = db.prepare(`
    INSERT INTO positions VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(space,bookId) DO UPDATE SET
      chapter=excluded.chapter, ratio=excluded.ratio, percent=excluded.percent,
      updatedAt=max(positions.updatedAt+1, excluded.updatedAt)
    RETURNING *
  `)

  function entry({ chapter, ratio, percent, updatedAt }) {
    return { progress: { chapter, ratio, percent }, updatedAt }
  }

  async function sync(req, reply) {
    const token = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization)?.[1]
    if (!token) return reply(401, { error: '请使用有效的配对链接' })
    // Only the token fingerprint is stored. The token itself stays on the paired devices.
    const space = createHash('sha256').update(token).digest('hex')
    if (req.method === 'GET') {
      const entries = Object.fromEntries(list.all(space).map((row) => [row.bookId, entry(row)]))
      return reply(200, { entries })
    }
    if (req.method !== 'PUT') return reply(405, { error: '仅支持 GET 和 PUT' })

    const { data, status, error } = await readUpdate(req)
    if (error) return reply(status, { error })
    const { bookId, progress, baseUpdatedAt } = data ?? {}
    const { chapter, ratio, percent } = progress ?? {}
    if (
      typeof bookId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(bookId) ||
      !index(chapter) ||
      !fraction(ratio) ||
      !fraction(percent) ||
      (baseUpdatedAt !== undefined && !index(baseUpdatedAt))
    ) {
      return reply(400, { error: '无效的文档编号或阅读位置' })
    }

    // No await between checking a revision and saving it in this single-process server.
    if (baseUpdatedAt !== undefined) {
      const current = find.get(space, bookId)
      if ((current?.updatedAt ?? 0) !== baseUpdatedAt) {
        return reply(409, current ? entry(current) : { progress: null, updatedAt: 0 })
      }
    }
    return reply(200, entry(save.get(space, bookId, chapter, ratio, percent, Date.now())))
  }

  return { sync, close: () => db.close() }
}

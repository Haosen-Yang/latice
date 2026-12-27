import { describe, expect, it } from 'vitest'
import { pairingURL, readPairing, defaultDav } from '../src/webdav'
import { deriveKeys, privateName, seal, unseal } from '../src/transfer/dav-keys'
import { mergeOrganizer, organizerFields, type Organizer } from '../src/transfer/organizer'

const space = '70'.repeat(16)
const text = '{"note":"山海经","file":"book.epub"}'
describe('加密同步', () => {
  it('配对包含空间版本与地址，不包含账号或密码', () => {
    const target = {
      url: defaultDav,
      space,
      secure: true as const,
      user: 'alice',
      password: 'example-password',
    }
    const link = pairingURL(target)
    expect(link).toBe('latice://sync#v2.' + space + '.jianguoyun')
    expect(readPairing(link)).toEqual({ url: defaultDav, space, secure: true })
    expect(() => readPairing(link.replace('v2.', 'v3.'))).toThrow()
  })
  it('不同设备、加密对象及损坏文件不可混淆', async () => {
    const passphrase = 'testing-passphrase-1'
    const [writer, reader, other] = await Promise.all(
      [passphrase, passphrase, 'another-passphrase'].map((s) => deriveKeys(space, s)),
    )
    expect(writer.content.extractable).toBe(false)
    expect(writer.names.extractable).toBe(false)
    const id = '66'.repeat(32)
    const key = await privateName(writer, id)
    expect(key).toMatch(/^[a-f0-9]{64}$/)
    expect(key).not.toBe(id)
    expect(await privateName(reader, id)).toBe(key)
    const body = await seal(writer, space, id, text)
    expect(body).not.toContain('book.epub')
    expect(body).not.toBe(await seal(writer, space, id, text))
    expect(await unseal(reader, space, id, body)).toBe(text)
    for (const input of [text, body.slice(0, -16), JSON.stringify({ ...JSON.parse(body), iv: 'AAAA' })])
      await expect(unseal(reader, space, id, input)).rejects.toThrow('无法解密')
    await expect(unseal(other, space, id, body)).rejects.toThrow('无法解密')
    await expect(unseal(reader, space, 'progress', body)).rejects.toThrow('无法解密')
    await expect(unseal(reader, '80'.repeat(16), id, body)).rejects.toThrow('无法解密')
  })
})

const org = (query: string, folder: string): Organizer => ({
  rules: [{ name: '标记', query, types: ['task'] }],
  folders: [folder],
})
describe('笔记本与智能规则', () => {
  const base = org('旧', '甲')
  const a = org('离线编辑甲', '新/甲')
  const b = org('离线编辑乙', '乙')
  it('两端离线编辑同名规则，合并保留两份，下一次不重复', () => {
    const { next, upload } = mergeOrganizer(a, b, base)
    expect(next.folders).toEqual(['乙', '新/甲'])
    expect(next.rules.map((r) => r.query)).toEqual(['离线编辑乙', '离线编辑甲'])
    expect(next).toEqual(upload)
    expect(mergeOrganizer(b, upload, base).next).toEqual(next)
    expect(mergeOrganizer(next, upload, upload).upload).toEqual(upload)
    expect(mergeOrganizer(a, upload, base).upload).toEqual(upload)
  })
  it('单端修改更新其他设备，已删除的本地规则不自动重新出现', () => {
    expect(mergeOrganizer(a, base, base).upload.rules).toEqual(a.rules)
    expect(mergeOrganizer(base, a, base).next.rules).toEqual(a.rules)
    const empty: Organizer = { folders: [], rules: [] }
    const result = mergeOrganizer(empty, base, base)
    expect(result.upload).toEqual(base)
    expect(result.next).toEqual(empty)
    expect(mergeOrganizer(empty, base, base, true).next).toEqual(base)
  })
  it('排除外来字段且拒绝无效规则', () => {
    const bad = JSON.parse(JSON.stringify(base))
    bad.rules[0].account = 'ignored'
    expect(organizerFields(bad)).toEqual(base)
    bad.rules[0].types = ['unknown']
    expect(() => organizerFields(bad)).toThrow()
  })
})

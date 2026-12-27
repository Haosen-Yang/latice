// Unicode data is sharded by code point. Do not parse a multi-megabyte
// dictionary on a page turn, or retain every character ever looked up.
type Entry = [string, string?, string?, string?, string?, string?, string?, string?, string?]
type Page = Record<string, Entry>
const cache = new Map<number, Promise<Page>>()
export function hanCharacters(value: string) {
  return Array.from(value).filter((c) => /\p{Script=Han}/u.test(c))
}
export function completeSlice(value: string, from: number, to: number) {
  const start = /[\uDC00-\uDFFF]/.test(value.charAt(from)) ? from - 1 : from
  const end = /[\uDC00-\uDFFF]/.test(value.charAt(to)) ? to + 1 : to
  return value.slice(Math.max(0, start), end)
}
export function decodeEntry(glyph: string, entry: Entry | undefined) {
  const [
    sound = '',
    shape = '',
    simple = '',
    traditional = '',
    more = '',
    definition = '',
    ancient = '',
    head = '',
    fanqie = '',
  ] = entry || []
  const parts = shape.match(/^(\D*)(\d*)$/)
  return {
    glyph,
    sound,
    radical: parts?.[1]?.normalize('NFKC') || '',
    strokes: parts?.[2] || '',
    forms: Array.from(new Set(simple + traditional + more)).filter((c) => c !== glyph),
    simple,
    traditional,
    definition,
    ancient,
    head,
    fanqie,
  }
}
export async function lookup(glyph: string) {
  const shard = Math.floor(glyph.codePointAt(0)! / 1024)
  let page = cache.get(shard)
  if (page) cache.delete(shard)
  else {
    page = fetch('/hanzi/' + shard + '.json')
      .then(async (r) => {
        if (r.status === 404) return {}
        if (!r.ok) throw Error('字表未能读取')
        return (await r.json()) as Page
      })
      .catch((e) => {
        cache.delete(shard)
        throw e
      })
  }
  if (cache.size >= 6) cache.delete(cache.keys().next().value!)
  cache.set(shard, page)
  return decodeEntry(glyph, (await page)[glyph])
}
export type HanEntry = ReturnType<typeof decodeEntry>

export const chineseGloss: Record<string, string> = {
  淼: '水面广阔，常见于“浩淼”“淼茫”。',
  水: '江河、泉流，也泛指水域。',
  鱬: '《山海经》鱼名用字，如赤鱬。',
  狌: '在“狌狌”中是兽名，古籍也用来指猩猩。',
  狌狌: '《南山经》中的兽名，书中记作形似猿猴、耳白、能疾走。',
  虺: '古书中指一类蛇。“虺虺”也可形容雷声。',
  麂: '鹿科动物，体形较小。',
  '𪊨': '《南山经》丽𪊨之水的地名用字，郭璞注“音幾”。',
  䑏: '古书中用于兽名，见“䑏疏”。',
  鸾: '古代传说中一类与凤凰相似的鸟。',
  彘: '猪的古称。古书也用作兽名。',
  鴸: '古籍中的鸟名。',
  讙: '喧哗、众声并起。在《山海经》中也作兽名。',
  山: '地面隆起的高处。',
  经: '可指经线、常道，也可指具有典范地位的著作。',
  經: '可指经线、常道，也可指具有典范地位的著作。',
  漨: '可作水名。',
  焉: '文言常用字。可表示“在那里”，也可用在句末表示语气。',
  曰: '说，称作。古书常用来引出名称或引语。',
  麋: '鹿的一种，常见于“麋鹿”。',
  鳡: '淡水鱼，体长，捕食其他鱼类。',
  鸮: '猫头鹰一类鸟的通称。',
  鴞: '猫头鹰一类鸟的通称。',
  澤: '积水的低洼地，也可指恩惠。',
  泽: '积水的低洼地，也可指恩惠。',
  渊: '深水，常用来比喻深远。',
  淵: '深水，常用来比喻深远。',
  岫: '山洞，也用作山峰的别称。',
  渚: '水中的小块陆地。',
  汜: '由河道分出，随后又流回原河道的水流。',
  畴: '田地。“畴昔”指从前。',
  鼬: '小型食肉动物，见“黄鼬”。',
  杳: '幽深、遥远，也指没有音信。',
  渺: '水势辽阔，也可形容细小、遥远。',
  沧: '水色深青，也用于“沧海”。',
  湍: '急流，形容水势急。',
  惟: '文言中可表思考、只，也可作句首语气词。',
  既: '已经，或表示事情结束。',
  雩: '古代求雨的祭礼。',
  霁: '雨雪停止，天气转晴。',
  夔: '古代传说中的一种独足兽，也用作人名。',
}

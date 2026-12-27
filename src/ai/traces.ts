// On-device passage retrieval. All inputs have already passed the reading
// scope filter. No extra service, embeddings, book cache or network access.
const topics = [
  ['报复', '复仇', '报仇', '雪恨', '为父报仇'],
  ['离别', '送别', '分别', '辞行', '送行', '告别'],
  ['背叛', '背信', '叛变', '出卖', '背弃'],
  ['思乡', '想家', '乡愁', '故乡', '故园', '归乡'],
  ['相遇', '初见', '相逢', '邂逅', '相识'],
  ['死亡', '去世', '身亡', '逝世', '丧命', '遇害'],
  ['婚姻', '成亲', '婚礼', '结婚', '成婚', '迎娶'],
  ['约定', '承诺', '诺言', '誓言', '发誓', '盟约'],
  ['洪水', '水灾', '水患', '治水', '滔天'],
  ['异兽', '神兽', '怪兽', '有兽焉', '其状如', '有鸟焉'],
  ['害怕', '胆怯', '恐惧', '惧怕', '惊恐'],
  ['争执', '冲突', '争吵', '争论', '吵架'],
  ['避难', '逃亡', '逃命', '流亡', '出逃', '逃走', '逃离', '奔逃', '避祸'],
  ['失约', '爽约', '食言', '背约', '毁约', '违约', '背弃誓言'],
  ['告密', '泄密', '泄露', '报信', '告发', '泄漏', '通风报信'],
  ['隐瞒', '隐情', '瞒着', '遮掩', '秘密', '守口如瓶'],
  ['生病', '患病', '患疾', '染病', '卧病', '病倒', '病重', '疾笃'],
  ['救助', '相救', '救出', '营救', '解救', '救下', '搭救', '施救'],
  ['财富', '钱财', '俸禄', '银两', '薪俸', '金钱', '财产'],
  ['恋人', '爱慕', '倾心', '钟情', '相恋', '情愫', '心上人'],
  ['重逢', '再会', '团聚', '相聚', '团圆', '重聚', '相认'],
  ['怀念', '回忆', '追忆', '往事', '追思', '想念', '缅怀', '怀旧'],
  ['绝望', '心灰意冷', '万念俱灰', '无望', '万念俱寂'],
  ['后悔', '悔恨', '悔悟', '懊悔', '愧疚', '自责', '忏悔'],
  ['出生', '诞生', '生下', '诞下', '生于', '降生'],
  ['兄弟', '手足', '胞弟', '兄长', '弟弟', '哥哥'],
  ['父亲', '家父', '父王', '父母', '爹爹', '爸爸', '严父'],
  ['母亲', '家母', '母后', '娘亲', '妈妈', '慈母'],
  ['读书', '学习', '求学', '治学', '读经', '攻读', '求知'],
  ['开战', '战争', '战乱', '战役', '征伐', '攻打', '交战', '出兵'],
  ['抵达', '到达', '抵京', '来到', '行至', '遂至'],
  ['药效', '疗效', '治病', '疗伤', '食之不', '佩之不', '服之', '可以已', '可以治'],
  ['预兆', '灾祸', '征兆', '灾难', '见则', '大旱', '大水', '大疫', '兆示'],
  ['外貌', '面貌', '长相', '容貌', '容颜', '仪容', '样貌', '其状如'],
  ['地形', '地貌', '山川', '山脉', '山势', '丘陵', '平原', '山谷'],
  ['代价', '成本', '开销', '花费', '耗费', '损耗'],
  ['优点', '益处', '好处', '优势', '贡献', '长处'],
  ['缺陷', '局限', '不足', '弊端', '短板', '弱点'],
  ['影响', '后果', '结果', '效应', '导致', '引发', '造成'],
  ['发源', '水源', '源头', '发源地', '出焉', '出于', '出自'],
  ['汇入', '流入', '流向', '流经', '注于', '入于', '东流', '西流', '南流', '北流'],
  ['异变', '化为', '化作', '变成', '化身', '变身', '化而为', '是为'],
  ['草药', '草木', '植物', '有草焉', '有木焉', '其叶如', '其华', '其实如'],
  ['叫声', '声音', '啼叫', '鸣叫', '其音如', '其鸣', '其声如'],
  ['神祇', '神灵', '神明', '祭神', '祭祀', '其神', '祠之', '祭之'],
  ['逃脱', '逃跑', '逃离', '逃出', '遁去', '脱身', '逃走'],
  ['约会', '赴约', '相约', '约定', '相聚', '如约', '应约'],
  ['老师', '师父', '师傅', '师承', '受业', '拜师', '门下'],
  ['学生', '徒弟', '弟子', '门生', '门人', '受业'],
  ['离世', '逝世', '亡故', '去世', '病逝', '病卒', '驾崩', '薨逝'],
  ['出身', '籍贯', '故里', '家世', '身世', '祖籍', '世居'],
  ['研究方法', '方法论', '实验设计', '研究设计', '数据来源', '样本来源', 'methods', 'methodology'],
  ['研究结果', '主要发现', '主要结论', '实证结果', '实验结果', '结果分析', 'findings', 'results'],
  ['研究局限', '不足之处', '未来展望', '尚待', '进一步研究', 'limitations', 'future work'],
  ['论据', '证据', '论证', '根据', '依据', '佐证', '实证', 'evidence'],
  ['反例', '反驳', '质疑', '批评', '异议', '反对', '争议', '分歧', '批判'],
  ['因果', '原因', '起因', '成因', '源于', '缘由', '动因', '缘故', '导因'],
]
const first = /初次|最初|第一次|最早|初登场|首次|初见/
const recall =
  /前文|上次|先前|早先|之前|以前|出场|登场|动机|为何|为什么|伏笔|照应|来历|转变|追溯|线索|经历|缘由|典故|关系/
export function wantsSearch(q: string) {
  return (
    !/不(?:要|用|必|许|需)?(?:联网|搜索|查网)|仅(?:根据|看|用)(?:本书|原文|书中)/.test(q) &&
    /联网|网页|上网|查证|考证|史实|准确吗|真有其事|最新|现今|今天的|现在的|真实存在|现实中|学界|史料/.test(q)
  )
}

export function planTrace(question: string, context: string, followUp = '') {
  const q = question.slice(0, 380)
  const early = first.test(q)
  const matches = new Map<string, number>()
  const add = (word: string, weight: number) => {
    const key = word.trim().toLowerCase()
    if (
      key &&
      !/^(这个|他们|我们|哪些|哪里|当时|人物|时候|故事|内容|一段|这里|怎么|一直|原文|前情|什么|是谁|之间|最近|事情|彼此|还有|发生|回顾|出现|please|the|how|what|was|and|who|for|why|when|from|did|his|her|she|they|with|first)$/.test(
        key,
      )
    )
      matches.set(key, Math.max(weight, matches.get(key) || 0))
  }
  const parse = (s: string, weight: number) => {
    for (const m of s.matchAll(/[“「『《"‘]([^”」』》"’\n]{1,40})[”」』》"’]/gu)) add(m[1], weight * 2)
    const clean = s.replace(
      /人物檔案|時間線|經歷|人物軌跡|為什麼|哪裡|關係|我想知道|请列出|有关|相关|人物档案|时间线|人物轨迹|生平|行踪|个人经历|事件脉络|相关笔记|有关笔记|整理|梳理|主要|第一次|之前|前文|先前|以前|最早|后来|首次|初次|为什么|怎么会|到底|现在|为何|会不会|有什么|提(?:到|过)|出现|初见|登场|出场|伏笔|回顾|分析|哪些|线索|关系|动机|变化|发生|能否|告诉我|帮我|请问|请你|如何|书中|这是|哪里|哪里有|有何|之间|是否|什么|他|她|它|请|和|与|从|给|跟|又|在|是|的|呢|有|对|了|吗|为|曾|后|就|会|我|做/g,
      ' ',
    )
    for (const token of clean.match(/[\p{Script=Han}]{2,18}|[a-z][\w.-]{2,32}|[\u{20000}-\u{323af}]/giu) ??
      []) {
      if (token.length <= 12) add(token, weight)
      if (token.length > 2 && /\p{Script=Han}/u.test(token)) {
        const chars = Array.from(token)
        for (let i = 0; i < chars.length - 1; i++) add(chars[i] + chars[i + 1], weight * 0.33)
      }
    }
  }
  parse(q, 12)
  if (followUp && /他|她|它|这|那|为何|后来|接着/.test(q)) parse(followUp.slice(0, 100), 7)
  if (early || recall.test(q)) {
    // Common naming phrases in classical Chinese and narrative prose.
    const names = [
      ...context
        .slice(-750)
        .matchAll(
          /(?:名曰|名为|其名曰|有一人名|名叫|姓\p{Script=Han}名)(\p{Script=Han}{1,4})(?=[，。；、：\s])|(?:^|[。！？\n])([\p{Script=Han}]{2,3})(?:说|问|道|答|叹|笑道|说道|曰)/gu,
        ),
    ]
    for (const m of names.slice(-3)) add(m[1] || m[2], 4)
  }
  for (const group of topics) if (group.some((t) => q.includes(t))) for (const t of group) add(t, 5)
  const words = [...matches].sort((a, b) => b[1] - a[1]).slice(0, 18)
  return {
    early,
    spread: /生平|经历|时间线|轨迹|行踪|一生|档案|经年|原文顺序|時間線|經歷|軌跡/.test(q),
    words,
    enabled:
      !!words.length &&
      (early ||
        recall.test(q) ||
        /谁|哪|人物|时间线|時間線|經歷|軌跡|行踪|生平|档案|身世|经历|[“「『《"‘]/.test(q) ||
        words.some(([, w]) => w === 5)),
  }
}

export function traceScore(body: string, plan: ReturnType<typeof planTrace>) {
  const lower = body.toLowerCase()
  let score = 0,
    at = -1,
    best = 0
  for (const [word, weight] of plan.words) {
    const offset = lower.indexOf(word)
    if (offset < 0) continue
    if (weight > best) {
      best = weight
      at = offset
    }
    score += weight * (lower.indexOf(word, offset + word.length) < 0 ? 1 : 1.2)
  }
  return { score, at }
}

export function evidenceCheck(answer: string, text: string[], sites: string[]) {
  const missing = new Set<string>(),
    unmatched = new Set<string>()
  for (const clause of answer.split(/[\n；]/)) {
    const support: string[] = []
    for (const m of clause.matchAll(/\[(网?)(\d{1,6})\]/g)) {
      const material = (m[1] ? sites : text)[Number(m[2]) - 1]
      if (material === undefined) missing.add(m[0])
      else support.push(material.replace(/\s/g, ''))
    }
    if (!support.length) continue
    for (const m of clause.matchAll(/[“「]([^”」\n]{6,90})[”」]/gu)) {
      if (!support.some((s) => s.includes(m[1].replace(/\s/g, '')))) unmatched.add(m[1].slice(0, 22))
    }
  }
  return [
    missing.size ? '没有对应出处的编号 ' + [...missing].slice(0, 4).join('、') : '',
    unmatched.size
      ? '引用片段里没找到完全相同的措辞「' + [...unmatched].slice(0, 2).join('」「') + '」，请对照原文。'
      : '',
    text.length + sites.length && !/\[网?\d+\]/.test(answer) && answer.length > 35
      ? '回答没有标明具体出处，书中事实请再核对。'
      : '',
  ].filter(Boolean)
}

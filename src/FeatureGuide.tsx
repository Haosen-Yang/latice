import { Cover } from './BookCover'
import { uiText } from './i18n'
import type { Book } from './library'
import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  BookOpen,
  Bookmark,
  CaseSensitive,
  CheckCheck,
  ChevronRight,
  Cloud,
  FileSearch,
  Folder,
  FolderInput,
  Highlighter,
  Image,
  LibraryBig,
  ListChecks,
  ListOrdered,
  MessageCircle,
  Moon,
  NotebookPen,
  Palette,
  PenLine,
  RotateCcw,
  Search,
  Settings2,
  SlidersHorizontal,
  TextCursorInput,
  Timer,
  Type,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Drawer } from './Drawer'
import type { Panel } from './Panels'

export type Route = {
  target: NonNullable<Panel> | 'ink' | 'task' | 'trash' | 'read' | 'books' | 'notes'
  section?: string
}
export type FindState = { term: string; category: string; offset: number }
const sections = ['常用', '阅读', '笔记', '书库', '外观', '同步']
type Topic = {
  title: string
  line: string
  icon: LucideIcon
  group: string
  to: Route
  tags: string
  featured?: boolean
}
const topics: Topic[] = [
  {
    title: '导入书籍和文档',
    line: '从手机中选择一个或多个文件',
    icon: FolderInput,
    group: '书库',
    to: { target: 'import' },
    tags: '导入书 添加书 添加 下载 本地 pdf epub mobi azw3 txt word ppt excel 漫画 图片 电子书 格式 加号',
    featured: true,
  },
  {
    title: '翻页与手势',
    line: '轻点、滑动或用音量键翻页',
    icon: ArrowLeftRight,
    group: '阅读',
    to: { target: 'settings', section: '翻页' },
    tags: '音量键翻页 音量 翻书 左右 上下 键翻 滚动 竖屏 横向 纵向 滑动 划屏 点击 屏幕 翻页动画 动效 速度',
    featured: true,
  },
  {
    title: '正文字体与字号',
    line: '调整字的大小、粗细，导入字体',
    icon: Type,
    group: '阅读',
    to: { target: 'settings', section: '文字' },
    tags: '字型 大字 放大 缩小 调大字 中文 英文 字重 文字 排版 行楷',
    featured: true,
  },
  {
    title: '阅读背景',
    line: '选择纸张颜色或相册里的图片',
    icon: Image,
    group: '阅读',
    to: { target: 'settings', section: '背景' },
    tags: '换背景 阅读背景图片 自定义 相册 壁纸 主题 夜间 护眼 配色',
  },
  {
    title: '间距与排版',
    line: '选择原书精排、智能优化或自定义，调整横竖排和间距',
    icon: SlidersHorizontal,
    group: '阅读',
    to: { target: 'settings', section: '排版' },
    tags: '原版 书内字体 文字方向 竖排 横排 EPUB 原书精排 智能优化 自定义 行间距 字间距 字距 页边距 缩进 宽度 空白',
  },
  {
    title: '阅读界面与状态栏',
    line: '安排时间、电量和阅读进度的位置',
    icon: Timer,
    group: '阅读',
    to: { target: 'settings', section: '界面' },
    tags: '电池 时钟 图标 百分比 页码 屏幕常亮 工具栏',
  },
  {
    title: '阅读方案',
    line: '保存常用的字体、版式和配色',
    icon: Palette,
    group: '阅读',
    to: { target: 'settings', section: '方案' },
    tags: '预设 恢复默认 保存 主题 个性化 样式',
  },
  {
    title: '目录、书签与听书',
    line: '点中央唤出上下工具栏。下拉添加书签，再次下拉取消',
    icon: Bookmark,
    group: '阅读',
    to: { target: 'read' },
    tags: '朗读 听书 阅读菜单 目录 继续阅读 上次 专注 亮度 听书 语音 章节 跳转 进度 查找 原文 中央 菜单 设置',
  },
  {
    title: '离线查字与繁简转换',
    line: '长按选字或成语，点「查字」查词义、读音或记生词。繁简转换只改变预览',
    icon: CaseSensitive,
    group: '阅读',
    to: { target: 'read', section: 'lookup' },
    tags: '山海经 生僻字 字典 词典 查词 词组 成语 生词本 说文解字 字形 释义 读音 拼音 多音字 繁体 简体 异体 生字笔记',
  },
  {
    title: '原页手写',
    line: '触控笔可直接写。用手指请点书页中央，选「更多」→「原页手写」。点橡皮可擦新旧笔迹，再点一次可选「仅本次」。',
    icon: PenLine,
    group: '阅读',
    to: { target: 'read', section: 'write' },
    tags: '原文手写 书页 涂写 荧光笔 压感 触控笔 随手画 m-pencil 批注 钢笔 重做 撤销 橡皮擦 笔宽 墨色',
  },
  {
    title: '跨页选文与多段摘录',
    line: '选中文字后点「更多」里的「调整」跨页。跨章时分次点「摘录」，收在同一篇随读笔记',
    icon: NotebookPen,
    group: '笔记',
    to: { target: 'read', section: 'extend' },
    tags: '跨页 划线 跨章 选字 选文 复制 选段 摘录 拖动 调整 放大镜 随读笔记 多段摘录',
  },
  {
    title: '扫描件与图片识别',
    line: '在 PDF 工具栏点「更多」→「识别文字」，笔记图片也能识别',
    icon: FileSearch,
    group: '阅读',
    to: { target: 'read' },
    tags: 'OCR 离线 文字提取 手写 扫描件 pdf 图片 识别',
  },
  {
    title: 'AI 阅读助手',
    line: '可以回顾已读内容，点引文回原书。联网查证可核对引语，生成笔记后可以撤销',
    icon: MessageCircle,
    group: '阅读',
    to: { target: 'ai' },
    tags: '防剧透 前情回顾 人物关系图 多书对读 联网考证 笔记关联 ai 令牌 问答 追问 总结 摘要 对话 配置 翻译 智能 助手 生成测验 复习卡 大纲 自测 题目 Token',
    featured: true,
  },
  {
    title: 'AI 模型与接口',
    line: '设置模型、服务地址和联网搜索',
    icon: Settings2,
    group: '阅读',
    to: { target: 'ai', section: 'connect' },
    tags: 'ai模型 api key api密钥 apikey deepseek ds 密钥 配置 服务地址 连接测试 api接口 联网搜索 网页 搜索引擎',
  },
  {
    title: '新建随手记',
    line: '在段落间插图、加表格、写公式，或勾选待办。按 Ctrl + N 快速记录',
    icon: NotebookPen,
    group: '笔记',
    to: { target: 'note' },
    tags: '笔记 快速记录 编辑 文字 键盘 图片 草稿 字数 查找替换 新建 混排 图片批注 图文 OCR 识别文字 便签 笔记本',
  },
  {
    title: '手写与纸张',
    line: '用套索给笔迹编组，在画板用小地图定位，识别手写后可搜索文字',
    icon: PenLine,
    group: '笔记',
    to: { target: 'ink' },
    tags: '笔记纸张 笔记背景 手写笔记 触控笔 画板 m-pencil 纸张背景 模板 仅用笔 压感 尺规 直尺 跨页 复制 移动 浮动 工具栏 套索 橡皮 格子 画图 复制 手指 防误触',
    featured: true,
  },
  {
    title: '摘录与批注',
    line: '在阅读工具栏点「笔记」→「选一句」，也可直接在 PDF 上书写',
    icon: Highlighter,
    group: '笔记',
    to: { target: 'read', section: 'mark' },
    tags: 'pdf批注 批注pdf 划线 高亮 选文 选一句 PDF 文摘 读书笔记',
  },
  {
    title: '笔记本与标签',
    line: '按本整理，用标签查找',
    icon: BookOpen,
    group: '笔记',
    to: { target: 'notes' },
    tags: '笔记本 移动 置顶 归档 分组 分类 导出 复习 批量 多选',
  },
  {
    title: '未完成待办',
    line: '查看笔记里还没有勾选的事项',
    icon: ListChecks,
    group: '笔记',
    to: { target: 'task' },
    tags: '清单 任务 todo 待办事项',
  },
  {
    title: '最近删除',
    line: '找回误删的书签、摘录和笔记',
    icon: RotateCcw,
    group: '笔记',
    to: { target: 'trash' },
    tags: '找回笔记 回收站 恢复 还原 删除笔记 误删',
  },
  {
    title: '搜索全库正文',
    line: '输入记得的一句话，直接跳到原文',
    icon: FileSearch,
    group: '书库',
    to: { target: 'allText' },
    tags: '查找 搜全文 检索 正文搜索 关键词',
  },
  {
    title: '分组与书架',
    line: '新建、重命名或切换书架分组',
    icon: Folder,
    group: '书库',
    to: { target: 'groups' },
    tags: '分组 文件夹 书单 分类',
  },
  {
    title: '批量整理图书',
    line: '可批量分组和标记。在书库里，长按封面后拖动能排序，列表左滑可移除',
    icon: CheckCheck,
    group: '书库',
    to: { target: 'organize' },
    tags: '整理书库 想读 已读完 分组 加入收藏 多选 拖动 拖拽 排序 左滑 撤销 调整顺序',
  },
  {
    title: '封面与图书信息',
    line: '点书名旁的「…」修改图书信息',
    icon: LibraryBig,
    group: '书库',
    to: { target: 'books' },
    tags: '编辑书名 修改书名 换封面 书籍 书库 标题 书名 导出原文件 删除书籍 移除',
  },
  {
    title: '阅读记录',
    line: '查看周报和月历，设置每日目标',
    icon: ListOrdered,
    group: '书库',
    to: { target: 'stats' },
    tags: '计时 周报 统计 阅读时间 阅读目标',
  },
  {
    title: '界面背景与主题',
    line: '为书架和笔记选择壁纸',
    icon: Image,
    group: '外观',
    to: { target: 'appearance', section: 'wallpaper' },
    tags: '换背景 自定义背景图片 壁纸 照片 透明度 主页 首页 墙纸',
    featured: true,
  },
  {
    title: '界面字体',
    line: '更改标题、按钮与笔记的字体',
    icon: CaseSensitive,
    group: '外观',
    to: { target: 'appearance', section: 'face' },
    tags: '系统字体 app字体 字体发虚 字形 文字 字体设置',
  },
  {
    title: '深色模式与主题色',
    line: '使用浅色、深色，或跟随系统',
    icon: Moon,
    group: '外观',
    to: { target: 'appearance' },
    tags: '黑色 夜间模式 切换颜色 外观 白天 亮色 全局 配色 主题色',
  },
  {
    title: '首页与书架布局',
    line: '调整首页内容和书架密度。也可以在书库网格里用双指缩放封面',
    icon: Settings2,
    group: '外观',
    to: { target: 'appearance', section: 'shelf' },
    tags: '个性化 首页设置 书架风格 书架封面 继续阅读 书库精选 书名 作者',
  },
  {
    title: '跨设备同步进度',
    line: '扫码配对后，在「自动同步内容」选择书籍、笔记和设置',
    icon: Cloud,
    group: '同步',
    to: { target: 'sync' },
    tags: '同步笔记 自动同步内容 同步书籍 同步设置 冲突 自动备份 同步阅读进度 同步进度 云同步 手机平板 二维码 配对 URL 链接 WebDAV 坚果云 换设备 续读 应用密码 云端',
    featured: true,
  },
  {
    title: '网盘备份',
    line: '连接 WebDAV 后，在网盘备份中选择笔记或书籍',
    icon: Cloud,
    group: '同步',
    to: { target: 'sync' },
    tags: '网盘 云备份 自动备份 WebDAV 阅读设置 历史版本 恢复 书签 坚果云',
  },
  {
    title: '加入同步空间',
    line: '粘贴已有链接，从云端接着读',
    icon: ArrowLeftRight,
    group: '同步',
    to: { target: 'sync', section: 'join' },
    tags: '加入空间 同步进度 url码 扫码 远程 配对 接收',
  },
  {
    title: '迁移整个书库',
    line: '换机时打包书籍、进度和笔记',
    icon: LibraryBig,
    group: '同步',
    to: { target: 'devices', section: 'library' },
    tags: '迁移书库 传书 文件 旧手机 手机搬家 换机 备份 导出图书 导入书库',
  },
  {
    title: '笔记备份与恢复',
    line: '单独导出或合并笔记和手写内容。单篇笔记可导出 Word、PDF 或 Markdown',
    icon: TextCursorInput,
    group: '同步',
    to: { target: 'devices' },
    tags: '导入笔记 备份笔记 导出笔记 json 恢复笔记 还原数据',
  },
]
const compact = (s: string) => s.toLowerCase().replace(/[\s·，。？、：和与的]/g, '')
export function searchFeatures(term: string, category = '常用') {
  const key = compact(term)
  if (!key) return topics.filter((t) => (category === '常用' ? t.featured : t.group === category))
  const parts =
    key
      .replace(/^(请问|我想|我要|如何|怎么|怎样|在哪里|在哪|可以|能不能|帮我|把)+/, '')
      .replace(/(怎么|如何|怎样)(打开|开启|关闭|设置|更换|调整|调大|调小|换|调)?/g, '')
      .replace(/^(开启|关闭|打开|设置|改变|更换|调整|取消|放大|缩小|调大|调小|换个|调节|修改|改)/, '')
      .replace(/(调大|调小|设置|换一下|功能|怎么用|在哪里|在哪儿|在哪|设置方法|呢|吗)+$/, '') || key
  const tokens = term.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const score = (t: Topic) => {
    const title = compact(t.title)
    if (title === parts || compact(uiText(t.title)) === parts) return 5
    if (title.includes(parts)) return 4
    if (compact(t.tags).includes(parts)) return 3
    const all = compact(t.title + t.line + t.tags + t.group + uiText(t.title) + uiText(t.line) + uiText(t.group))
    if (all.includes(parts)) return 2
    if (tokens.length > 1 && tokens.every((v) => all.includes(compact(v)))) return 1
    return 0
  }
  return topics
    .map((t) => ({ t, s: score(t) }))
    .filter((r) => r.s)
    .sort((a, b) => b.s - a.s)
    .map((r) => r.t)
}
export function GuideList({
  state,
  update,
  go,
}: {
  state: FindState
  update: (s: FindState) => void
  go: (to: Route) => void
}) {
  const result = searchFeatures(state.term, state.category)
  return (
    <div className="find-topics">
      {!state.term.trim() && (
        <nav aria-label={uiText('功能分类')}>
          {sections.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={c === state.category}
              onClick={() => update({ ...state, category: c, offset: 0 })}
            >
              {uiText(c)}
            </button>
          ))}
        </nav>
      )}
      {result.length === 0 ? (
        <div className="find-none">
          <Search />
          <strong>{uiText('没有找到这项功能')}</strong>
          <p>{uiText('试试「字体」「手写」或「同步」')}</p>
          <button type="button" onClick={() => update({ term: '', category: '常用', offset: 0 })}>
            {uiText('浏览常用功能')}
          </button>
        </div>
      ) : (
        <div className="find-items">
          {result.map(({ title, line, to, icon: Icon }) => (
            <button type="button" key={title} onClick={() => go(to)}>
              <Icon aria-hidden="true" />
              <span>
                <strong>{uiText(title)}</strong>
                <small>{uiText(line)}</small>
              </span>
              <ChevronRight aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
export function FeatureGuide({
  state,
  update,
  go,
  close,
  back,
}: {
  state: FindState
  update: (s: FindState) => void
  go: (to: Route) => void
  close: () => void
  back: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const area = input.current?.closest('.sheet-body')
    if (area) area.scrollTop = state.offset
  }, [state.offset, state.term, state.category])
  return (
    <Drawer title={uiText('功能指南')} kind="feature-guide" back={back} close={close}>
      <div className="find-input">
        <Search size={19} />
        <input
          type="search"
          ref={input}
          aria-label={uiText('搜索功能')}
          placeholder={uiText('搜索功能或设置')}
          value={state.term}
          onChange={(e) => update({ ...state, term: e.target.value, offset: 0 })}
        />
        {state.term && (
          <button
            aria-label={uiText('清空关键词')}
            onClick={() => {
              update({ ...state, term: '', offset: 0 })
              input.current?.focus()
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>
      <GuideList
        state={state}
        update={update}
        go={(route) => {
          update({ ...state, offset: input.current?.closest('.sheet-body')?.scrollTop || 0 })
          go(route)
        }}
      />
    </Drawer>
  )
}

export function GuideBooks({
  books,
  close,
  back,
  pick,
  purpose,
  add,
}: {
  books: Book[]
  close: () => void
  back: () => void
  pick: (book: Book) => void
  purpose: string
  add: () => void
}) {
  const [query, setQuery] = useState('')
  const [limit, show] = useState(36)
  const textOnly = ['write', 'lookup', 'extend'].includes(purpose)
  const matching = books.filter(
    (b) =>
      (!textOnly || !/^(?:CBZ|ZIP|PPTX?|ODP|PDF)$/i.test(b.format)) &&
      (b.title + ' ' + (b.author || '') + ' ' + b.format).toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <Drawer kind="guide-books" title={uiText('选择图书')} back={back} close={close}>
      <div className="find-input">
        <Search size={19} />
        <input
          type="search"
          aria-label={uiText('筛选图书')}
          placeholder={uiText('书名、作者或格式')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            show(36)
          }}
        />
        {query && (
          <button aria-label={uiText('清空关键词')} onClick={() => setQuery('')}>
            <X size={15} />
          </button>
        )}
      </div>
      <p className="hint">
        {purpose === 'info'
          ? uiText('选择图书后可编辑书名、作者与封面。')
          : purpose === 'write'
            ? uiText('打开后可直接在正文旁写字。点对勾保存。')
            : purpose === 'lookup'
              ? uiText('打开后长按文字，点「查字」。')
              : purpose === 'extend'
                ? uiText('在横向翻页模式，长按选字后点「更多」里的「调整」。')
                : purpose === 'mark'
                  ? uiText('选 PDF 可直接批注。其他书籍可长按文字摘录。')
                  : uiText('选书后可查看目录、添加书签或朗读。')}
      </p>
      <div className="guide-books">
        {matching.slice(0, limit).map((b) => (
          <button type="button" key={b.id} onClick={() => pick(b)}>
            <Cover book={b} />
            <span>
              <strong className="cut">{b.title}</strong>
              <small className="cut">{[b.author, b.format].filter(Boolean).join(' · ')}</small>
            </span>
            <ChevronRight />
          </button>
        ))}
        {matching.length > limit && <button onClick={() => show(limit + 36)}>{uiText('显示更多')}</button>}
        {!matching.length && (
          <div className="find-none">
            <BookOpen />
            <strong>{books.length ? uiText('没有匹配的图书') : uiText('还没有图书')}</strong>
            {books.length > 0 && <button onClick={() => setQuery('')}>{uiText('显示全部')}</button>}
          </div>
        )}
        <button onClick={add}>
          <FolderInput />
          {uiText('导入书籍')}
          <ChevronRight />
        </button>
      </div>
    </Drawer>
  )
}

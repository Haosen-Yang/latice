import { uiText } from './i18n'
import { useState } from 'react'
import { ChevronRight, Download, Archive, Copy } from 'lucide-react'
import { Drawer } from './Drawer'
import './about-latice.css'

const version = '0.9.1'
function AboutContent({ close, backup }: { close: () => void; backup: () => void }) {
  const [info] = useState(() => window.LaticeReading?.runtimeInfo?.() || '')
  const [copied, status] = useState('')
  const [legal, notice] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        ['latice ' + version, info, innerWidth + ' × ' + innerHeight + ' · ' + devicePixelRatio + '×']
          .filter(Boolean)
          .join('\n'),
      )
      status('已复制版本与屏幕信息')
    } catch {
      status('可直接截图保存版本信息')
    }
  }
  async function credits() {
    if (legal) return
    try {
      const response = await fetch('/THIRD_PARTY_NOTICES.txt')
      if (!response.ok) throw new Error()
      notice(await response.text())
    } catch {
      notice('暂时无法读取开源许可')
    }
  }
  return (
    <Drawer title={uiText('关于 latice')} kind="about-latice" close={close}>
      <section className="about-latice">
        <div className="about-release">
          <strong>latice</strong> <span>{uiText('版本')} {version}</span>
        </div>
        <h3>{uiText('这版新用法')}</h3>
        {window.LaticeReading?.showDownloads && (
          <>
            <p>{uiText('长按桌面上的 latice 图标，直接继续阅读、随手记或手写。')}</p>
            <p>{uiText('选中文字，点「…」分享选文。也可以从其他应用把文字分享到 latice，预览后存为笔记。')}</p>
            <p>{uiText('在 PDF 上再点一次橡皮，可以切换整笔擦与局部擦。')}</p>
          </>
        )}
        {window.LaticeReading?.showDownloads && (
          <p>{uiText('在文件管理器中选择「打开方式」或「分享」，选 latice 就能导入。已有的书会从上次读到的地方打开。')}</p>
        )}
        <p>{uiText('长按封面看选项。在书库网格里按住拖动可排序，双指捏合调整封面大小。列表中左滑可标为已读或移除。')}</p>
        <p>{uiText('长按选字，点「查字」查看词义与读音。点词组旁的笔记图标保存生词，在笔记里搜「生词」就能复习。')}</p>
        <p>{uiText('用触控笔在原文旁直接写。点橡皮就能擦掉已保存的笔迹。再点一次，可选「仅本次」。')}</p>
        {window.LaticeReading?.stylusButton && (
          <p>{uiText('支持侧键的笔可以按住侧键落笔擦除，松开后再落笔继续写。也可以用笔尾橡皮。')}</p>
        )}
        <p>{uiText('点正文中央，再选「朗读」。锁屏后可用媒体控件继续、暂停或切换段落。')}</p>
        <h3>{uiText('外接键盘')}</h3>
        <p>{uiText('Ctrl + 1 至 4 切换首页、书库、笔记和我的。Ctrl + K 搜索，Ctrl + N 随手记。')}</p>
        <p>
          {uiText('阅读时，Ctrl + D 切换书签，Ctrl + 加减号调字号，Ctrl + 逗号打开设置。按 J 随读随记，T 显示工具栏。手写时 Ctrl + Z 撤销，Ctrl + Shift + Z 重做。')}
        </p>
        <h3>{uiText('更新与备份')}</h3>
        <p>
          {uiText('下载新版本后，在手机上打开 APK，选择更新。请保留旧版应用。如果系统提示签名冲突，先检查安装包来源并备份书库。')}
        </p>
        {window.LaticeReading?.showDownloads && (
          <button onClick={() => window.LaticeReading?.showDownloads?.()}>
            <Download />
            {uiText('打开系统下载列表')}
            <ChevronRight />
          </button>
        )}
        <button
          onClick={() => {
            close()
            backup()
          }}
        >
          <Archive />
          {uiText('迁移与备份')}
          <ChevronRight />
        </button>
        <h3>{uiText('数据与隐私')}</h3>
        <p>
          {uiText('书籍、笔记和字典可离线使用。使用同步或云备份时，数据会发到你配置的网盘。使用在线 AI 时，问题和相关内容会发给所选服务商。联网查证还会发送检索词。')}
        </p>
        {info && (
          <>
            <h3>{uiText('运行环境')}</h3>
            <p>{info}</p>
            <button onClick={() => void copy()}>
              <Copy />
              {copied || uiText('复制版本与屏幕信息')}
            </button>
          </>
        )}
        <details
          onToggle={(event) => {
            if (event.currentTarget.open) void credits()
          }}
        >
          <summary>{uiText('开源组件与许可')}</summary>
          {legal ? <pre>{legal}</pre> : <p>{uiText('正在读取…')}</p>}
        </details>
      </section>
    </Drawer>
  )
}
export function AboutLatice({ backup }: { backup: () => void }) {
  const [shown, show] = useState(false)
  return (
    <>
      <button className="personal-edition" aria-label={uiText('关于 latice')} onClick={() => show(true)}>
        latice　{version}
        <ChevronRight size={14} />
      </button>
      {shown && <AboutContent close={() => show(false)} backup={backup} />}
    </>
  )
}

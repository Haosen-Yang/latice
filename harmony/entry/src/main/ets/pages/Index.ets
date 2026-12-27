import { webview } from '@kit.ArkWeb'
import { common } from '@kit.AbilityKit'
import { KeyCode } from '@kit.InputKit'
import { InkBoard } from '../pen/InkBoard'
import { InkModel, InkPatch } from '../pen/InkModel'
import { LOCAL, exportFile, resource, selectFiles } from './LocalFiles'
import { ReaderBridge } from './ReaderBridge'

class KeyCommand {
  key: string
  ctrlKey: boolean = true
  shiftKey: boolean
  constructor(key: string, shift: boolean) {
    this.key = key
    this.shiftKey = shift
  }
}

@Entry
@Component
struct Index {
  private web: webview.WebviewController = new webview.WebviewController()
  private layer: string = 'shelf'
  private readonly appContext: common.UIAbilityContext = this.getUIContext().getHostContext() as common.UIAbilityContext
  private model: InkModel = new InkModel('',[])
  @State private writing: boolean = false
  @State private failed: boolean = false
  private queue: Promise<void> = Promise.resolve()
  private bridge: ReaderBridge = new ReaderBridge(
    (value: string) => { this.layer = value },
    (model: InkModel) => {
      this.model = model
      this.writing = true
    },
    (name: string, parts: string[]) => {
      exportFile(this.appContext,name,parts).then((saved:boolean) => {
        if (saved) this.notify('已保存到文件管理')
      }).catch(() => this.notify('导出未完成，请重新选择保存位置。'))
    },
    () => this.shortcuts()
  )

  private notify(text:string): void {
    try {
      this.getUIContext().getPromptAction().showToast({message:text,duration:2500})
    } catch (_) {
      this.post('message',text)
    }
  }

  private shortcuts(): void {
    this.getUIContext().showAlertDialog({
      title: '手写笔与键盘',
      message: 'Ctrl + N　随手记或读书笔记\nCtrl + Shift + P　全屏手写\nCtrl + Enter / S　保存笔记\nCtrl + Shift + Enter　存后新建\nCtrl + O　在书架导入文件\nCtrl + K / F　搜索书架 / 全文\nCtrl + B　书签笔记\nCtrl + I　AI 助手\n左右键切章，PgUp / PgDn 翻屏\n\n手写板内按 R 收起或展开原文，用 Ctrl + Z / Y 撤销或重做。按 E 或在支持的设备上双击笔身切换橡皮。点击完成回到文字编辑。',
      confirm:{value:'知道了',action:()=>{}}
    })
  }

  // Serial execution preserves stroke order, including the last stroke before saving.
  private post(type:string, value:string): void {
    const script = 'window.moyuReceive?.('+JSON.stringify(type)+','+JSON.stringify(value)+')'
    this.queue = this.queue.then(async () => {
      if (!this.web.getUrl().startsWith(LOCAL)) return
      await this.web.runJavaScript(script)
    }).catch(() => this.notify('当前操作未完成，请重试。'))
  }

  private dismiss(save:boolean): void {
    const patch = this.model.finish(this.model.activeId)
    if (patch) this.post('ink',JSON.stringify(patch))
    this.writing = false
    this.post('finish',save?'save':'close')
    focusControl.requestFocus('reader')
  }

  onBackPress(): boolean {
    if (this.writing) {
      this.dismiss(false)
      return true
    }
    if (this.layer==='shelf') return false
    this.post('back','')
    return true
  }

  private shortcut(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || this.writing) return false
    if (event.keyCode === KeyCode.KEYCODE_F1) {
      this.shortcuts()
      return true
    }
    if (!event.getModifierKeyState?.(['Ctrl'])) return false
    const shift = event.getModifierKeyState?.(['Shift']) ?? false
    let key = ''
    if (event.keyCode===KeyCode.KEYCODE_P && shift) key='p'
    else if (this.layer!=='dialog' && !shift) {
      if (event.keyCode===KeyCode.KEYCODE_N) key='n'
      if (event.keyCode===KeyCode.KEYCODE_B) key='b'
      if (event.keyCode===KeyCode.KEYCODE_I) key='i'
      if (this.layer==='shelf' && event.keyCode===KeyCode.KEYCODE_K) key='k'
      if (this.layer==='reading' && event.keyCode===KeyCode.KEYCODE_F) key='f'
    }
    if (!key) return false
    this.post('key',JSON.stringify(new KeyCommand(key,shift)))
    return true
  }

  build() {
    Stack() {
      Web({src: LOCAL+'index.html',controller:this.web})
        .id('reader').width('100%').height('100%')
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .databaseAccess(true)
        .fileAccess(false)
        .zoomAccess(false)
        .cacheMode(CacheMode.None)
        .javaScriptProxy({
          object:this.bridge,
          name:'MoyuNative',
          methodList:['setLayer','begin','append','finish','help'],
          controller:this.web
        })
        .onInterceptRequest((event: OnInterceptRequestEvent) => {
          const url = event.request.getRequestUrl()
          if (url.startsWith(LOCAL)) return resource(this.appContext,url)
          return null
        })
        .onLoadIntercept((event: OnLoadInterceptEvent) => {
          return event.data.isMainFrame() && !event.data.getRequestUrl().startsWith(LOCAL)
        })
        .onShowFileSelector((event: OnShowFileSelectorEvent) => {
          selectFiles(this.appContext,event)
          return true
        })
        .onPageEnd(() => this.post('ready',''))
        .onErrorReceive((event: OnErrorReceiveEvent) => {
          if (event.request.isMainFrame()) this.failed = true
        })
        .onInterceptKeyEvent((event: KeyEvent) => this.shortcut(event))
      if (this.failed) {
        Column({space:18}) {
          Text('本地阅读器未能载入').fontSize(18)
          Button('重新载入').onClick(()=>{
            this.failed=false
            this.web.loadUrl(LOCAL+'index.html')
          })
        }.justifyContent(FlexAlign.Center).width('100%').height('100%').backgroundColor('#FFFFFF')
      }
      if (this.writing) {
        InkBoard({
          model:this.model,
          changed:(patch:InkPatch) => this.post('ink',JSON.stringify(patch)),
          closeBoard:(save:boolean) => this.dismiss(save)
        })
      }
    }.width('100%').height('100%').backgroundColor('#FFFFFF')
  }
}

import { KeyCode } from '@kit.InputKit'
import { deviceInfo } from '@kit.BasicServicesKit'
import { InkModel, InkPatch, InkStroke } from './InkModel'

@Component
export struct InkBoard {
  model: InkModel = new InkModel('', [])
  changed: (patch: InkPatch) => void = () => {}
  closeBoard: (save: boolean) => void = () => {}
  private readonly colorNames: string[] = ['墨黑','蓝色','红色','松绿','琥珀']
  private readonly palette: string[] = ['#252831','#305DD1','#BE3D41','#147965','#EDAC25']
  private readonly paper: CanvasRenderingContext2D = new CanvasRenderingContext2D(new RenderingContextSettings(true))
  private readonly active: CanvasRenderingContext2D = new CanvasRenderingContext2D(new RenderingContextSettings(true))
  @State private brush: number = 0
  @State private color: string = '#252831'
  @State private weight: number = 4
  @State private penOnly: boolean = true
  @State private undoAvailable: boolean = false
  @State private redoAvailable: boolean = false
  @State private widthVp: number = 600
  @State private count: number = 0
  @State private hasTap: boolean = false
  @State private showText: boolean = false
  @State private wide: boolean = true
  @State private compact: boolean = false
  @State private narrow: boolean = false
  @State private toolbarWidth: number = 800
  private lastBrush: number = 0
  private lastColor: string = '#252831'
  private markerColor: string = '#EDAC25'
  private downWithPen: boolean = false
  private alive: boolean = false
  private detachPen: () => void = () => {}
  private tap: () => void = () => {
    if (this.alive && !this.model.live) this.selectTool(this.brush === 2 ? this.lastBrush : 2)
  }

  aboutToAppear(): void {
    this.alive = true
    this.showText = !!this.model.reference
    this.count = this.model.lines.length
    this.penOnly = AppStorage.get<boolean>('penOnly') ?? true
    this.weight = AppStorage.get<number>('penWidth') ?? 4
    if (deviceInfo.sdkApiVersion >= 19 && canIUse('SystemCapability.Stylus.StylusService')) {
      import('@kit.Penkit').then((pen: typeof import('@kit.Penkit')) => {
        if (!this.alive) return
        if (deviceInfo.sdkApiVersion >= 19) pen.stylusInteraction.on('doubleTap', this.tap)
        this.hasTap = true
        this.detachPen = () => {
          try { pen.stylusInteraction.off('doubleTap', this.tap) } catch (_) {}
        }
      }).catch(() => { this.hasTap = false })
    }
  }

  aboutToDisappear(): void {
    this.alive = false
    this.detachPen()
  }

  private selectTool(tool: number): void {
    if (this.model.live) return
    if (this.brush !== 2) this.lastBrush = this.brush
    if (this.brush === 0) this.lastColor = this.color
    if (this.brush === 1) this.markerColor = this.color
    this.brush = tool
    if (tool === 1) this.color = this.markerColor
    if (tool === 0) this.color = this.lastColor
  }

  private paint(ctx: CanvasRenderingContext2D, line: InkStroke, start: number): void {
    const points = line.points
    if (points.length === 0) return
    const s = ctx.width / 1000
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = line.color
    ctx.fillStyle = line.color
    ctx.globalAlpha = line.marker ? 0.32 : 1
    if (line.marker) {
      ctx.beginPath()
      ctx.lineWidth = s * line.width * 4
      ctx.moveTo(points[0][0]*s,points[0][1]*s)
      if (points.length === 1) ctx.lineTo(points[0][0]*s + 0.01,points[0][1]*s)
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0]*s,points[i][1]*s)
      ctx.stroke()
      ctx.globalAlpha = 1
      return
    }
    if (start === 0) {
      ctx.beginPath()
      ctx.arc(points[0][0]*s,points[0][1]*s,s*line.width*points[0][2]/2,0,Math.PI*2)
      ctx.fill()
    }
    for (let i=Math.max(1,start); i < points.length; i++) {
      const a = points[i-1]
      const b = points[i]
      ctx.beginPath()
      ctx.lineWidth = s * line.width * (a[2]+b[2])/2
      ctx.moveTo(a[0]*s,a[1]*s)
      ctx.lineTo(b[0]*s,b[1]*s)
      ctx.stroke()
    }
  }

  private repaint(): void {
    const ctx = this.paper
    if (!ctx.width || !ctx.height) return
    ctx.clearRect(0,0,ctx.width,ctx.height)
    ctx.fillStyle = '#D8DCE2'
    for (let x = 20; x < ctx.width; x+=20) {
      for (let y = 20; y < ctx.height; y+=20) ctx.fillRect(x,y,1.2,1.2)
    }
    this.model.lines.forEach((line: InkStroke) => this.paint(ctx,line,0))
  }

  private send(patch: InkPatch | null): void {
    if (!patch) return
    this.changed(patch)
    this.count = this.model.lines.length
    this.undoAvailable = this.model.undoSteps.length > 0
    this.redoAvailable = this.model.redoSteps.length > 0
  }

  private complete(): void {
    const current = this.model.live
    if (!current) return
    const patch = this.model.finish(this.model.activeId)
    this.active.clearRect(0,0,this.active.width,this.active.height)
    if (!this.model.erasing) this.paint(this.paper,current,0)
    this.send(patch)
  }

  private undo(back: boolean): void {
    const patch = this.model.history(back)
    if (patch) this.repaint()
    this.send(patch)
  }

  private sample(touch: TouchObject, pressure: number): boolean {
    const s = 1000/this.active.width
    return this.model.sample(touch.id,touch.x*s,touch.y*s,this.downWithPen?pressure:0)
  }

  private draw(event: TouchEvent): void {
    event.stopPropagation()
    const pen = event.sourceTool === SourceTool.Pen
    if (this.penOnly && !pen) return
    if (!this.active.width || !this.active.height) return
    if (event.type === TouchType.Cancel) {
      if (pen === this.downWithPen) this.complete()
      return
    }
    const touch = event.changedTouches[0]
    if (!touch) return
    if (event.type === TouchType.Down) {
      if (this.model.live && (!pen || this.downWithPen)) return
      if (this.model.live) this.complete()
      this.downWithPen = pen
      this.model.down(touch.id,this.color,this.weight,this.brush===1,this.brush===2)
    }
    const live = this.model.live
    if (!live || touch.id!==this.model.activeId || this.downWithPen!==pen) return
    const start = live.points.length
    let moved = false
    if (event.type === TouchType.Move && pen) {
      const points = event.getHistoricalPoints()
      for (let i = 0; i < points.length; i++) {
        if (this.sample(points[i].touchObject,points[i].force)) moved = true
      }
    }
    if (this.sample(touch,event.pressure)) moved = true
    if (moved) {
      if (this.model.erasing) this.repaint()
      else {
        if (live.marker) this.active.clearRect(0,0,this.active.width,this.active.height)
        this.paint(this.active,live,start)
      }
    }
    if (event.type === TouchType.Up) this.complete()
  }

  private leave(save: boolean): void {
    this.complete()
    this.closeBoard(save)
  }

  private handleBoardKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down) return false
    const ctrl = event.getModifierKeyState?.(['Ctrl']) ?? false
    if (event.keyCode === KeyCode.KEYCODE_ESCAPE) this.leave(false)
    else if (ctrl && (event.keyCode===KeyCode.KEYCODE_ENTER || event.keyCode===KeyCode.KEYCODE_S)) this.leave(true)
    else if (ctrl && event.keyCode === KeyCode.KEYCODE_Z) this.undo(!event.getModifierKeyState?.(['Shift']))
    else if (ctrl && event.keyCode === KeyCode.KEYCODE_Y) this.undo(false)
    else if (event.keyCode === KeyCode.KEYCODE_E && !ctrl) this.tap()
    else if (event.keyCode === KeyCode.KEYCODE_R && !ctrl && this.model.reference) this.toggleText()
    else return false
    return true
  }

  private toggleText(): void {
    if (!this.model.live) this.showText = !this.showText
  }

  @Builder
  private tool(name: string, value: number, icon: Resource) {
    Button({ type: ButtonType.Circle }) {
      Stack() {
        Image(icon).width(25).height(25)
          .fillColor(this.brush === value ? '#0067C7' : '#202124')
      }.width(36).height(36).borderRadius(18)
        .backgroundColor(this.brush === value ? '#DFECFD' : Color.Transparent)
    }.width(44).height(44).padding(0).backgroundColor(Color.Transparent)
      .accessibilityText(name + (this.brush === value ? '，已选择' : ''))
      .accessibilityDescription(value === 2 ? (this.hasTap ? '双击笔身切换橡皮' : '按 E 切换橡皮') : '')
      .onClick(() => this.selectTool(value))
  }

  @Builder
  private historyButton(back: boolean) {
    Button({ type: ButtonType.Circle }) {
      Image(back ? $r('app.media.tool_undo') : $r('app.media.tool_redo')).width(24).height(24)
    }.width(44).height(44).padding(0).backgroundColor(Color.Transparent)
      .enabled(back ? this.undoAvailable : this.redoAvailable)
      .opacity((back ? this.undoAvailable : this.redoAvailable) ? 1 : 0.3)
      .accessibilityText(back ? '撤销' : '重做')
      .onClick(() => this.undo(back))
  }

  @Builder
  private separation() {
    Divider().vertical(true).height(18).color('#D8DBE0')
      .margin({ left: this.narrow ? 4 : 12, right: this.narrow ? 4 : 12 })
  }

  @Builder
  private strokeWidth() {
    Row() {
      Row().width(24).height(this.weight * (this.brush === 1 ? 1.6 : 1))
        .borderRadius(10).backgroundColor(this.color).opacity(this.brush === 1 ? 0.45 : 1)
      Slider({ value: this.weight, min: 1, max: 12, step: 1 })
        .width(this.narrow ? 160 : 116).selectedColor('#0067C7')
        .accessibilityText('笔画粗细')
        .onChange((value: number) => {
          this.weight = value
          AppStorage.setOrCreate<number>('penWidth', value)
        })
    }.height(44).enabled(this.brush !== 2).opacity(this.brush === 2 ? 0.35 : 1)
  }

  @Builder
  private paletteButtons() {
    ForEach(this.palette, (value: string, index: number) => {
      Button({ type: ButtonType.Normal }) {
        Stack() {
          Row().width(22).height(22).borderRadius(11).backgroundColor(value)
          if (this.color === value && this.brush !== 2) {
            Row().width(11).height(11).borderRadius(6).backgroundColor(Color.White)
          }
        }
      }.width(this.narrow ? Math.max(24, Math.min(44, (this.toolbarWidth - 144) / 5)) : 44)
        .height(44).padding(0).borderRadius(22).backgroundColor(Color.Transparent)
        .accessibilityText(this.colorNames[index] + (this.color === value && this.brush !== 2 ? '，已选择' : ''))
        .onClick(() => {
          if (this.model.live) return
          if (this.brush === 2) this.selectTool(this.lastBrush)
          this.color = value
        })
    }, (value: string) => value)
  }

  build() {
    Column() {
      Row({ space: 4 }) {
        if (!this.narrow) {
          Text('手写笔记').fontSize(18).fontWeight(FontWeight.Medium).fontColor('#191B1E')
          Text(this.count + ' 笔').fontSize(13).fontColor('#6B7079').margin({ left: 8 })
        }
        Blank()
        if (this.compact) {
          this.historyButton(true)
          this.historyButton(false)
        }
        Text('仅手写笔').fontSize(14).fontColor('#35383E').maxLines(1)
        Toggle({ type: ToggleType.Switch, isOn: this.penOnly })
          .selectedColor('#0067C7').accessibilityText('仅手写笔')
          .onChange((on: boolean) => {
            this.penOnly = on
            AppStorage.setOrCreate<boolean>('penOnly', on)
          })
        if (this.model.reference) {
          Button({ type: ButtonType.Circle }) {
            Image($r('app.media.tool_reference')).width(22).height(22)
              .fillColor(this.showText ? '#0067C7' : '#202124')
          }.width(44).height(44).padding(0).backgroundColor(Color.Transparent)
            .accessibilityText(this.showText ? '收起原文' : '对照原文')
            .onClick(() => this.toggleText())
        }
        Button('完成', { type: ButtonType.Normal }).fontSize(16).fontWeight(FontWeight.Medium)
          .fontColor('#0067C7').height(44).padding({ left: 8, right: 8 })
          .backgroundColor(Color.Transparent).onClick(() => this.leave(false))
      }.width('100%').height(this.narrow ? 50 : 56).backgroundColor('#F5F6F8')
        .padding({ left: this.narrow ? 4 : 24, right: this.narrow ? 4 : 16 })
      Row() {
        if (!this.compact) {
          this.historyButton(true)
          this.historyButton(false)
          this.separation()
        }
        this.tool('钢笔', 0, $r('app.media.tool_nib'))
        this.tool('荧光笔', 1, $r('app.media.tool_marker'))
        this.tool('橡皮', 2, $r('app.media.tool_eraser'))
        this.separation()
        if (!this.narrow) {
          this.strokeWidth()
          this.separation()
        }
        this.paletteButtons()
      }.height(52).width('100%').justifyContent(FlexAlign.Center)
      if (this.narrow) {
        Row({ space: 18 }) {
          Text(this.count + ' 笔').fontSize(13).fontColor('#6B7079')
          this.strokeWidth()
        }.width('100%').height(44).justifyContent(FlexAlign.Center)
      }
      Divider().color('#E3E5E9')
      Flex({ direction: this.wide ? FlexDirection.Row : FlexDirection.Column, alignItems: ItemAlign.Stretch }) {
        if (this.showText) {
          Scroll() {
            Text(this.model.reference).fontSize(17).lineHeight(29).fontColor('#202124')
              .width('100%').padding({ left: 20, right: 20, top: 14, bottom: 18 })
          }.backgroundColor('#FAFBFC').scrollBar(BarState.Auto).align(Alignment.TopStart)
            .flexBasis(this.wide ? '29%' : '24%').flexShrink(0)
        }
        Stack() {
          Stack() {
            Canvas(this.paper).width('100%').height('100%').onReady(() => this.repaint())
            Canvas(this.active).width('100%').height('100%').onTouch((event:TouchEvent) => this.draw(event))
          }.width(this.widthVp).height(this.widthVp*0.6).backgroundColor('#FFFFFF').borderRadius(3).clip(true)
        }.flexGrow(1).flexBasis(0).backgroundColor('#F1F2F4')
          .onAreaChange((_: Area,area: Area) => {
            const next = Math.max(1,Math.min(Number(area.width)-28,(Number(area.height)-28)/0.6))
            if (this.model.live && this.widthVp !== next) this.complete()
            this.widthVp = next
          })
      }.width('100%').layoutWeight(1)
    }.width('100%').height('100%').backgroundColor('#FFFFFF')
      .onAreaChange((_: Area, area: Area) => {
        this.toolbarWidth = Number(area.width)
        this.wide = this.toolbarWidth >= 900 && this.toolbarWidth >= Number(area.height)
        this.compact = this.toolbarWidth < 700
        this.narrow = this.toolbarWidth < 560
      })
      .focusable(true).defaultFocus(true).id('ink-board')
      .onAppear(() => { setTimeout(() => focusControl.requestFocus('ink-board'), 50) })
      .onKeyEvent((event: KeyEvent) => this.handleBoardKey(event))
  }
}

import { UIAbility } from '@kit.AbilityKit'
import { window } from '@kit.ArkUI'
import { webview } from '@kit.ArkWeb'

export default class EntryAbility extends UIAbility {
  onCreate(): void {
    webview.WebviewController.initializeWebEngine()
  }

  onWindowStageCreate(stage: window.WindowStage): void {
    this.showReader(stage).catch(() => console.error('墨屿无法创建本地阅读窗口'))
  }

  private async showReader(stage: window.WindowStage): Promise<void> {
    try {
      const main = await stage.getMainWindow()
      await main.setWindowLayoutFullScreen(false)
    } catch (_) {
      console.warn('当前窗口使用系统默认布局')
    }
    try {
      await stage.loadContent('pages/Index')
    } catch (_) {
      throw new Error('Failed to load Index')
    }
  }
}

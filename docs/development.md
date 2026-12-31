# 开发与验证

在项目目录运行 `npm ci` 安装锁定版本的依赖，安装脚本会复制 PDF.js 资源和内置字体。先执行 `npm run build`，再在两个终端分别运行 `npm start` 和 `npm run dev`。前者运行 Node 服务，后者启动 Vite 并将 `/api` 转发到 4173 端口。生产服务可通过 `PORT` 指定端口，通过 `READER_DATA_DIR` 指定同步数据库目录。

| 命令 | 用途 |
| --- | --- |
| `npm run build` | TypeScript 检查并重新生成 `dist/`，更新后刷新服务页面 |
| `node tests/apple-install.mjs latice-iPhone-iPad-PWA.zip` | 在 WebKit 中验证打包后的离线应用、首笔、字体及 PDF 辅助文件，附加旧版 ZIP 可查升级 |
| `node tests/install-windows.mjs msi` | 构建 MSI 后提取管理映像、逐文件核验并启动内置服务。将 msi 改为 portable 可验证免安装包 |
| `npm run test:notebook` | 构建后验证富文本预览、清单、图片草稿、并发冲突、笔记关联、批量整理、回收和导出 |
| `npm run test:workflows` | 构建后测试对照阅读、随读笔记、跳转、正文导出、PDF 批注及书库迁移 |
| `npm test` | 运行文档解析、工具权限、笔迹、备份和同步服务测试 |
| `node tests/reader.mjs` | 对已启动的服务运行桌面阅读流程测试，使用模拟 AI 响应 |
| `node tests/mobile.mjs` | 模拟手机屏幕和触控操作。浏览器测试默认访问 4173，可设置 `READER_URL` |
| `node tests/agent.mjs` | 模拟 DeepSeek 测试主动查书、追问、草稿确认、排版、引用、权限与停止 |
| `npm run test:motion` | 在 WebKit 和 Chromium 检查启动与开书动效、点击跳过、减少动态效果及笔记快捷入口 |
| `npm run test:features` | 构建后验证书库整理、跨书检索、阅读记录、表格和开放文档、模拟朗读、笔记复习、模拟 AI 对话和模板 |
| `npm run package:android` | 在 Windows、JDK 17 和 WSL Ubuntu 24.04 环境打包 APK，签名并用包内离线资源运行手机交互测试 |
| `npm run package:apple` | 编译内置阅读页面，运行原生接口的 WebKit 测试并生成 Xcode 工程、Swift Playground 工程两个 ZIP。Apple SDK 编译须在 Apple 环境另测 |
| `node tests/harmony-install.mjs` | Windows 上检查华为安装助手和解包后的工程，使用模拟设备 |
| `npm run test:apple` | 安装 Playwright WebKit 后检查 iPhone 安全区、分屏、键盘、PDF、手写与 Mac 快捷键 |
| `npm run package:mac` | 从构建好的 dist 打包 macOS 启动脚本和本机阅读服务 |
| `node tests/notes.mjs` | 用浏览器模拟笔输入，测试压力、橡皮、撤销、草稿、快捷键和图文导出 |
| `node tests/devices.mjs` | 两套独立存储间的笔记备份迁移、手写恢复、去重与本地离线重开 |

## 验证边界

已在 Windows Edge 验证阅读流程，并用本机 Word 和 PowerPoint 另存的 DOC、PPT 样本核对了文字读取。手机、平板和触控笔采用 Edge 模拟，尚未在鸿蒙真机或 M-Pencil 上验证。同步已验证基础接口、持久化和冲突处理，尚未完成真实手机与电脑之间的网络联调。DeepSeek 使用模拟响应，已核对接口预检响应，未使用真实密钥调用或产生模型费用。


## Android 回归测试

执行 `npm run build:android` 后，可用 `npm run test:android:assets` 在浏览器中检查打包资源，无需签名。Windows 使用 Microsoft Edge，其他平台需安装 Playwright Chromium。指定签名 APK 后还会检查应用内页面的加载约束。

```sh
node tests/android.mjs --apk latice-Android.apk --long-chapter
node tests/android.mjs --apk latice-Android.apk --first-page
node tests/android.mjs --apk latice-Android.apk --home-actions
node tests/android.mjs --apk latice-Android.apk --sharing
node tests/android.mjs --apk latice-Android.apk --reading-menu
node tests/android.mjs --apk latice-Android.apk --imports
node tests/android.mjs --apk latice-Android.apk --pdf-ink
node tests/android.mjs --apk latice-Android.apk --margin-ink
node tests/android.mjs --apk latice-Android.apk --keyboard
node tests/motion-android.mjs --apk latice-Android.apk
node tests/motion-android.mjs --apk latice-Android.apk --first-open --slow-cpu
node tests/motion-android.mjs --apk latice-Android.apk --gestures --slow-cpu
node tests/polish-android.mjs --apk latice-Android.apk --from previous.apk --stress
node tests/ink-refresh.mjs
```

将 `previous.apk` 换成上一版安装包的路径。升级回归在同一浏览器存储空间中依次运行两版应用，检查原有书籍、阅读进度和笔记。冷启动和开书脚本记录的是网页内容的绘制时间，Android 系统窗口、输入法、触控笔硬件和系统分享菜单需要单独验证。

### Android 系统交互检查

1. 安装签名一致的新版，保留旧版应用数据。打开一次应用，返回桌面并长按图标，检查「继续阅读」「随手记」「手写」三个入口。更换界面语言后再次查看桌面菜单。
2. 从桌面打开随手记，不点击编辑框，直接输入。切到另一应用分享一段文字给 latice，确认原稿还在。保存原稿后确认预览，返回一次取消，不应产生额外笔记。重新分享并保存，检查正文、换行和生僻字。
3. 长按正文选字。系统拖动手柄应保留，选区上只出现一条操作栏。点「…」中的分享图标，核对系统预览，再按返回。回到笔记编辑器长按文字，系统剪切和复制菜单应能打开。
4. 从桌面进入手写，确认没有自动弹出键盘。返回内嵌画布后，底栏应与画布分开。用支持侧键的笔在 PDF 上分别验证整笔擦和局部擦，切换到后台再返回，确认抬笔后没有新增连线。

## 可选构建工具

- 安装 Android 版时请保留原签名。首次打包需要联网下载工具。具体环境及注意事项见 [Android 说明](../android/README.md)。
- Windows 安装包需要 WiX 3.14.1、指定版本的 Node.js x64 运行时和对应的许可文件。可用 `WIX_BIN`、`NODE_EXE`、`NODE_LICENSE` 指定路径，版本校验见 [Windows 脚本](../scripts/package-windows.mjs)。
- macOS 双架构安装版需要 Go 工具链及两种架构的 Node.js 运行时，准备方法见 [Mac 脚本](../scripts/package-mac-app.mjs)。普通浏览器阅读不依赖上述安装器工具。
- 内置书籍、字典和字体的构建输入随仓库提供。仅在重新整理底本或切分字体时才需要上游原始数据，存放位置见[资源说明](resources.md)和对应脚本。

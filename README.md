# latice

一款以本地阅读和原页笔记为主的多端阅读器。导入的书保存在设备上，离线也能读书、查字、做笔记。跨设备同步和 AI 阅读助手按需开启。

**[使用指南](docs/guide.md)** · [安卓手机](android/README.md) · [iPhone 和 iPad](apple/README.md) · [鸿蒙平板](harmony/README.md) · [开发与测试](docs/development.md)

## 阅读和笔记

- **阅读**　支持 EPUB、PDF、TXT、Word、PowerPoint、Markdown、漫画等格式。可以调整排版、背景、翻页方向和动效。复杂文档的显示范围见[格式说明](docs/guide.md#文件支持范围)。
- **笔记**　支持原文批注、书签、触控笔、键盘速记、图文笔记和独立画板。Android 版支持按文字位置保存笔迹，导出 Word、PDF 或 Markdown。
- **查阅**　Android 版提供离线汉字、词义和读音查询，可将生词和例句记到笔记里。扫描版 PDF 可以离线识别并校订。
- **同步**　Android 版可连接 WebDAV，从另一台设备接着读。浏览器版可使用电脑上的进度服务。新设备需要有同一本书或先迁移书库。
- **AI 阅读助手**　支持配置兼容的模型服务，查询书中内容、对读多本书或按需检索网页。使用前请确认内容范围，联网服务可能产生费用。
- **[界面语言](docs/guide.md#界面语言)**　默认跟随系统，支持简体中文、繁体中文、日语、韩语、英语、法语、德语、西班牙语和俄语。Android 版在「我的 → 界面语言」切换，其他版本在「外观主题 → 界面语言」切换。浏览器按偏好顺序选用首个支持的语言，均不匹配时使用英语。

## 从源码运行

需要 Node.js 24.18.0 或更高版本及 npm。在项目根目录运行以下命令。

```sh
npm ci
npm run build
npm start
```

打开 [localhost:4173](http://localhost:4173/)。服务默认监听所有网络接口，请在可信网络使用。首次安装会根据锁文件下载依赖并生成字体和 PDF 资源。日常构建无需重新制作示例书或字典。

要开发界面，保留服务窗口，在另一个终端运行 `npm run dev`，使用 Vite 输出的地址。不同浏览器、端口和地址的本地书库相互独立。

## 构建 Android 版

```sh
npm run build:android
npm run test:android:assets
```

上面两条命令构建和检查手机端阅读页面。要生成可安装的 APK，请在 Windows 上准备 JDK 17、WSL Ubuntu 24.04 和 Microsoft Edge，执行 `npm run package:android`。输出文件为 `latice-Android.apk`。首次打包会在当前 Windows 用户的本地目录创建签名，新签名无法直接覆盖其他签名安装的版本。

## 目录

| 路径 | 用途 |
| --- | --- |
| [src](src) | 阅读界面、格式解析、笔记、模型接入与同步 |
| [android](android)、[apple](apple)、[harmony](harmony) | 各平台工程及安装说明 |
| [server](server) | 本地页面服务与阅读进度接口 |
| [assets](assets)、[public](public) | 字体分片、示例书、离线字典、图标与插画 |
| [scripts](scripts)、[tests](tests) | 资源生成、打包和自动化测试 |

## 开发与发布

`npm test` 运行单元测试和进度接口测试。各平台构建要求及交互测试见[开发与验证](docs/development.md)。

仓库只保存源码、构建所需的资源和文档。请将安装包和签名单独保管，发布前检查是否混入本地文件。卸载、换设备或清理站点数据前，请先导出重要书籍和笔记。

字体、示例书、词典和其他第三方内容的来源及授权见[资源说明](docs/resources.md)。

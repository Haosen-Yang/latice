# macOS 安装版打包

在仓库根目录运行。需要 Node.js 24.18、Go 1.27.5、tar、curl、项目依赖，以及 Playwright 的 Chromium（Windows 使用 Edge）和 WebKit。

```sh
npm run build
node scripts/package-mac-app.mjs
node scripts/mac-app/verify.mjs
```

打包器交叉编译两个 Finder 启动器，再合成 Universal 2 Mach-O 文件。第一个版本在 Windows 上使用官方 Go 1.27.5 工具链。可使用 PATH 中的 Go，Windows 也可把官方下载的 go 目录放在 .verify/mac-app 内。脚本从 [Node.js 24.18.0 官网目录](https://nodejs.org/dist/v24.18.0/) 获取 Apple 芯片与 Intel 平台的运行时归档，并比对 [官方校验清单](https://nodejs.org/dist/v24.18.0/SHASUMS256.txt) 中的固定值。两个运行时的最低系统版本取自 Mach-O 的 LC_BUILD_VERSION。运行时代码没有重新签名。

ZIP 内的 latice.app 采用 [Apple 应用包结构](https://developer.apple.com/library/archive/documentation/CoreFoundation/Conceptual/CFBundles/BundleTypes/BundleTypes.html)。应用内所有文件的读写权限、执行位和字节内容由打包器在回读时逐项核验。verify.mjs 会读取 ZIP 里的 Mach-O 架构表，解出阅读服务和网页资源，检查端口与旧版冲突处理，并用当前操作系统的 Node 和 WebKit 测试笔记录入、保存与恢复。

此流程未执行 Developer ID 签名或公证。发布前还需要在实际 Mac 上验证 Finder、系统控制对话框、退出服务、开关局域网和 Safari 数据保留。

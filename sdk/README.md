# 开发工作台扩展开发套件（SDK）

此目录和发布的 SDK 压缩包均可独立使用。Windows 开发电脑安装工作台并解压 SDK 后，即可用工作台自带的 Node.js 运行时创建和打包扩展，全程可断开公网。

## 在主工程之外创建扩展

在 PowerShell 中进入解压后的 SDK 目录，将第一行改为本机已安装的工作台可执行文件路径。如果只看到桌面快捷方式，可在其属性的“目标”中找到完整路径。

```powershell
$workbenchExe = "C:\Apps\Dev Workbench\Dev Workbench.exe"
.\workbench-sdk.cmd $workbenchExe create ..\team-tool team-tool
.\workbench-sdk.cmd $workbenchExe pack ..\team-tool ..\team-tool-1.0.0.zip
```

启动器仅在本次调用中让 Electron 以 Node.js 模式运行。已有 Node.js 22 长期支持版（LTS）或更新版本的开发电脑，也可以直接运行以下命令。

```powershell
node cli.cjs create ../team-tool team-tool
node cli.cjs pack ../team-tool ../team-tool-1.0.0.zip
```

在工作台的扩展管理页面选择生成的 ZIP。打开对应抽屉入口，在文本框输入内容并点击“统计”。模板页面调用包内的后台工作进程统计文本，并保存上一次输入。修改模板中的名称、页面、样式和业务代码即可开发自己的工具。

本地调试时递增 `extension.json` 的版本号，重新运行 `pack` 并安装新包。在工作台菜单“开发 → 开发者工具”中可以查看页面和控制台。停用或升级调试版前先保存正在编辑的内容。

## 扩展文件

- `extension.json` 是版本清单（Manifest）。`id` 使用稳定的小写字母、数字和连字符，首字符使用字母或数字。升级时保留相同的标识，`version` 遵循语义化版本（Semantic Versioning）。`apiVersion` 当前为 1。
- `ui` 指向本包中的 HTML 页面，`backend` 可选，指向导出 `{ run }` 的 CommonJS 文件。两个路径都从包根目录开始，用正斜杠分隔。清单使用 UTF-8 编码，可带字节顺序标记（BOM）。
- 页面通过外部脚本先加载包根的 `workbench.js`，再加载自己的 JavaScript。如果页面位于子目录，应调整桥接脚本的相对路径。桥接脚本由打包命令自动加入。
- 打包目录只放准备分发的运行文件。打包器跳过隐藏文件、常见测试及开发依赖目录、类型声明和说明文档。使用额外框架时，先在内网构建并将运行依赖打入发布目录，再以该目录运行 `pack`。模板中的静态 JavaScript 可直接打包。
- 后台使用 CommonJS 与 Node.js 内置模块。通过 `ctx` 上的方法访问工作台设置和任务进度，页面与后台共用按扩展标识划分的设置。设置值应为 JSON，账号密码请接入内网认证系统。

## 页面接口

| 调用 | 行为 |
|---|---|
| `workbench.invoke(command, input?)` | 异步调用本扩展后台的 `run(command, input, ctx)`，得到结果或异常。 |
| `workbench.getSetting(key)`、`workbench.setSetting(key, value)` | 读取、写入扩展自己的设置。 |
| `workbench.chooseDirectory()` | 打开系统目录选择器；用户取消时返回 `null`。 |
| `workbench.copyText(text)` | 将文本写入系统剪贴板。 |
| `workbench.openTool(id, input?)` | 打开另一个已启用的工具，传递可选的输入。 |
| `workbench.onOpen(callback)` | 订阅打开事件；注册时可收到最近一次打开参数。返回取消订阅函数。 |
| `workbench.onProgress(callback)` | 订阅当前扩展后台报告的进度文本。返回取消订阅函数。 |

后台实现可调用 `await ctx.getSetting(key)`、`await ctx.setSetting(key, value)` 和 `ctx.progress(message)`。页面调用可参照 `workbench.d.ts` 中的类型声明。扩展页面在工作台内运行，通过桥接脚本与宿主通信。桥接脚本只向工作台来源（Origin）`workbench://app` 发送消息，并同时检查收到消息的来源与父窗口。页面动作使用普通按钮的点击事件；页面沙箱限制原生表单提交。

## 交付 SDK

```powershell
.\workbench-sdk.cmd $workbenchExe bundle ..\workbench-sdk-v1.zip
```

将生成的 SDK 和工作台安装包一并带入内网。终端使用者安装扩展只需要工作台和扩展包。

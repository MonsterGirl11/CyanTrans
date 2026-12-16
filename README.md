# 青译 CyanTrans（Alpha 预览版）
> **版本：v0.1.0-alpha.1**  
> 面向 Windows 的本地实时字幕、划词与文本/图片翻译工具。
## 项目介绍
青译（CyanTrans）是一款运行在 Windows 桌面的翻译与字幕应用。应用将本地量化大语言模型封装为「Cyan 智能引擎」，并集成语音识别、OCR、划词翻译与悬浮字幕，所有 AI 推理默认在本机完成，不主动上传用户文本。
当前版本为 **Alpha 预览版**，适合提前体验界面、文本翻译与图片翻译；语音字幕与划词功能仍在持续修复跨机器兼容性。
## 核心功能
- **实时语音字幕**：捕获麦克风或系统声音，使用本地 Whisper（whisper.cpp 原生绑定）识别并由 Cyan 翻译，以悬浮字幕展示。
- **文本翻译面板**：支持流式打字机输出、`Ctrl+Enter` 快捷翻译与翻译风格切换（严谨直译 / 口语自然 / 二次元）。
- **划词翻译**：选中文本后弹出极简气泡显示译文（Alpha 兼容性修复中）。
- **全局截图 OCR**：按 `Ctrl+Alt+A` 框选屏幕区域，自动提取文字并生成翻译与 AI 摘要。
- **图片识别面板**：支持选择或粘贴图片，提供原文/译文段落对照、打字机动画、Word 导出与重新识别。
- **沉浸观影模式**：仅保留双语字幕条，支持鼠标穿透、拖动贴边与自动隐藏。
- **移动端局域网联动**：手机扫码后可作为无线麦克风使用，电脑识别出的字幕实时投屏到手机浏览器。
- **Cyan 私教**：提供高情商回复建议、翻译历史周报与 CSV / Anki 生词本导出。
- **本地优先与隐私**：模型与历史记录保存在用户目录；支持 WebDAV 配置同步与 GitHub Releases 更新检查。
- **功能矩阵与快捷入口**：主控制台提供划词、截图、观影、私教四张功能卡片与文本/图片快捷按钮。
## 本地模型下载说明
安装包**不包含**任何大模型权重，首次使用需在应用内下载：
1. 打开主控制台，点击「开始翻译」或「下载 / 导入 Cyan 核心组件」。
2. 在「Cyan 智能体核心组件」弹窗中选择模型档位：
   - **极速版**：约 410 MB，推荐，适合日常翻译。
   - **深度版**：约 1.1 GB，适合长句与上下文翻译。
   - 默认下载源为 `hf-mirror.com` 国内镜像，备选 ModelScope 与 Hugging Face。
3. 在同一个弹窗的 **SPEECH CORE · WHISPER** 区域下载「语音核心（约 75 MB）」，用于本地实时字幕。
4. 也可以使用「从本地导入核心组件」离线导入：
   - 支持 `.gguf` 文件；
   - 支持下载完成但未改名的 `.part` 文件（会自动校验大小与 SHA-256）。
模型保存位置（用户目录，不随安装包分发）：
```text
%LOCALAPPDATA%\CyanTrans\models\agent\
%LOCALAPPDATA%\CyanTrans\local-data\models\whisper\
```
如模型缺失，应用会进入文本/图片轻量模式并弹出下载引导，不会影响基本使用。
## 系统要求
- 操作系统：Windows 10 / 11 x64
- 运行环境：安装包已内置 Electron、Node 原生模块与本地引擎，无需额外安装 Python 或 Node.js
- 硬件建议：4 GB 以上内存；使用本地语音字幕时建议 8 GB 以上内存
## 安装与运行
### 使用安装包
1. 下载 `release/CyanTrans-Setup-0.1.0-alpha.1.exe`。
2. 双击运行安装程序，按提示完成安装。
3. 安装完成后桌面与开始菜单会出现「青译 CyanTrans」快捷方式。
4. 首次启动按引导下载 Cyan 核心组件与语音核心。
### 从源码运行
```bash
npm install
npm start
```
### 构建安装包
```bash
npm run check     # JavaScript 语法检查
npm test          # 运行单元测试
npm run dist:win  # 生成 Windows NSIS 安装包
```
> 构建前需确保 `bin/local-worker/` 中已准备好 PyInstaller 本地引擎。
## 项目结构
```text
fuyi/
├─ src/
│  ├─ main/          # 主进程、IPC、本地引擎与模型管理
│  ├─ preload/       # 预加载脚本与 IPC 安全桥接
│  └─ renderer/      # 主控制台、悬浮层、划词气泡、截图界面
├─ tests/            # 单元测试
├─ scripts/          # 启动、检查与本地引擎脚本
├─ bin/              # 本地引擎与启动包装脚本
├─ assets/           # 图标与静态资源
├─ package.json      # 版本与应用打包配置
├─ README.md         # 项目说明
├─ RELEASE_NOTES.md  # 发布说明
├─ GITHUB_RELEASE.md # GitHub 发布步骤
└─ LICENSE           # MIT 许可证
```
## 已知问题
- Alpha 阶段存在跨机器环境差异，部分电脑首次加载本地语音组件较慢。
- 语音字幕与划词翻译在不同应用上的兼容性仍在修复，个别程序可能无法捕获系统声音或选中文本。
- 仅提供 Windows x64 安装包，暂不支持 macOS / Linux。
- 安装包未进行代码签名，Windows SmartScreen 可能提示「未知发布者」，请选择「仍要运行」。
- 应用启动时会静默检查 GitHub Releases 更新，断网时会自动跳过。
- 本地模型为第三方开源量化模型，翻译质量受模型档位与语言方向影响。
- 历史记录功能仍在验证中，数据格式可能随版本调整。
## 反馈
- GitHub Issues：<https://github.com/CyanTrans/CyanTrans/issues>
- 应用内入口：「关于与更新 → 反馈问题（GitHub Issues）」
- 提交问题时建议附上 `%LOCALAPPDATA%\CyanTrans\logs\main.log` 日志文件。
## 免责声明
本软件内置的 Cyan 智能引擎基于开源社区的大语言模型进行本地封装与二次定制，软件本身不包含大模型权重文件，模型由用户主动下载或导入。AI 翻译结果仅供参考，请勿用于严谨的法律或医疗场景。使用本软件产生的任何结果由使用者自行承担。
## 许可证
本项目采用 [MIT License](LICENSE) 开源许可。

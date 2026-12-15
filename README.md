青译 CyanTrans（Alpha 预览版）
v0.1.0-alpha.1 · 桌面端实时字幕与本地翻译工具（Windows x64）

青译（CyanTrans）是一款面向 Windows 的桌面翻译与字幕应用：把本地量化大模型封装为「Cyan 智能引擎」，提供实时字幕、划词翻译、图片 OCR、截图翻译与观影模式等能力。所有 AI 推理默认在本机完成，不主动上传用户文本。

⚠️ 当前为 Alpha 预览版，跨机器环境与部分交互仍在修复。优先体验 UI、文本翻译与图片翻译；语音字幕与划词功能的兼容性仍在持续打磨。

核心功能
实时语音字幕：麦克风 / 系统声音捕获，本地 Whisper（whisper.cpp 原生绑定）识别 + Cyan 翻译，悬浮字幕显示。
文本翻译面板：流式打字机输出、快捷键 Ctrl+Enter、翻译风格（严谨 / 自然 / 二次元）。
划词翻译：选中文本弹出气泡翻译（Alpha 兼容性修复中）。
全局截图 OCR：Ctrl+Alt+A 框选，OCR 提取 + Cyan 翻译 + AI 摘要，左右分栏对照阅读。
图片识别面板：粘贴/选择图片，段落对照翻译、Word 导出、重新识别。
沉浸观影模式：仅保留双语字幕，鼠标穿透、可拖动贴边。
移动端联动：手机扫码当无线麦克风，字幕实时投屏到手机浏览器。
Cyan 私教：高情商回复建议、翻译历史周报、CSV/Anki 生词导出。
本地优先：模型、历史记录均保存在用户目录；支持 WebDAV 配置同步与自动更新检查。
本地模型下载说明
安装包不包含任何大模型权重。首次使用需在应用内下载：

打开主控制台，点击「开始翻译」或「下载 / 导入 Cyan 核心组件」。
在「Cyan 智能体核心组件」弹窗中选择档位：
极速版（约 410MB，推荐）
深度版（约 1.1GB）
默认下载源：hf-mirror.com（国内镜像），备选 ModelScope / Hugging Face。
在同一弹窗的 SPEECH CORE · WHISPER 区域下载「语音核心（约 75MB）」ggml-tiny.bin，用于本地实时字幕。
也支持「从本地导入核心组件」：接受 .gguf，或下载完成但未改名的 .part 文件（会校验大小与 SHA-256）。
模型存放位置（用户目录，不随安装包分发）：

代码块


%LOCALAPPDATA%\CyanTrans\models\agent\        # Cyan 智能引擎（GGUF）
%LOCALAPPDATA%\CyanTrans\local-data\models\whisper\  # 语音核心（ggml-tiny.bin）
如无本地模型，应用会进入「文本/图片轻量模式」并给出下载引导，不会阻塞启动。

安装与构建
系统要求：Windows 10/11 x64
安装包：release/CyanTrans-Setup-0.1.0-alpha.1.exe
开发运行：
bash


npm install
npm start
测试与构建：
bash


npm test          # 单元测试
npm run check     # 语法检查
npm run dist:win  # 生成 NSIS 安装包（需要本地已准备 bin/local-worker）
已知问题（Alpha）
部分机器环境差异可能导致本地语音组件首次加载较慢；缺失组件时会自动降级为文本模式并给出修复引导。
划词翻译与语音字幕的兼容性仍在修复，个别应用可能无法捕获选中文本或系统声音。
仅支持 Windows x64；安装包未做代码签名，SmartScreen 可能提示「未知发布者」，请选择「仍要运行」。
首次启动自动检查 GitHub Releases 更新；未连网时会静默跳过。
历史记录功能仍处于验证阶段，可能有数据格式调整。
本地模型为第三方开源量化模型，识别/翻译质量受模型档位与文本语言影响。
反馈
GitHub Issues：https://github.com/CyanTrans/CyanTrans/issues
反馈入口也位于应用内「关于与更新 → 反馈问题（GitHub Issues）」。
免责声明
本软件内置的 Cyan 智能引擎基于开源社区的大语言模型进行本地封装与二次定制，软件本身不包含大模型权重文件，模型由用户主动下载或导入。AI 翻译结果仅供参考，请勿用于严谨的法律或医疗场景。使用本软件产生的任何后果由使用者自行承担。

许可证
MIT License

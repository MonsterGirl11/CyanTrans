# GitHub Alpha 发布操作指南（v0.1.0-alpha.1）

## 一、可上传到 GitHub Releases 的文件

| 文件 | 说明 | 大小 |
|---|---|---|
| `release/CyanTrans-Setup-0.1.0-alpha.1.exe` | Windows x64 NSIS 安装包（不含模型权重） | 197,747,563 字节（约 188.59 MB） |
| `release/CyanTrans-Setup-0.1.0-alpha.1.exe.blockmap` | electron-builder 增量更新元数据（可选） | 约 204 KB |
| `release/CyanTrans-Setup-0.1.0-alpha.1.exe.sha256` | 安装包校验值 | 约 100 B |

SHA-256：

```text
0057ea505c0c824946cf81ed229d44364fc62c570b84825e5b6fb82c65170b4f
```

说明：
- 安装包内 **不含** `*.gguf` / Whisper 模型权重（有效载荷内 GGUF 数量：0）。
- 已内置 PyInstaller 本地引擎（`resources/bin/local-worker/local-worker.exe` + `_internal/`）。
- 已内置 whisper.cpp 原生绑定（`app.asar.unpacked/node_modules/@fugood/node-whisper-win32-x64/index.node`）。
- 模型由首次启动后的下载引导获取（`hf-mirror.com` 镜像），或通过「从本地导入核心组件」导入。

## 二、准备仓库（首次）

```powershell
cd <项目目录>   # 例如 D:\Projects\CyanTrans
git init
git add .gitignore README.md LICENSE RELEASE_NOTES.md GITHUB_RELEASE.md package.json package-lock.json
git add src assets scripts tests bin/cyantrans.ps1 bin/cyantrans.cmd
git status --short
```

注意：
- `node_modules/`、`release/`（安装包通过 Releases 上传，不提交 git）、`local-data/`、`models/`、`*.gguf`、`*.part`、`.env*`、`logs/`、`.tmp-*/` 已在 `.gitignore` 中排除。
- `bin/local-worker/` 为本地构建的 PyInstaller 引擎，被 `.gitignore` 排除，不提交源码仓库；构建安装包前需在本地存在。
- `.npmrc` 仅包含 `registry=https://registry.npmmirror.com`，可按需提交或忽略。

## 三、创建提交与标签

```powershell
git add -A
git commit -m "release: CyanTrans v0.1.0-alpha.1 (Alpha preview)"
git branch -M main
git tag -a v0.1.0-alpha.1 -m "CyanTrans v0.1.0-alpha.1 Alpha preview"
git remote add origin https://github.com/CyanTrans/CyanTrans.git
git push -u origin main
git push origin v0.1.0-alpha.1
```

## 四、创建 GitHub Release（网页方式）

1. 打开 `https://github.com/CyanTrans/CyanTrans/releases/new`。
2. Tag：选择 `v0.1.0-alpha.1`；Release title：`CyanTrans v0.1.0-alpha.1 · Alpha 预览版`。
3. 勾选 **Set as a pre-release**。
4. Release notes：粘贴 `RELEASE_NOTES.md` 全文。
5. 附件上传：
   - `CyanTrans-Setup-0.1.0-alpha.1.exe`
   - `CyanTrans-Setup-0.1.0-alpha.1.exe.blockmap`
   - `CyanTrans-Setup-0.1.0-alpha.1.exe.sha256`
6. 点击 **Publish release**。

## 五、创建 GitHub Release（GitHub CLI 方式）

```powershell
gh release create v0.1.0-alpha.1 ``
  "release/CyanTrans-Setup-0.1.0-alpha.1.exe" ``
  "release/CyanTrans-Setup-0.1.0-alpha.1.exe.blockmap" ``
  "release/CyanTrans-Setup-0.1.0-alpha.1.exe.sha256" ``
  --title "CyanTrans v0.1.0-alpha.1 · Alpha 预览版" ``
  --notes-file RELEASE_NOTES.md ``
  --prerelease
```

## 六、发布前检查清单

- [x] `package.json` 版本：`0.1.0-alpha.1`，应用关于页显示「青译 CyanTrans Alpha 预览版」。
- [x] README 包含项目介绍、核心功能、本地模型下载说明、已知问题、免责声明、MIT License。
- [x] RELEASE_NOTES.md 明确 Alpha 预览说明与已知问题。
- [x] LICENSE（MIT）与关于页 GitHub Issues 反馈入口已添加。
- [x] 所有 IPC 调用在 preload 中统一捕获并清洗错误，前端不显示 `Error invoking remote method` / 堆栈 / 红字弹窗。
- [x] 模型缺失时 preflight 拦截并弹出下载引导。
- [x] `.gitignore` 已覆盖 node_modules / release / models / .env / 日志 / 临时备份。
- [x] 仓库敏感扫描：无个人绝对路径、无 API Key。
- [x] 安装包内无 `.gguf` / Whisper 模型权重。

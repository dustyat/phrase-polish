# Phrase Polish — Google Translate 职场英语地道润色插件

[![Chrome Web Store](https://img.shields.io/badge/Chrome_Web_Store-v1.0.0_Published-1a73e8?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/dapenmembcidbbenkeofcgkibpjcgiho)

> **Chrome 应用商店直装链接**：[前往 Chrome Web Store 一键安装 Phrase Polish ↗](https://chromewebstore.google.com/detail/dapenmembcidbbenkeofcgkibpjcgiho)

当你在 `translate.google.com` 粘贴或输入准备发给同事的英文草稿核对中文意思时，**Phrase Polish** 会在翻译框正下方自动生成**「职场英语地道表达润色」**卡片，一步完成**语义核对 + 语法/Chinglish 诊断 + 分场景改写 + 错题沉淀**。

---

## 核心特性

1. **双引擎智能驱动（云端 Hydrogen + 本地 Gemini Nano）**
   - **主力推荐：Gemini API (`gemini-4-hydrogen`)**：与 Chrome 侧边栏内置的 `Hydrogen` 模型同款，使用 [Google AI Studio](https://aistudio.google.com/apikey) 免费 API Key 即可满足个人日常沟通需求，精准识别工程/职场缩写（如区分亚洲制造业常用词 `NG` 与欧美通用的 `fails`）。
   - **本地兜底：Chrome 内置 Gemini Nano (`LanguageModel` API)**：无需 API Key、离线可用，当未填 Key 或网络波动时自动兜底。
2. **无缝内嵌 Google Translate 页面**
   - 采用隔离的 Shadow DOM 渲染，自动跟随 Google Translate 浅色/深色主题切换。
   - **三场景并行输出**：`简明日常沟通 (Teams / Slack)`、`地道专业表达`、`正式邮件沟通 (Email)`。
   - **⇄ 回填核对中文**：点击任意推荐改写句的「回填核对中文」，自动填入左侧 Google Translate 输入框实时查看右侧中文翻译是否完全符合本意，并支持一键「↩ 恢复我的原句」。
3. **「原句 vs 地道表达」错题收藏本（Phrasebook）**
   - 在润色卡片中一键将高频易错句收入错题本。
   - 点击浏览器右上角插件图标即可**搜索历史记录**、开启**「遮挡自测」模式**回忆改写并打卡复习次数，或**一键导出 Markdown 笔记**定期复盘。

---

## 30 秒安装与启用指南

1. 打开 Chrome 浏览器，在地址栏输入 `chrome://extensions/` 并回车。
2. 打开右上角的 **「开发者模式」(Developer mode)** 开关。
3. 点击左上角 **「加载已解压的扩展程序」(Load unpacked)**，选择本项目文件夹 `d:\Antigravity\phrase-polish`。
4. 打开 [Google Translate](https://translate.google.com/?sl=en&tl=zh-CN)，粘贴一句英文草稿（例如：`if MAT2 NG, how many times could be retest?`）。
5. 首次使用时，直接在下方自动弹出的卡片中粘贴你的免费 [Google AI Studio API Key](https://aistudio.google.com/apikey) 点击**「保存并立即润色」**即可开始使用！

### 可选：开启 Chrome 本地离线 Gemini Nano 模型
若希望在不联网或免 Key 状态下使用本地小模型兜底：
1. 在 Chrome 138+ 地址栏访问 `chrome://flags/#optimization-guide-on-device-model`，设为 **Enabled BypassPerfRequirement**。
2. 访问 `chrome://flags/#prompt-api-for-gemini-nano`，设为 **Enabled** 并重启浏览器等待组件下载完成。

---

## 目录结构

- `manifest.json` — Manifest V3 配置文件（最小化权限：仅限 `storage`、`translate.google.com` 与 Gemini API 域名）
- `service-worker.js` — 双引擎润色调度、会话级秒开缓存与本地错题本存储服务
- `content/translate-card.js` — Google Translate 输入监听与隔离式 Shadow DOM 润色卡片组件
- `popup/` — 插件弹窗（错题收藏本检索、遮挡自测、导出 Markdown 与双引擎语境设置）
- `icons/` — `16×16`、`48×48`、`128×128` 扩展图标
- `CHROMEWEBSTORE.md` — Chrome Web Store 商店文案、权限理由与隐私披露单一事实源
- `docs/privacy.html` — 托管于 GitHub Pages 的公开隐私政策页面
- `scripts/` — 纯净 ZIP 打包器、Chrome Web Store API v2 自动发布与一键 OAuth 密钥配置向导

---

## 自动化发布流水线（GitHub + Chrome Web Store API v2）

### 首次上架（仅需手动操作一次，约 2 分钟）
由于 Google 官方规定 Chrome Web Store API 不能从零新建空白插件条目，首个版本 `v1.0.0` 需在后台首次建项：
1. 运行 `npm run package`（或直接取 `dist/phrase-polish-v1.0.0.zip`）。
2. 打开 [Chrome Web Store Developer Console](https://chrome.google.com/webstore/devconsole) 上传该 ZIP 包。
3. 打开仓库根目录的 `CHROMEWEBSTORE.md`，直接复制粘贴标题、详细描述、分类（`Productivity`）、单一用途说明、3 项权限理由，并填入自动部署好的隐私政策链接：`https://dustyat.github.io/phrase-polish/privacy.html`。
4. 在本地终端运行一键授权配置向导：
   ```bash
   npm run cws:setup
   ```
   按提示输入 `Publisher ID`、`Extension ID` 与 Google Cloud `Desktop App` OAuth 凭据，浏览器点击授权后脚本会自动验证连通性并将 5 个 Secrets 写入 GitHub 仓库。

### 后续更新全自动流程
完成上述一次性绑定后：
- **方式 A（推荐一键发版）**：本地修改测试后运行 `npm run release`（或 `node scripts/release.mjs minor`），自动完成测试校验 → 自增版本号 → 生成纯净 ZIP → 提交并打 Tag 推送到 GitHub → GitHub Actions 自动上传并提交新版本审核。
- **方式 B（直接 `git push` 到 `main`）**：即使直接提交代码推送到 `main` 且忘了手动改版本号，GitHub Actions 也会在检测到插件代码变更时自动比对线上商店版本号、自动递增修订号（如 `1.0.0` → `1.0.1`）并上传提审至 Chrome Web Store。


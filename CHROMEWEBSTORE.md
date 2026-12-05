# Chrome Web Store Listing — Phrase Polish — 职场英语润色 (for Google Translate)

> Last Updated: 2026-12-05

## Store Listing

**Extension Name** [REQUIRED]
Phrase Polish — 职场英语润色 (for Google Translate)

**Short Description** [REQUIRED]
在翻译英文时自动诊断中式英语并给出多场景地道职场改写，支持回译核对与错题收藏复盘。

**Detailed Description** [REQUIRED]
在将英文消息发给跨国同事或客户之前，习惯先去翻译页面看看中文意思对不对？Phrase Polish 让你在核对翻译意思的同时，自动获得母语级的职场英语表达诊断与多场景地道改写建议。

核心功能
• 自动中式英语诊断 — 粘贴或输入英文草稿后，自动指出漏词、语态错误或容易引起跨文化误解的行业缩写（例如区分亚洲制造业常用词 NG 与欧美工程师通用的 fails）。
• 多场景分级改写 — 同时提供「简明日常沟通 (Teams / Slack)」、「地道专业表达」与「正式邮件沟通 (Email)」三种语气方案，按需一键复制。
• 一键回填核对中文 — 点击任意改写方案旁的「回填核对中文」，即可将该句填入翻译输入框实时查看中文意思是否完全符合本意，并支持一键恢复原句。
• 自定义行业与岗位背景 — 可预设你的工作领域（如硬件工程、QA 测试、软件研发、外贸商务），保护项目代号不被误改。
• 地道表达错题收藏本 — 一键收藏「我的原句 vs 地道表达」，支持关键词检索、模糊遮挡主动回忆自测、复习次数打卡，以及一键导出 Markdown 笔记定期复盘。
• 云端与本地双模式 — 支持填入你自己的免费 Google AI Studio API Key 获得深度解析，也支持调用浏览器端侧内置模型离线运行。

使用方法
1. 安装扩展后打开 Google 翻译网页，在左侧输入或粘贴你准备发送的英文句子。
2. 首次使用时，在翻译框下方自动出现的润色卡片中填入你自己的 Google AI Studio API Key（或开启浏览器内置本地模型）。
3. 查看问题诊断与三组不同语气的地道改写，点击「复制英文」直接发送给同事，或点击「记入错题本」留作日常积累。

隐私说明
本扩展不搭建任何中间服务器，也不收集任何用户统计或浏览记录。你的设置、API Key 与错题收藏本仅保存在你当前设备的本地浏览器中；当你使用云端润色模式时，待润色的英文草稿会通过你自己的凭据直接发送至 Google 官方生成式 AI 接口并返回结果。

权限说明
• 本地存储权限 — 用于在你的设备本地保存个人语境偏好、API Key 与错题收藏记录。
• 访问 translate.google.com — 仅用于在翻译页面读取你输入的英文草稿并在页面下方展示润色建议卡片，不会在其他任何网站运行。
• 访问 generativelanguage.googleapis.com — 用于直接向 Google Gemini 官方接口发起润色请求。

问题反馈与支持
如遇问题或有功能建议，请访问项目主页提交 Issue：https://github.com/dustyat/phrase-polish/issues

Version 1.0.0 — 首发版本：支持翻译页内嵌自动润色、三场景改写、回填核对中文、双引擎切换与本地错题收藏本。

**Category** [REQUIRED]
Productivity

**Single Purpose** [REQUIRED]
Analyzes English drafts entered on Google Translate and provides workplace-ready idiomatic rewrites with a local phrasebook for review.

**Primary Language** [REQUIRED]
Chinese (Simplified)

---

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `icons/icon-128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 | ✅ Ready | `store-assets/screenshot-1-1280x800.png` |

### Screenshot Notes
打开 `https://translate.google.com/?sl=en&tl=zh-CN`，输入 `if MAT2 NG, how many times could be retest?`，待下方「职场英语地道表达润色」卡片完整展示后，使用 `1280×800` 窗口截图上传即可。

---

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `storage` | permissions | Stores the user's preferred AI engine mode, personal workplace role context, user-supplied Gemini API key, and saved phrasebook entries locally on the user's device. |
| `https://translate.google.com/*` | host_permissions | Detects English drafts entered in the Google Translate source text box and renders the inline idiomatic rewrite suggestions card directly beneath the translation panel. |
| `https://generativelanguage.googleapis.com/*` | host_permissions | Sends the English draft entered on Google Translate directly to the official Google Gemini API using the user's own API key to generate grammar diagnostics and idiomatic rewrites. |

---

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** Yes (Website content on `translate.google.com` is transmitted directly to Google's Gemini API when the cloud engine is active; the developer has zero servers and receives zero user data.)

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|-----------|------------------------|---------|---------------------------|
| Personally identifiable info | No | No | N/A | No |
| Health info | No | No | N/A | No |
| Financial info | No | No | N/A | No |
| Authentication info | Yes (Local only) | Sent only in `x-goog-api-key` header to `generativelanguage.googleapis.com` | Authenticates the user's own Google AI Studio API requests | No |
| Personal communications | No | No | N/A | No |
| Location | No | No | N/A | No |
| Web history | No | No | N/A | No |
| User activity | No | No | N/A | No |
| Website content | Yes (English draft in Google Translate input box only) | Yes, directly to `https://generativelanguage.googleapis.com` when cloud mode is enabled (`store: false`) | Generates idiomatic English rewrite suggestions for the user | Only to Google Gemini API at user's request |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

---

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
https://dustyat.github.io/phrase-polish/privacy.html

---

## Distribution

**Store Listing URL**: https://chromewebstore.google.com/detail/dapenmembcidbbenkeofcgkibpjcgiho
**Extension ID**: `dapenmembcidbbenkeofcgkibpjcgiho`
**Publisher ID**: `18b694af-210c-44c3-8977-140a66e2decc`
**Visibility**: Public
**Regions**: All regions

## Developer Info

**Publisher Name** [REQUIRED]
gg

**Contact Email** [REQUIRED]
dustycn@gmail.com

**Support URL / Email** [RECOMMENDED]
https://github.com/dustyat/phrase-polish/issues

**Homepage URL** [RECOMMENDED]
https://github.com/dustyat/phrase-polish

---

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.0.3 | 2026-12-05 | Add bidirectional Private GitHub Gist cloud sync for multi-device phrasebooks, word-level inline diff highlighting, and Ebbinghaus spaced repetition review reminders (1d/3d/7d/14d/30d/60d). | Submitted |
| 1.0.2 | 2026-12-05 | Switch default behavior to click-to-polish button (`✦ 润色地道表达` / `Alt+P`) so single-word lookups stay distraction-free; align typography (14px/15px/18px) and card styling with Google Translate; add inline Phrasebook drawer with JSON backup/restore. | Superseded |
| 1.0.1 | 2026-12-05 | Fix fresh-install message channel timeout when Chrome local model is not yet downloaded; add an always-accessible inline API Key & model settings drawer directly inside the Google Translate card. | Superseded |
| 1.0.0 | 2026-12-04 | Initial release with Google Translate inline polishing card, dual-engine support (Gemini Cloud + Chrome local model), back-translation check, and local phrasebook with Markdown export. | Published |

---

## Review Notes

### Known Issues / Limitations
- Chrome Web Store API v2 requires the very first `.zip` upload and store metadata submission to be completed once in the Chrome Web Store Developer Console; all subsequent updates (`1.0.1+`) are automated via GitHub Actions.

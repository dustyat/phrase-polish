/**
 * Phrase Polish — Background Service Worker (Manifest V3)
 *
 * Dual-Engine Architecture:
 * 1. Primary (Cloud): Gemini Interactions API (`v1/interactions`) using `gemini-4-hydrogen`
 *    (or `gemini-3.5-flash-lite` / `gemini-4-argon`).
 * 2. Fallback / Local: Chrome Built-in AI Prompt API (`globalThis.LanguageModel` / Gemini Nano).
 *
 * All state is persisted in `chrome.storage.local` (settings + phrasebook) and
 * `chrome.storage.session` (ephemeral sentence result cache across SW restarts).
 */

const DEFAULT_SETTINGS = {
  engineMode: 'auto', // 'auto' | 'cloud' | 'local'
  apiKey: '',
  cloudModel: 'gemini-4-hydrogen',
  roleContext: '外企/跨国团队职场沟通（涉及工程、研发、测试 QA/QC 或项目协作，常通过 Teams/Slack 和邮件与同事沟通）',
  triggerMode: 'manual', // 'manual' (default: click button to polish) | 'auto'
  gistToken: '',
  gistId: '',
  gistHtmlUrl: '',
  lastSyncAt: '',
  autoCloudSync: true
};

const EBBINGHAUS_DAYS = [1, 3, 7, 14, 30, 60];
const DAY_MS = 86_400_000;
const GIST_SYNC_FILENAME = 'phrase-polish-sync.json';
const GIST_MD_FILENAME = 'phrase-polish-notes.md';

const CACHE_KEY = 'polishResultCache';
const MAX_CACHE_ENTRIES = 25;

const POLISH_JSON_SCHEMA = {
  type: 'object',
  properties: {
    is_already_natural: {
      type: 'boolean',
      description: '原句在职场沟通中是否已经自然、语法正确且地道。'
    },
    overall_comment: {
      type: 'string',
      description: '1-2句中文总评：说明对方能否听懂，以及原句最核心的语感或语法问题（若已很地道则给予肯定）。'
    },
    issues: {
      type: 'array',
      description: '原句中不地道、中式英语(Chinglish)、语法错误或易引发跨文化误解的片段列表（若原句完全地道可为空数组）。',
      items: {
        type: 'object',
        properties: {
          fragment: {
            type: 'string',
            description: '原句中的问题英文片段'
          },
          problem: {
            type: 'string',
            description: '用简明中文解释为什么不自然或有什么语法/用词问题'
          },
          fix_point: {
            type: 'string',
            description: '一句话总结修改要点（便于学习记忆）'
          }
        },
        required: ['fragment', 'problem', 'fix_point']
      }
    },
    suggestions: {
      type: 'array',
      description: '按职场不同沟通场景给出的 3 个地道英文改写方案。',
      items: {
        type: 'object',
        properties: {
          scenario: {
            type: 'string',
            description: '场景标签，例如：简明日常沟通 (Teams / Slack)、地道专业表达、正式邮件沟通 (Email)'
          },
          english: {
            type: 'string',
            description: '润色后的地道英文完整句子'
          },
          chinese_nuance: {
            type: 'string',
            description: '简短中文说明：这句的中文准确含义核对，以及为什么这样表达更地道'
          },
          recommended: {
            type: 'boolean',
            description: '是否为最推荐的首选表达（仅将最推荐的一项设为 true）'
          }
        },
        required: ['scenario', 'english', 'chinese_nuance', 'recommended']
      }
    },
    pro_tip: {
      type: 'string',
      description: '一条高价值的职场英语地道表达小贴士或句式规律总结（中文，用于沉淀到用户的错题收藏本）。'
    }
  },
  required: ['is_already_natural', 'overall_comment', 'issues', 'suggestions', 'pro_tip']
};

// Synchronously register top-level listeners (MV3 requirement)
chrome.runtime.onInstalled.addListener(handleInstalled);
chrome.runtime.onMessage.addListener(handleMessage);

async function handleInstalled(details) {
  if (details.reason === 'install') {
    const existing = await chrome.storage.local.get(['settings', 'phrasebook']);
    if (!existing.settings) {
      await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
    }
    if (!Array.isArray(existing.phrasebook)) {
      await chrome.storage.local.set({ phrasebook: [] });
    }
  }
}

function withTimeout(promise, ms, timeoutMessage) {
  let timerId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timerId !== null) clearTimeout(timerId);
  });
}

function handleMessage(message, _sender, sendResponse) {
  // Keep MV3 service worker alive while async request is in flight so the message channel never closes prematurely
  const keepAliveTimer = setInterval(async () => {
    try {
      await chrome.storage.session.get('__keepalive');
    } catch {
      // Ignore keepalive ping error
    }
  }, 10000);

  (async () => {
    try {
      switch (message?.type) {
        case 'POLISH_TEXT': {
          const result = await handlePolishRequest(message.payload);
          sendResponse({ ok: true, data: result });
          break;
        }
        case 'GET_SETTINGS': {
          const settings = await getSettings();
          const localStatus = await checkLocalModelStatus();
          sendResponse({ ok: true, data: { settings, localStatus } });
          break;
        }
        case 'SAVE_SETTINGS': {
          const current = await getSettings();
          const next = { ...current, ...(message.payload || {}) };
          await chrome.storage.local.set({ settings: next });
          // Clear session cache when model/context settings change
          await chrome.storage.session.remove(CACHE_KEY);
          sendResponse({ ok: true, data: next });
          break;
        }
        case 'SAVE_PHRASEBOOK_ITEM': {
          const saved = await savePhrasebookItem(message.payload);
          sendResponse({ ok: true, data: saved });
          break;
        }
        case 'GET_PHRASEBOOK': {
          const { phrasebook = [] } = await chrome.storage.local.get('phrasebook');
          const normalized = phrasebook.map(normalizePhrasebookEntry);
          sendResponse({ ok: true, data: normalized });
          break;
        }
        case 'DELETE_PHRASEBOOK_ITEM': {
          const updated = await deletePhrasebookItem(message.payload?.id);
          sendResponse({ ok: true, data: updated });
          break;
        }
        case 'UPDATE_PHRASEBOOK_REVIEW': {
          const updated = await markPhrasebookReviewed(
            message.payload?.id,
            message.payload?.outcome || 'remembered'
          );
          sendResponse({ ok: true, data: updated });
          break;
        }
        case 'IMPORT_PHRASEBOOK': {
          const merged = await importPhrasebookItems(message.payload?.items);
          sendResponse({ ok: true, data: merged });
          break;
        }
        case 'SYNC_GIST': {
          const syncRes = await syncPhrasebookWithGist(message.payload || {});
          sendResponse({ ok: true, data: syncRes });
          break;
        }
        case 'CHECK_LOCAL_AI': {
          const status = await checkLocalModelStatus();
          sendResponse({ ok: true, data: status });
          break;
        }
        default:
          sendResponse({ ok: false, error: `Unknown message type: ${String(message?.type)}` });
      }
    } catch (err) {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        code: err?.code || 'UNKNOWN_ERROR'
      });
    } finally {
      clearInterval(keepAliveTimer);
    }
  })();
  return true; // Keep message channel open for async response
}

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

function buildSystemInstruction(roleContext) {
  const contextLine = roleContext?.trim()
    ? `用户的沟通背景：${roleContext.trim()}。`
    : '用户的沟通背景：日常跨国团队职场英语沟通。';

  return [
    '你是一位精通欧美职场与工程技术沟通的资深英语表达教练。',
    contextLine,
    '用户正在准备用英文给同事发消息或邮件：',
    '- 若用户输入的是【英文草稿】：请精准诊断其中的中式英语（Chinglish）、语法缺失（如漏掉系动词/被动语态分词错误/主语缺失）及易引发跨文化误解的缩写（例如亚洲工厂常用 NG，欧美工程师更通用 fails / defective）。',
    '- 若用户输入的是【中文原意】（想看地道英文怎么写）：请在 issues 中简要提醒该句直译成英文最容易踩的 1-2 个中式英语坑，并直接给出地道英文表达。',
    '输出要求：',
    '1. 保留专有名词与项目/测试项代号（如 MAT2、FAI 等不要篡改），按 3 个职场场景给出地道英文：',
    '   - 场景 1：简明日常沟通 (Teams / Slack) —— 自然简练、不生硬',
    '   - 场景 2：地道专业表达 —— 最符合欧美母语工程师/职场人士习惯的句式',
    '   - 场景 3：正式邮件沟通 (Email) —— 礼貌得体、结构完整',
    '2. 每个方案附上简短中文回译核对与语感说明，帮助用户确认“意思完全准确”且“知道好在哪里”。',
    '3. 给出一句简短易记的规律总结（pro_tip），方便用户收入错题本长期掌握。'
  ].join('\n');
}

function buildCacheKey(text, settings) {
  const normalized = text.trim().replace(/\s+/g, ' ');
  return `${settings.engineMode}|${settings.cloudModel}|${settings.roleContext}|${normalized}`;
}

async function readSessionCache(key) {
  const { [CACHE_KEY]: cache = [] } = await chrome.storage.session.get(CACHE_KEY);
  const hit = cache.find((entry) => entry.key === key);
  return hit ? hit.value : null;
}

async function writeSessionCache(key, value) {
  const { [CACHE_KEY]: cache = [] } = await chrome.storage.session.get(CACHE_KEY);
  const filtered = cache.filter((entry) => entry.key !== key);
  filtered.unshift({ key, value, ts: Date.now() });
  if (filtered.length > MAX_CACHE_ENTRIES) {
    filtered.length = MAX_CACHE_ENTRIES;
  }
  await chrome.storage.session.set({ [CACHE_KEY]: filtered });
}

async function handlePolishRequest(payload) {
  const rawText = String(payload?.text || '').trim();
  const forceRefresh = Boolean(payload?.forceRefresh);

  if (!rawText) {
    const err = new Error('请输入需要润色的英文句子。');
    err.code = 'EMPTY_INPUT';
    throw err;
  }

  if (rawText.length > 2000) {
    const err = new Error('单次润色文本建议不超过 2000 字符，请分段粘贴。');
    err.code = 'INPUT_TOO_LONG';
    throw err;
  }

  const settings = await getSettings();
  const cacheKey = buildCacheKey(rawText, settings);

  if (!forceRefresh) {
    const cached = await readSessionCache(cacheKey);
    if (cached) {
      return { ...cached, fromCache: true };
    }
  }

  const hasApiKey = Boolean(settings.apiKey && settings.apiKey.trim());
  const mode = settings.engineMode || 'auto';

  let result = null;

  if (mode === 'cloud') {
    if (!hasApiKey) {
      const err = new Error('当前设置为「仅云端 Gemini API」，请点击浏览器右上角插件图标填入免费的 Google AI Studio API Key。');
      err.code = 'MISSING_API_KEY';
      throw err;
    }
    result = await polishWithCloudGemini(rawText, settings);
  } else if (mode === 'local') {
    result = await polishWithLocalNano(rawText, settings);
  } else {
    // Dual-Engine ('auto'): Prefer Gemini Cloud API if key is configured; fallback to Chrome Local Gemini Nano
    if (hasApiKey) {
      try {
        result = await polishWithCloudGemini(rawText, settings);
      } catch (cloudErr) {
        const localStatus = await checkLocalModelStatus();
        if (localStatus.available) {
          const fallbackResult = await polishWithLocalNano(rawText, settings);
          result = {
            ...fallbackResult,
            fallbackNotice: `云端请求异常（${cloudErr.message}），已自动切换至 Chrome 本地模型兜底。`
          };
        } else {
          throw cloudErr;
        }
      }
    } else {
      const localStatus = await checkLocalModelStatus();
      if (localStatus.available) {
        result = await polishWithLocalNano(rawText, settings);
        result.upgradeHint = '当前由 Chrome 本地小模型生成；在插件设置中填入免费 AI Studio Key 可开启 Hydrogen 深度职场润色。';
      } else {
        const err = new Error(
          '尚未配置 AI 引擎：请在插件弹窗中填入免费的 Google AI Studio API Key（推荐，与 Chrome 侧边栏 Hydrogen 同款模型），或在 Chrome 中开启本地 Gemini Nano 模型。'
        );
        err.code = 'NO_ENGINE_AVAILABLE';
        throw err;
      }
    }
  }

  await writeSessionCache(cacheKey, result);
  return result;
}

/**
 * Primary Engine: Gemini Interactions REST API (`POST /v1/interactions`)
 */
async function polishWithCloudGemini(text, settings) {
  const model = settings.cloudModel || 'gemini-4-hydrogen';
  const apiKey = settings.apiKey.trim();
  const systemInstruction = buildSystemInstruction(settings.roleContext);

  const requestBody = {
    model,
    system_instruction: systemInstruction,
    input: `请诊断并润色以下准备发给同事的英文草稿：\n\n"${text}"`,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: POLISH_JSON_SCHEMA
    }
  };

  let response;
  try {
    response = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(20000)
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new Error('Gemini API 请求超时（20s），请检查网络连接后重试。', { cause: err });
    }
    throw new Error(`无法连接 Gemini API，请检查网络环境：${err.message}`, { cause: err });
  }

  if (!response.ok) {
    let detail = '';
    try {
      const errJson = await response.json();
      detail = errJson?.error?.message || JSON.stringify(errJson);
    } catch {
      detail = response.statusText;
    }
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      const keyErr = new Error(`API Key 无效或无权限 (${response.status})：${detail}`);
      keyErr.code = 'INVALID_API_KEY';
      throw keyErr;
    }
    if (response.status === 429) {
      const quotaErr = new Error(`请求频率达到免费额度上限 (429)，请稍候几秒再试：${detail}`);
      quotaErr.code = 'RATE_LIMITED';
      throw quotaErr;
    }
    throw new Error(`Gemini API 返回错误 (${response.status})：${detail}`);
  }

  const interaction = await response.json();
  const outputText = extractInteractionText(interaction);

  if (!outputText) {
    throw new Error('Gemini API 未返回有效文本内容。');
  }

  const parsed = parsePolishJson(outputText, text);
  return {
    ...parsed,
    engine: 'cloud',
    engineLabel: formatModelLabel(model),
    originalText: text
  };
}

/**
 * Extracts text from a Gemini `v1/interactions` response object.
 */
function extractInteractionText(interaction) {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }

  if (Array.isArray(interaction?.steps)) {
    const modelSteps = interaction.steps.filter((step) => step?.type === 'model_output');
    const lastStep = modelSteps.at(-1);
    if (lastStep && Array.isArray(lastStep.content)) {
      const combined = lastStep.content
        .filter((part) => part?.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text)
        .join('')
        .trim();
      if (combined) return combined;
    }
  }

  return '';
}

function formatModelLabel(model) {
  const labels = {
    'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
    'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite',
    'gemini-4-argon': 'Gemini 4 Argon'
  };
  return labels[model] || model;
}

/**
 * Fallback / Local Engine: Chrome Built-in Prompt API (`globalThis.LanguageModel`)
 *
 * IMPORTANT: Only `availability === 'available'` means the on-device Gemini Nano model is
 * already downloaded and ready to run inside a background Service Worker without hanging!
 * States `'downloadable'` / `'downloading'` require a foreground user gesture & multi-GB
 * download, so they MUST return `available: false` to avoid hanging MV3 message channels.
 */
async function checkLocalModelStatus() {
  if (typeof globalThis.LanguageModel === 'undefined') {
    return {
      available: false,
      canDownload: false,
      state: 'unsupported',
      reason: '当前浏览器未开启本地 LanguageModel API，推荐配置免费 Gemini API Key 使用。'
    };
  }

  try {
    const availability = await withTimeout(
      globalThis.LanguageModel.availability({
        expectedInputs: [{ type: 'text', languages: ['en'] }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }]
      }),
      2500,
      '检测本地模型状态超时'
    );

    if (availability === 'available') {
      return {
        available: true,
        canDownload: false,
        state: 'available',
        reason: 'Chrome 本地 Gemini Nano 已下载就绪'
      };
    }

    if (availability === 'downloadable' || availability === 'downloading') {
      return {
        available: false,
        canDownload: true,
        state: availability,
        reason: `Chrome 本地模型尚未下载完成（状态：${availability}），建议填入免费 Gemini API Key 立即使用。`
      };
    }

    return {
      available: false,
      canDownload: false,
      state: String(availability || 'unavailable'),
      reason: '当前设备未启用或不支持 Chrome 本地 Gemini Nano 模型。'
    };
  } catch (err) {
    return {
      available: false,
      canDownload: false,
      state: 'error',
      reason: err instanceof Error ? err.message : String(err)
    };
  }
}

async function polishWithLocalNano(text, settings) {
  const status = await checkLocalModelStatus();
  if (!status.available) {
    const err = new Error(
      status.canDownload
        ? 'Chrome 本地 Gemini Nano 模型尚未下载到本地磁盘（后台线程无法直接触发数 GB 模型下载）。请点击卡片右上角「⚙ 设置 API Key」填入免费 Google AI Studio API Key 立即使用！'
        : `Chrome 本地模型不可用：${status.reason}`
    );
    err.code = status.canDownload ? 'NO_ENGINE_AVAILABLE' : 'LOCAL_AI_UNAVAILABLE';
    throw err;
  }

  const systemPrompt = [
    buildSystemInstruction(settings.roleContext),
    '请务必只输出合法的 JSON 对象，包含字段：is_already_natural (boolean), overall_comment (string), issues (array of {fragment, problem, fix_point}), suggestions (array of 3 {scenario, english, chinese_nuance, recommended}), pro_tip (string)。不要包含 Markdown 代码块包裹。'
  ].join('\n');

  let session = null;
  try {
    session = await withTimeout(
      globalThis.LanguageModel.create({
        initialPrompts: [{ role: 'system', content: systemPrompt }]
      }),
      10000,
      '初始化本地模型会话超时'
    );

    let rawOutput = '';
    try {
      rawOutput = await withTimeout(
        session.prompt(
          `请诊断并润色这句职场英文草稿（返回纯 JSON）：\n"${text}"`,
          { responseConstraint: POLISH_JSON_SCHEMA }
        ),
        20000,
        '本地模型推理超时'
      );
    } catch {
      rawOutput = await withTimeout(
        session.prompt(
          `请诊断并润色这句职场英文草稿（仅输出 JSON）：\n"${text}"`
        ),
        20000,
        '本地模型推理超时'
      );
    }

    const parsed = parsePolishJson(rawOutput, text);
    return {
      ...parsed,
      engine: 'local',
      engineLabel: 'Chrome Gemini Nano (本地)',
      originalText: text
    };
  } finally {
    if (session && typeof session.destroy === 'function') {
      session.destroy();
    }
  }
}

/**
 * Resilient JSON parser for both strict schema responses and local Nano output.
 */
function parsePolishJson(rawText, originalText) {
  const cleaned = String(rawText || '').trim();
  let parsed = null;

  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch {
        parsed = null;
      }
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      is_already_natural: false,
      overall_comment: cleaned || '已完成表达分析，请参考以下改写建议。',
      issues: [],
      suggestions: [
        {
          scenario: '推荐改写',
          english: originalText,
          chinese_nuance: '本地模型返回了非结构化文本，请查看上方说明或切换至 Gemini Cloud 模型获取分场景改写。',
          recommended: true
        }
      ],
      pro_tip: '建议配置免费 AI Studio Key 使用 Gemini 4 Hydrogen 获得稳定的结构化分场景润色。'
    };
  }

  const suggestions = Array.isArray(parsed.suggestions) && parsed.suggestions.length > 0
    ? parsed.suggestions.map((item, idx) => ({
        scenario: String(item?.scenario || `方案 ${idx + 1}`),
        english: String(item?.english || originalText),
        chinese_nuance: String(item?.chinese_nuance || ''),
        recommended: Boolean(item?.recommended ?? idx === 0)
      }))
    : [
        {
          scenario: '地道表达推荐',
          english: originalText,
          chinese_nuance: '原句表达清晰自然。',
          recommended: true
        }
      ];

  if (!suggestions.some((s) => s.recommended) && suggestions.length > 0) {
    suggestions[0].recommended = true;
  }

  const issues = Array.isArray(parsed.issues)
    ? parsed.issues
        .filter((i) => i && (i.fragment || i.problem))
        .map((i) => ({
          fragment: String(i.fragment || ''),
          problem: String(i.problem || ''),
          fix_point: String(i.fix_point || '')
        }))
    : [];

  return {
    is_already_natural: Boolean(parsed.is_already_natural),
    overall_comment: String(parsed.overall_comment || ''),
    issues,
    suggestions,
    pro_tip: String(parsed.pro_tip || '')
  };
}

/**
 * Ebbinghaus Spaced Repetition & Phrasebook CRUD + Bidirectional Private GitHub Gist Sync
 */
function computeFallbackNextReview(raw) {
  const stage = Math.max(0, Math.min(Number(raw?.reviewStage ?? raw?.reviewCount ?? 0), EBBINGHAUS_DAYS.length - 1));
  const baseStr = raw?.lastReviewedAt || raw?.createdAt || new Date().toISOString();
  const baseMs = Date.parse(baseStr);
  const startMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(startMs + EBBINGHAUS_DAYS[stage] * DAY_MS).toISOString();
}

function normalizePhrasebookEntry(raw) {
  const reviewCount = Number(raw?.reviewCount) || 0;
  const reviewStage = Math.max(
    0,
    Math.min(
      typeof raw?.reviewStage === 'number' ? raw.reviewStage : Math.min(reviewCount, EBBINGHAUS_DAYS.length - 1),
      EBBINGHAUS_DAYS.length - 1
    )
  );
  return {
    id: String(raw?.id || `pb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
    originalText: String(raw?.originalText || '').trim(),
    polishedText: String(raw?.polishedText || '').trim(),
    scenario: String(raw?.scenario || '地道专业表达'),
    chineseNuance: String(raw?.chineseNuance || ''),
    issuesSummary: Array.isArray(raw?.issuesSummary) ? raw.issuesSummary.map(String) : [],
    proTip: String(raw?.proTip || ''),
    engineLabel: String(raw?.engineLabel || ''),
    createdAt: String(raw?.createdAt || new Date().toISOString()),
    updatedAt: String(raw?.updatedAt || raw?.createdAt || new Date().toISOString()),
    lastReviewedAt: raw?.lastReviewedAt ? String(raw.lastReviewedAt) : '',
    reviewCount,
    reviewStage,
    nextReviewAt: raw?.nextReviewAt ? String(raw.nextReviewAt) : computeFallbackNextReview(raw)
  };
}

function entryIdentityKey(entry) {
  return `${String(entry.originalText || '').trim().toLowerCase()}||${String(entry.polishedText || '').trim().toLowerCase()}`;
}

async function triggerBackgroundCloudSync() {
  try {
    const settings = await getSettings();
    if (settings.autoCloudSync !== false && settings.gistToken && settings.gistToken.trim()) {
      await syncPhrasebookWithGist({});
    }
  } catch {
    // Silent on background auto-sync so local operations never fail on offline networks
  }
}

async function savePhrasebookItem(item) {
  const { phrasebook = [] } = await chrome.storage.local.get('phrasebook');

  const originalText = String(item?.originalText || '').trim();
  const polishedText = String(item?.polishedText || '').trim();
  if (!originalText || !polishedText) {
    throw new Error('收藏内容不完整。');
  }

  const existingIdx = phrasebook.findIndex(
    (entry) =>
      entry.originalText.toLowerCase() === originalText.toLowerCase() &&
      entry.polishedText.toLowerCase() === polishedText.toLowerCase()
  );

  const prev = existingIdx >= 0 ? normalizePhrasebookEntry(phrasebook[existingIdx]) : null;
  const nowIso = new Date().toISOString();

  const entry = normalizePhrasebookEntry({
    id: prev ? prev.id : `pb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    originalText,
    polishedText,
    scenario: String(item?.scenario || '地道专业表达'),
    chineseNuance: String(item?.chineseNuance || ''),
    issuesSummary: Array.isArray(item?.issues)
      ? item.issues.map((i) => `${i.fragment ? `[${i.fragment}] ` : ''}${i.fix_point || i.problem}`).filter(Boolean)
      : prev?.issuesSummary || [],
    proTip: String(item?.proTip || prev?.proTip || ''),
    engineLabel: String(item?.engineLabel || prev?.engineLabel || ''),
    createdAt: prev ? prev.createdAt : nowIso,
    updatedAt: nowIso,
    lastReviewedAt: prev?.lastReviewedAt || '',
    reviewCount: prev ? prev.reviewCount : 0,
    reviewStage: prev ? prev.reviewStage : 0,
    nextReviewAt: prev ? prev.nextReviewAt : new Date(Date.now() + EBBINGHAUS_DAYS[0] * DAY_MS).toISOString()
  });

  const nextList = existingIdx >= 0 ? phrasebook.with(existingIdx, entry) : [entry, ...phrasebook];
  await chrome.storage.local.set({ phrasebook: nextList });
  await triggerBackgroundCloudSync();

  return { entry, total: nextList.length, alreadyExisted: existingIdx >= 0 };
}

async function deletePhrasebookItem(id) {
  const { phrasebook = [], phrasebookDeletedIds = [] } = await chrome.storage.local.get([
    'phrasebook',
    'phrasebookDeletedIds'
  ]);
  const target = phrasebook.find((entry) => entry.id === id);
  const nextList = phrasebook.filter((entry) => entry.id !== id).map(normalizePhrasebookEntry);

  const tombstones = [...phrasebookDeletedIds];
  if (id && !tombstones.includes(id)) tombstones.unshift(id);
  if (target) {
    const key = entryIdentityKey(target);
    if (!tombstones.includes(key)) tombstones.unshift(key);
  }
  if (tombstones.length > 500) tombstones.length = 500;

  await chrome.storage.local.set({
    phrasebook: nextList,
    phrasebookDeletedIds: tombstones
  });
  await triggerBackgroundCloudSync();
  return nextList;
}

async function markPhrasebookReviewed(id, outcome = 'remembered') {
  const { phrasebook = [] } = await chrome.storage.local.get('phrasebook');
  const idx = phrasebook.findIndex((entry) => entry.id === id);
  if (idx === -1) return phrasebook.map(normalizePhrasebookEntry);

  const target = normalizePhrasebookEntry(phrasebook[idx]);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const nextStage =
    outcome === 'again'
      ? 0
      : Math.min((target.reviewStage || 0) + 1, EBBINGHAUS_DAYS.length - 1);
  const intervalDays = EBBINGHAUS_DAYS[nextStage];

  const updatedEntry = {
    ...target,
    reviewCount: (target.reviewCount || 0) + 1,
    reviewStage: nextStage,
    lastReviewedAt: nowIso,
    updatedAt: nowIso,
    nextReviewAt: new Date(nowMs + intervalDays * DAY_MS).toISOString()
  };

  const updated = phrasebook.with(idx, updatedEntry).map(normalizePhrasebookEntry);
  await chrome.storage.local.set({ phrasebook: updated });
  await triggerBackgroundCloudSync();
  return updated;
}

async function importPhrasebookItems(incomingItems) {
  if (!Array.isArray(incomingItems)) {
    throw new Error('导入文件格式无效：未找到错题数组。');
  }
  const { phrasebook = [] } = await chrome.storage.local.get('phrasebook');
  const merged = phrasebook.map(normalizePhrasebookEntry);

  for (const raw of incomingItems) {
    const orig = String(raw?.originalText || '').trim();
    const good = String(raw?.polishedText || '').trim();
    if (!orig || !good) continue;

    const exists = merged.some(
      (e) => e.originalText.toLowerCase() === orig.toLowerCase() && e.polishedText.toLowerCase() === good.toLowerCase()
    );
    if (!exists) {
      merged.push(normalizePhrasebookEntry(raw));
    }
  }

  await chrome.storage.local.set({ phrasebook: merged });
  await triggerBackgroundCloudSync();
  return merged;
}

function buildGistMarkdown(items) {
  const today = new Date().toISOString().slice(0, 10);
  const lines = [
    `# Phrase Polish — 职场英语地道表达错题本`,
    '',
    `> 最近云同步：${today} · 共沉淀 **${items.length}** 条表达`,
    ''
  ];

  items.forEach((item, index) => {
    lines.push(`## ${index + 1}. [${item.scenario || '职场沟通'}] (${(item.createdAt || '').slice(0, 10)})`);
    lines.push(`- **我的原句**：\`${item.originalText}\``);
    lines.push(`- **地道表达**：**${item.polishedText}**`);
    if (item.chineseNuance) lines.push(`- **语感说明**：${item.chineseNuance}`);
    if (Array.isArray(item.issuesSummary) && item.issuesSummary.length > 0) {
      lines.push(`- **修改要点**：${item.issuesSummary.join('；')}`);
    }
    if (item.proTip) lines.push(`- **规律总结**：${item.proTip}`);
    lines.push(`- **复习进度**：已复习 ${item.reviewCount || 0} 次（间隔阶段 #${(item.reviewStage || 0) + 1}）`);
    lines.push('');
  });

  return lines.join('\n');
}

function mergePhrasebookCollections(localItems, remoteItems, localDeleted, remoteDeleted) {
  const deletedSet = new Set([...(localDeleted || []), ...(remoteDeleted || [])]);
  const map = new Map();

  for (const raw of [...remoteItems, ...localItems]) {
    const item = normalizePhrasebookEntry(raw);
    if (!item.originalText || !item.polishedText) continue;
    const key = entryIdentityKey(item);
    if (deletedSet.has(item.id) || deletedSet.has(key)) continue;

    const prev = map.get(key);
    if (!prev) {
      map.set(key, item);
      continue;
    }

    const prevTs = Date.parse(prev.updatedAt || prev.createdAt) || 0;
    const curTs = Date.parse(item.updatedAt || item.createdAt) || 0;
    const newer = curTs >= prevTs ? item : prev;
    const older = curTs >= prevTs ? prev : item;

    map.set(key, {
      ...older,
      ...newer,
      reviewCount: Math.max(prev.reviewCount || 0, item.reviewCount || 0),
      reviewStage: Math.max(prev.reviewStage || 0, item.reviewStage || 0)
    });
  }

  const mergedItems = [...map.values()].toSorted(
    (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)
  );
  const mergedDeleted = [...deletedSet].slice(0, 500);
  return { mergedItems, mergedDeleted };
}

async function githubGistRequest(pathSuffix, method, token, bodyObj = null) {
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (bodyObj) headers['Content-Type'] = 'application/json';

  const resp = await fetch(`https://api.github.com${pathSuffix}`, {
    method,
    headers,
    body: bodyObj ? JSON.stringify(bodyObj) : undefined,
    signal: AbortSignal.timeout(18000)
  });

  if (!resp.ok) {
    let msg = resp.statusText;
    try {
      const errJson = await resp.json();
      msg = errJson?.message || msg;
    } catch {
      // Ignore parse error
    }
    throw new Error(`GitHub Gist 同步失败 (${resp.status})：${msg}`);
  }
  return await resp.json();
}

async function discoverExistingSyncGist(token) {
  const gists = await githubGistRequest('/gists?per_page=50', 'GET', token);
  if (!Array.isArray(gists)) return null;
  return gists.find((g) => g?.files && Object.hasOwn(g.files, GIST_SYNC_FILENAME)) || null;
}

async function syncPhrasebookWithGist(overrideConfig = {}) {
  const settings = await getSettings();
  const token = String(overrideConfig.gistToken ?? settings.gistToken ?? '').trim();
  let gistId = String(overrideConfig.gistId ?? settings.gistId ?? '').trim();

  if (!token) {
    throw new Error('请先填入带有 gist 权限的 GitHub Personal Access Token。');
  }

  const { phrasebook = [], phrasebookDeletedIds = [] } = await chrome.storage.local.get([
    'phrasebook',
    'phrasebookDeletedIds'
  ]);
  const localNormalized = phrasebook.map(normalizePhrasebookEntry);

  // Auto-discover existing Phrase Polish sync Gist on a 2nd computer if gistId is left empty
  if (!gistId) {
    const found = await discoverExistingSyncGist(token);
    if (found?.id) {
      gistId = found.id;
    }
  }

  let remoteItems = [];
  let remoteDeleted = [];
  let gistMeta = null;

  if (gistId) {
    gistMeta = await githubGistRequest(`/gists/${encodeURIComponent(gistId)}`, 'GET', token);
    const syncFile = gistMeta?.files?.[GIST_SYNC_FILENAME];
    if (syncFile?.content) {
      try {
        const parsed = JSON.parse(syncFile.content);
        if (Array.isArray(parsed?.items)) remoteItems = parsed.items;
        if (Array.isArray(parsed?.deletedIds)) remoteDeleted = parsed.deletedIds;
      } catch {
        // Ignore corrupted remote file and overwrite cleanly below
      }
    }
  }

  const { mergedItems, mergedDeleted } = mergePhrasebookCollections(
    localNormalized,
    remoteItems,
    phrasebookDeletedIds,
    remoteDeleted
  );

  const nowIso = new Date().toISOString();
  const gistFilesPayload = {
    [GIST_MD_FILENAME]: {
      content: buildGistMarkdown(mergedItems)
    },
    [GIST_SYNC_FILENAME]: {
      content: JSON.stringify(
        {
          version: 1,
          updatedAt: nowIso,
          items: mergedItems,
          deletedIds: mergedDeleted
        },
        null,
        2
      )
    }
  };

  if (gistId) {
    gistMeta = await githubGistRequest(`/gists/${encodeURIComponent(gistId)}`, 'PATCH', token, {
      description: 'Phrase Polish — 职场英语地道表达错题本 (双向自动同步)',
      files: gistFilesPayload
    });
  } else {
    gistMeta = await githubGistRequest('/gists', 'POST', token, {
      description: 'Phrase Polish — 职场英语地道表达错题本 (双向自动同步)',
      public: false,
      files: gistFilesPayload
    });
    gistId = gistMeta.id;
  }

  const updatedSettings = {
    ...settings,
    gistToken: token,
    gistId,
    gistHtmlUrl: String(gistMeta?.html_url || ''),
    lastSyncAt: nowIso
  };

  await chrome.storage.local.set({
    phrasebook: mergedItems,
    phrasebookDeletedIds: mergedDeleted,
    settings: updatedSettings
  });

  return {
    items: mergedItems,
    gistId,
    gistHtmlUrl: updatedSettings.gistHtmlUrl,
    lastSyncAt: nowIso,
    total: mergedItems.length
  };
}

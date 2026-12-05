/**
 * Phrase Polish — Google Translate Inline Polish Card (Content Script)
 *
 * - Observes English drafts pasted or typed into Google Translate (`translate.google.com`).
 * - Renders an isolated Shadow DOM card directly below the translation boxes.
 * - Uses pure DOM construction (`createElement`, `textContent`, `replaceChildren`) with zero
 *   `innerHTML` assignments so it works cleanly under Google's strict `TrustedTypes` policy.
 * - Supports 1-click Copy, Fill-back to Google Translate (to verify Chinese meaning + restore
 *   original draft), and Save to Phrasebook ("原句 vs 地道表达" 错题本).
 */

(() => {
  if (globalThis.__PHRASE_POLISH_INITIALIZED__) return;
  globalThis.__PHRASE_POLISH_INITIALIZED__ = true;

  const HOST_ID = 'phrase-polish-host';
  const PASTE_DELAY_MS = 380;
  const INPUT_DEBOUNCE_MS = 950;

  let hostEl = null;
  let shadowRoot = null;
  let cardBodyEl = null;
  let settingsDrawerEl = null;
  let statusBadgeEl = null;
  let engineTagEl = null;
  let settingsBtnEl = null;
  let collapseBtnEl = null;
  let refreshBtnEl = null;
  let restoreDraftBtnEl = null;

  let debounceTimer = null;
  let activeRequestId = 0;
  let lastPolishedText = '';
  let currentSourceText = '';
  let savedOriginalBeforeFillBack = '';
  let skipNextInputValue = '';
  let isCollapsed = false;
  let isSettingsOpen = false;
  let autoTriggerEnabled = true;
  let cachedSettings = {
    engineMode: 'auto',
    apiKey: '',
    cloudModel: 'gemini-4-hydrogen',
    roleContext: '外企/跨国团队职场沟通（涉及工程、研发、测试 QA/QC 或项目协作，常通过 Teams/Slack 和邮件与同事沟通）',
    autoTrigger: true
  };
  let lastResultData = null;

  const CARD_STYLES = `
    :host {
      --pp-bg-light: #ffffff;
      --pp-bg-dark: #202124;
      --pp-surface-light: #f8fafd;
      --pp-surface-dark: #292a2d;
      --pp-rec-bg-light: #eef4ff;
      --pp-rec-bg-dark: #1f2b3e;
      --pp-border-light: #dadce0;
      --pp-border-dark: #3c4043;
      --pp-rec-border-light: #a8c7fa;
      --pp-rec-border-dark: #4c8df6;
      --pp-text-light: #1f1f1f;
      --pp-text-dark: #e8eaed;
      --pp-muted-light: #5f6368;
      --pp-muted-dark: #9aa0a6;
      --pp-brand-light: #1a73e8;
      --pp-brand-dark: #8ab4f8;
      --pp-brand-btn-text-light: #ffffff;
      --pp-brand-btn-text-dark: #062e6f;
      --pp-ok-bg-light: #e6f4ea;
      --pp-ok-bg-dark: #1e3a28;
      --pp-ok-text-light: #137333;
      --pp-ok-text-dark: #81c995;
      --pp-warn-bg-light: #fef7e0;
      --pp-warn-bg-dark: #3b2f13;
      --pp-warn-text-light: #b06000;
      --pp-warn-text-dark: #fdd663;
      --pp-code-bg-light: #f1f3f4;
      --pp-code-bg-dark: #35363a;

      --pp-bg: var(--pp-bg-light);
      --pp-surface: var(--pp-surface-light);
      --pp-rec-bg: var(--pp-rec-bg-light);
      --pp-border: var(--pp-border-light);
      --pp-rec-border: var(--pp-rec-border-light);
      --pp-text: var(--pp-text-light);
      --pp-muted: var(--pp-muted-light);
      --pp-brand: var(--pp-brand-light);
      --pp-brand-btn-text: var(--pp-brand-btn-text-light);
      --pp-ok-bg: var(--pp-ok-bg-light);
      --pp-ok-text: var(--pp-ok-text-light);
      --pp-warn-bg: var(--pp-warn-bg-light);
      --pp-warn-text: var(--pp-warn-text-light);
      --pp-code-bg: var(--pp-code-bg-light);

      color-scheme: light dark;
      display: block;
      width: 100%;
      max-width: 1280px;
      margin: 12px auto 20px;
      padding: 0 16px;
      box-sizing: border-box;
      font-family: "Google Sans", Roboto, "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
    }

    @media (prefers-color-scheme: dark) {
      :host {
        --pp-bg: var(--pp-bg-dark);
        --pp-surface: var(--pp-surface-dark);
        --pp-rec-bg: var(--pp-rec-bg-dark);
        --pp-border: var(--pp-border-dark);
        --pp-rec-border: var(--pp-rec-border-dark);
        --pp-text: var(--pp-text-dark);
        --pp-muted: var(--pp-muted-dark);
        --pp-brand: var(--pp-brand-dark);
        --pp-brand-btn-text: var(--pp-brand-btn-text-dark);
        --pp-ok-bg: var(--pp-ok-bg-dark);
        --pp-ok-text: var(--pp-ok-text-dark);
        --pp-warn-bg: var(--pp-warn-bg-dark);
        --pp-warn-text: var(--pp-warn-text-dark);
        --pp-code-bg: var(--pp-code-bg-dark);
      }
    }

    @supports (color: light-dark(white, black)) {
      :host {
        --pp-bg: light-dark(var(--pp-bg-light), var(--pp-bg-dark));
        --pp-surface: light-dark(var(--pp-surface-light), var(--pp-surface-dark));
        --pp-rec-bg: light-dark(var(--pp-rec-bg-light), var(--pp-rec-bg-dark));
        --pp-border: light-dark(var(--pp-border-light), var(--pp-border-dark));
        --pp-rec-border: light-dark(var(--pp-rec-border-light), var(--pp-rec-border-dark));
        --pp-text: light-dark(var(--pp-text-light), var(--pp-text-dark));
        --pp-muted: light-dark(var(--pp-muted-light), var(--pp-muted-dark));
        --pp-brand: light-dark(var(--pp-brand-light), var(--pp-brand-dark));
        --pp-brand-btn-text: light-dark(var(--pp-brand-btn-text-light), var(--pp-brand-btn-text-dark));
        --pp-ok-bg: light-dark(var(--pp-ok-bg-light), var(--pp-ok-bg-dark));
        --pp-ok-text: light-dark(var(--pp-ok-text-light), var(--pp-ok-text-dark));
        --pp-warn-bg: light-dark(var(--pp-warn-bg-light), var(--pp-warn-bg-dark));
        --pp-warn-text: light-dark(var(--pp-warn-text-light), var(--pp-warn-text-dark));
        --pp-code-bg: light-dark(var(--pp-code-bg-light), var(--pp-code-bg-dark));
      }
    }

    :host([data-page-theme="dark"]) {
      color-scheme: dark;
      --pp-bg: var(--pp-bg-dark);
      --pp-surface: var(--pp-surface-dark);
      --pp-rec-bg: var(--pp-rec-bg-dark);
      --pp-border: var(--pp-border-dark);
      --pp-rec-border: var(--pp-rec-border-dark);
      --pp-text: var(--pp-text-dark);
      --pp-muted: var(--pp-muted-dark);
      --pp-brand: var(--pp-brand-dark);
      --pp-brand-btn-text: var(--pp-brand-btn-text-dark);
      --pp-ok-bg: var(--pp-ok-bg-dark);
      --pp-ok-text: var(--pp-ok-text-dark);
      --pp-warn-bg: var(--pp-warn-bg-dark);
      --pp-warn-text: var(--pp-warn-text-dark);
      --pp-code-bg: var(--pp-code-bg-dark);
    }

    :host([data-page-theme="light"]) {
      color-scheme: light;
      --pp-bg: var(--pp-bg-light);
      --pp-surface: var(--pp-surface-light);
      --pp-rec-bg: var(--pp-rec-bg-light);
      --pp-border: var(--pp-border-light);
      --pp-rec-border: var(--pp-rec-border-light);
      --pp-text: var(--pp-text-light);
      --pp-muted: var(--pp-muted-light);
      --pp-brand: var(--pp-brand-light);
      --pp-brand-btn-text: var(--pp-brand-btn-text-light);
      --pp-ok-bg: var(--pp-ok-bg-light);
      --pp-ok-text: var(--pp-ok-text-light);
      --pp-warn-bg: var(--pp-warn-bg-light);
      --pp-warn-text: var(--pp-warn-text-light);
      --pp-code-bg: var(--pp-code-bg-light);
    }

    :host([hidden]) {
      display: none !important;
    }

    .pp-card {
      background: var(--pp-bg);
      color: var(--pp-text);
      border: 1px solid var(--pp-border);
      border-radius: 12px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
      overflow: hidden;
    }

    .pp-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 16px;
      border-bottom: 1px solid var(--pp-border);
      background: var(--pp-surface);
      flex-wrap: wrap;
    }

    .pp-header-left {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .pp-title {
      font-size: 14px;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--pp-text);
    }

    .pp-sparkle {
      color: var(--pp-brand);
      font-size: 15px;
    }

    .pp-badge {
      font-size: 12px;
      font-weight: 500;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--pp-code-bg);
      color: var(--pp-muted);
    }

    .pp-badge.ok {
      background: var(--pp-ok-bg);
      color: var(--pp-ok-text);
    }

    .pp-badge.warn {
      background: var(--pp-warn-bg);
      color: var(--pp-warn-text);
    }

    .pp-engine-tag {
      font-size: 11px;
      color: var(--pp-muted);
      padding: 2px 7px;
      border: 1px solid var(--pp-border);
      border-radius: 6px;
    }

    .pp-header-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .pp-btn {
      appearance: none;
      border: 1px solid var(--pp-border);
      background: var(--pp-bg);
      color: var(--pp-text);
      border-radius: 6px;
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      transition: background-color 0.15s ease, border-color 0.15s ease;
    }

    .pp-btn:hover {
      background: var(--pp-code-bg);
    }

    .pp-btn.primary {
      background: var(--pp-brand);
      color: var(--pp-brand-btn-text);
      border-color: var(--pp-brand);
    }

    .pp-btn.primary:hover {
      opacity: 0.92;
    }

    .pp-btn.saved {
      background: var(--pp-warn-bg);
      color: var(--pp-warn-text);
      border-color: var(--pp-warn-text);
    }

    .pp-btn[hidden] {
      display: none !important;
    }

    .pp-body {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .pp-body[hidden] {
      display: none !important;
    }

    .pp-loading {
      display: flex;
      align-items: center;
      gap: 10px;
      color: var(--pp-muted);
      font-size: 13px;
      padding: 6px 0;
    }

    .pp-spinner {
      width: 16px;
      height: 16px;
      border: 2px solid var(--pp-border);
      border-top-color: var(--pp-brand);
      border-radius: 50%;
      animation: pp-spin 0.8s linear infinite;
      flex-shrink: 0;
    }

    @keyframes pp-spin {
      to { transform: rotate(360deg); }
    }

    .pp-notice {
      font-size: 12px;
      padding: 8px 12px;
      border-radius: 8px;
      background: var(--pp-warn-bg);
      color: var(--pp-warn-text);
      line-height: 1.5;
    }

    .pp-overview {
      font-size: 13.5px;
      line-height: 1.6;
      color: var(--pp-text);
    }

    .pp-section-label {
      font-size: 12px;
      font-weight: 600;
      color: var(--pp-muted);
      margin-bottom: 6px;
      letter-spacing: 0.02em;
    }

    .pp-issues-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .pp-issue-item {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      font-size: 13px;
      line-height: 1.55;
      padding: 8px 12px;
      border-radius: 8px;
      background: var(--pp-surface);
      border: 1px solid var(--pp-border);
    }

    .pp-issue-num {
      font-size: 11px;
      font-weight: 700;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: var(--pp-warn-bg);
      color: var(--pp-warn-text);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin-top: 2px;
    }

    .pp-code-chip {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      padding: 1px 6px;
      border-radius: 4px;
      background: var(--pp-code-bg);
      color: var(--pp-text);
      margin-right: 6px;
    }

    .pp-fix-point {
      display: inline-block;
      margin-left: 6px;
      font-weight: 500;
      color: var(--pp-brand);
    }

    .pp-suggestions-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
      gap: 12px;
    }

    .pp-sug-card {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid var(--pp-border);
      background: var(--pp-surface);
    }

    .pp-sug-card.recommended {
      background: var(--pp-rec-bg);
      border-color: var(--pp-rec-border);
    }

    .pp-sug-top {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .pp-sug-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }

    .pp-sug-scenario {
      font-size: 12px;
      font-weight: 600;
      color: var(--pp-muted);
    }

    .pp-rec-pill {
      font-size: 11px;
      font-weight: 600;
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--pp-brand);
      color: var(--pp-brand-btn-text);
    }

    .pp-sug-english {
      font-size: 14.5px;
      font-weight: 600;
      line-height: 1.45;
      color: var(--pp-text);
      word-break: break-word;
    }

    .pp-sug-nuance {
      font-size: 12.5px;
      line-height: 1.5;
      color: var(--pp-muted);
    }

    .pp-sug-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      padding-top: 4px;
    }

    .pp-tip-box {
      font-size: 12.5px;
      line-height: 1.55;
      padding: 10px 12px;
      border-radius: 8px;
      background: var(--pp-surface);
      border-left: 3px solid var(--pp-brand);
      color: var(--pp-text);
    }

    .pp-onboarding {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 4px 0;
    }

    .pp-onboarding-row {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      align-items: center;
    }

    .pp-input {
      flex: 1;
      min-width: 240px;
      padding: 7px 10px;
      font-size: 13px;
      border: 1px solid var(--pp-border);
      border-radius: 6px;
      background: var(--pp-bg);
      color: var(--pp-text);
      font-family: inherit;
    }

    .pp-select {
      padding: 7px 10px;
      font-size: 13px;
      border: 1px solid var(--pp-border);
      border-radius: 6px;
      background: var(--pp-bg);
      color: var(--pp-text);
      font-family: inherit;
    }

    .pp-settings-drawer {
      padding: 14px 16px;
      border-bottom: 1px solid var(--pp-border);
      background: var(--pp-surface);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .pp-settings-drawer[hidden] {
      display: none !important;
    }

    .pp-settings-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 10px;
    }

    .pp-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .pp-field-label {
      font-size: 12px;
      font-weight: 600;
      color: var(--pp-text);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .pp-link {
      color: var(--pp-brand);
      text-decoration: none;
      font-weight: 500;
    }

    .pp-link:hover {
      text-decoration: underline;
    }
  `;

  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (typeof text === 'string') el.textContent = text;
    return el;
  }

  function detectGoogleTranslateTheme() {
    try {
      const bg = getComputedStyle(document.body).backgroundColor;
      const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (match) {
        const r = Number(match[1]);
        const g = Number(match[2]);
        const b = Number(match[3]);
        const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        return luminance < 0.45 ? 'dark' : 'light';
      }
    } catch {
      // Ignore style read issues
    }
    return '';
  }

  function syncThemeAttribute() {
    if (!hostEl) return;
    const theme = detectGoogleTranslateTheme();
    if (theme) {
      hostEl.setAttribute('data-page-theme', theme);
    } else {
      hostEl.removeAttribute('data-page-theme');
    }
  }

  function findSourceTextarea() {
    const preferred = document.querySelector('textarea[jsname="BJE2fc"]');
    if (preferred) return preferred;

    const candidates = document.querySelectorAll('c-wiz textarea, main textarea, textarea[aria-label]');
    for (const ta of candidates) {
      if (ta.offsetParent !== null || ta.clientHeight > 0) {
        return ta;
      }
    }
    return null;
  }

  function isTextTranslateMode() {
    try {
      const op = new URL(location.href).searchParams.get('op');
      return !op || op === 'translate';
    } catch {
      return true;
    }
  }

  /**
   * Finds the two-column translation panel wrapper so the card mounts cleanly right underneath
   * both the source English box and the translated Chinese box.
   */
  function findMountAnchor(textarea) {
    if (!textarea) return null;

    const viewportWidth = Math.max(document.documentElement.clientWidth, 600);
    let node = textarea.parentElement;
    let bestRow = null;

    while (node && node !== document.body && node.tagName !== 'MAIN' && node.tagName !== 'C-WIZ') {
      const rect = node.getBoundingClientRect();
      if (rect.width >= Math.min(viewportWidth * 0.62, 720) && rect.height >= 100 && rect.height <= 680) {
        bestRow = node;
      }
      node = node.parentElement;
    }

    if (bestRow && bestRow.parentElement) {
      return { parent: bestRow.parentElement, after: bestRow };
    }

    let fallback = textarea.parentElement;
    for (let i = 0; i < 5 && fallback?.parentElement && fallback.parentElement !== document.body; i++) {
      fallback = fallback.parentElement;
    }
    if (fallback && fallback.parentElement) {
      return { parent: fallback.parentElement, after: fallback };
    }
    return null;
  }

  function ensureCardMounted() {
    const textarea = findSourceTextarea();
    const anchor = findMountAnchor(textarea);

    if (!hostEl) {
      hostEl = document.createElement('div');
      hostEl.id = HOST_ID;
      hostEl.hidden = true;

      shadowRoot = hostEl.attachShadow({ mode: 'open' });
      const styleEl = createEl('style', '', CARD_STYLES);

      const cardEl = createEl('section', 'pp-card');
      const headerEl = createEl('header', 'pp-header');
      const headerLeft = createEl('div', 'pp-header-left');

      const titleEl = createEl('span', 'pp-title');
      const sparkleEl = createEl('span', 'pp-sparkle', '✦');
      const titleTextEl = createEl('span', '', '职场英语地道表达润色');
      titleEl.append(sparkleEl, titleTextEl);

      statusBadgeEl = createEl('span', 'pp-badge', '准备就绪');
      engineTagEl = createEl('span', 'pp-engine-tag', '双引擎');
      headerLeft.append(titleEl, statusBadgeEl, engineTagEl);

      const headerActions = createEl('div', 'pp-header-actions');

      restoreDraftBtnEl = createEl('button', 'pp-btn', '↩ 恢复我的原句');
      restoreDraftBtnEl.type = 'button';
      restoreDraftBtnEl.hidden = true;
      restoreDraftBtnEl.addEventListener('click', () => {
        if (savedOriginalBeforeFillBack) {
          fillTextIntoGoogleTranslate(savedOriginalBeforeFillBack, true);
          savedOriginalBeforeFillBack = '';
          restoreDraftBtnEl.hidden = true;
        }
      });

      refreshBtnEl = createEl('button', 'pp-btn', '↻ 重新润色');
      refreshBtnEl.type = 'button';
      refreshBtnEl.addEventListener('click', () => {
        const textToPolish = savedOriginalBeforeFillBack || getCurrentInputText();
        if (textToPolish) {
          triggerPolish(textToPolish, true);
        }
      });

      settingsBtnEl = createEl(
        'button',
        cachedSettings.apiKey ? 'pp-btn' : 'pp-btn primary',
        cachedSettings.apiKey ? '⚙ 引擎设置' : '⚙ 设置 API Key'
      );
      settingsBtnEl.type = 'button';
      settingsBtnEl.addEventListener('click', () => {
        toggleSettingsDrawer();
      });

      collapseBtnEl = createEl('button', 'pp-btn', '收起 ▴');
      collapseBtnEl.type = 'button';
      collapseBtnEl.addEventListener('click', () => {
        isCollapsed = !isCollapsed;
        cardBodyEl.hidden = isCollapsed;
        if (isCollapsed && settingsDrawerEl) {
          settingsDrawerEl.hidden = true;
          isSettingsOpen = false;
        }
        collapseBtnEl.textContent = isCollapsed ? '展开 ▾' : '收起 ▴';
      });

      headerActions.append(restoreDraftBtnEl, settingsBtnEl, refreshBtnEl, collapseBtnEl);
      headerEl.append(headerLeft, headerActions);

      settingsDrawerEl = createEl('div', 'pp-settings-drawer');
      settingsDrawerEl.hidden = true;

      cardBodyEl = createEl('div', 'pp-body');
      cardEl.append(headerEl, settingsDrawerEl, cardBodyEl);
      shadowRoot.append(styleEl, cardEl);
      rebuildSettingsDrawer();
    }

    if (anchor && hostEl.parentElement !== anchor.parent) {
      anchor.after.insertAdjacentElement('afterend', hostEl);
    } else if (!hostEl.isConnected && document.body) {
      document.body.appendChild(hostEl);
    }

    syncThemeAttribute();
  }

  /**
   * Determines whether the text in Google Translate is an English sentence/phrase draft.
   */
  function isEnglishDraft(rawText) {
    const text = String(rawText || '').trim();
    if (text.length < 4) return false;

    const latinLetters = (text.match(/[A-Za-z]/g) || []).length;
    const cjkChars = (text.match(/[\u4e00-\u9fff]/g) || []).length;

    if (latinLetters < 3) return false;
    if (cjkChars > latinLetters * 0.4) return false;

    try {
      const sl = new URL(location.href).searchParams.get('sl');
      if (sl && sl !== 'en' && sl !== 'auto' && cjkChars > 0) {
        return false;
      }
    } catch {
      // Ignore URL parse error
    }

    // Either at least two words or a single word >= 5 chars with punctuation
    const wordCount = text.split(/\s+/).filter((w) => /[A-Za-z]/.test(w)).length;
    return wordCount >= 2 || text.length >= 8;
  }

  function getCurrentInputText() {
    const textarea = findSourceTextarea();
    if (textarea && typeof textarea.value === 'string' && textarea.value.trim()) {
      return textarea.value.trim();
    }
    try {
      const urlText = new URL(location.href).searchParams.get('text');
      if (urlText && urlText.trim()) return urlText.trim();
    } catch {
      // Ignore
    }
    return '';
  }

  /**
   * Fills a sentence back into Google Translate's source textarea so Google Translate
   * immediately shows the Chinese back-translation on the right!
   */
  function fillTextIntoGoogleTranslate(newText, isRestoringOriginal = false) {
    const textarea = findSourceTextarea();
    if (!textarea) return;

    if (!isRestoringOriginal && !savedOriginalBeforeFillBack && lastResultData?.originalText) {
      savedOriginalBeforeFillBack = lastResultData.originalText;
      if (restoreDraftBtnEl) restoreDraftBtnEl.hidden = false;
    }

    skipNextInputValue = newText.trim();

    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    if (setter) {
      setter.call(textarea, newText);
    } else {
      textarea.value = newText;
    }

    textarea.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
    textarea.focus();
  }

  function schedulePolish(rawText, delayMs) {
    clearTimeout(debounceTimer);

    if (!isTextTranslateMode()) {
      if (hostEl) hostEl.hidden = true;
      return;
    }

    const trimmed = String(rawText || '').trim();
    if (!trimmed) {
      lastPolishedText = '';
      savedOriginalBeforeFillBack = '';
      if (restoreDraftBtnEl) restoreDraftBtnEl.hidden = true;
      if (hostEl) hostEl.hidden = true;
      return;
    }

    if (skipNextInputValue && trimmed === skipNextInputValue) {
      skipNextInputValue = '';
      return;
    }

    if (!isEnglishDraft(trimmed)) {
      if (hostEl && !savedOriginalBeforeFillBack) {
        hostEl.hidden = true;
      }
      return;
    }

    if (!autoTriggerEnabled) {
      ensureCardMounted();
      hostEl.hidden = false;
      renderManualTriggerPrompt(trimmed);
      return;
    }

    if (trimmed === lastPolishedText) {
      return;
    }

    debounceTimer = setTimeout(() => {
      triggerPolish(trimmed, false);
    }, delayMs);
  }

  function renderManualTriggerPrompt(text) {
    statusBadgeEl.className = 'pp-badge';
    statusBadgeEl.textContent = '待手动触发';
    const row = createEl('div', 'pp-onboarding-row');
    const hint = createEl('span', 'pp-sug-nuance', '已关闭自动润色，点击按钮分析当前英文草稿：');
    const btn = createEl('button', 'pp-btn primary', '✦ 立即润色此句');
    btn.type = 'button';
    btn.addEventListener('click', () => triggerPolish(text, true));
    row.append(hint, btn);
    cardBodyEl.replaceChildren(row);
  }

  async function triggerPolish(text, forceRefresh) {
    const normalized = String(text || '').trim();
    if (!normalized) return;

    ensureCardMounted();
    hostEl.hidden = false;
    if (isCollapsed) {
      isCollapsed = false;
      cardBodyEl.hidden = false;
      collapseBtnEl.textContent = '收起 ▴';
    }

    if (!forceRefresh) {
      savedOriginalBeforeFillBack = '';
      if (restoreDraftBtnEl) restoreDraftBtnEl.hidden = true;
    }

    currentSourceText = normalized;
    lastPolishedText = normalized;
    const reqId = ++activeRequestId;

    renderLoadingState();

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'POLISH_TEXT',
        payload: { text: normalized, forceRefresh }
      });

      if (reqId !== activeRequestId) return;

      if (!response?.ok) {
        renderErrorOrOnboarding(response?.error || '润色请求失败', response?.code, normalized);
        return;
      }

      lastResultData = response.data;
      renderPolishResult(response.data);
    } catch (err) {
      if (reqId !== activeRequestId) return;
      renderErrorOrOnboarding(
        err instanceof Error ? err.message : '扩展后台连接已刷新，请刷新当前 Google Translate 页面后重试。',
        'EXTENSION_CONTEXT',
        normalized
      );
    }
  }

  function renderLoadingState() {
    statusBadgeEl.className = 'pp-badge';
    statusBadgeEl.textContent = '正在分析语感…';

    const wrap = createEl('div', 'pp-loading');
    const spinner = createEl('div', 'pp-spinner');
    const label = createEl('span', '', '正在检查语法、中式英语并生成职场多场景地道表达…');
    wrap.append(spinner, label);
    cardBodyEl.replaceChildren(wrap);
  }

  function updateSettingsButtonAppearance() {
    if (!settingsBtnEl) return;
    const hasKey = Boolean(cachedSettings.apiKey && cachedSettings.apiKey.trim());
    settingsBtnEl.className = hasKey ? 'pp-btn' : 'pp-btn primary';
    settingsBtnEl.textContent = hasKey ? '⚙ 引擎设置' : '⚙ 设置 API Key';
  }

  function toggleSettingsDrawer(forceOpen) {
    if (!settingsDrawerEl) return;
    isSettingsOpen = typeof forceOpen === 'boolean' ? forceOpen : !isSettingsOpen;
    if (isSettingsOpen && isCollapsed) {
      isCollapsed = false;
      cardBodyEl.hidden = false;
      collapseBtnEl.textContent = '收起 ▴';
    }
    if (isSettingsOpen) {
      rebuildSettingsDrawer();
    }
    settingsDrawerEl.hidden = !isSettingsOpen;
  }

  async function persistSettings(partial) {
    const next = { ...cachedSettings, ...partial };
    cachedSettings = next;
    autoTriggerEnabled = next.autoTrigger !== false;
    updateSettingsButtonAppearance();
    await chrome.storage.local.set({ settings: next });
    try {
      await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', payload: next });
    } catch {
      // Direct storage write above already persisted settings even if SW was asleep
    }
  }

  function rebuildSettingsDrawer() {
    if (!settingsDrawerEl) return;

    const grid = createEl('div', 'pp-settings-grid');

    // Field 1: API Key
    const keyField = createEl('div', 'pp-field');
    const keyLabel = createEl('div', 'pp-field-label');
    keyLabel.appendChild(createEl('span', '', 'Google AI Studio API Key'));
    const getLink = createEl('a', 'pp-link', '免费申请 Key ↗');
    getLink.href = 'https://aistudio.google.com/apikey';
    getLink.target = '_blank';
    getLink.rel = 'noopener noreferrer';
    keyLabel.appendChild(getLink);

    const keyInputWrap = createEl('div', 'pp-onboarding-row');
    const keyInput = createEl('input', 'pp-input');
    keyInput.type = 'password';
    keyInput.placeholder = '粘贴 AIza... 开头的 Gemini API Key（仅保存在本地浏览器）';
    keyInput.value = cachedSettings.apiKey || '';

    const toggleVisBtn = createEl('button', 'pp-btn', '显示');
    toggleVisBtn.type = 'button';
    toggleVisBtn.addEventListener('click', () => {
      const hidden = keyInput.type === 'password';
      keyInput.type = hidden ? 'text' : 'password';
      toggleVisBtn.textContent = hidden ? '隐藏' : '显示';
    });
    keyInputWrap.append(keyInput, toggleVisBtn);
    keyField.append(keyLabel, keyInputWrap);

    // Field 2: Model Selection
    const modelField = createEl('div', 'pp-field');
    const modelLabel = createEl('div', 'pp-field-label', '润色模型与引擎');
    const modelSelect = createEl('select', 'pp-select');
    const modelOptions = [
      { value: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen（推荐：与 Chrome 侧边栏同款）' },
      { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite（极速响应，最省配额）' },
      { value: 'gemini-4-argon', label: 'Gemini 4 Argon（深度推理，适合长邮件）' }
    ];
    for (const opt of modelOptions) {
      const o = createEl('option', '', opt.label);
      o.value = opt.value;
      if ((cachedSettings.cloudModel || 'gemini-4-hydrogen') === opt.value) {
        o.selected = true;
      }
      modelSelect.appendChild(o);
    }
    modelField.append(modelLabel, modelSelect);

    grid.append(keyField, modelField);

    // Field 3: Role Context
    const ctxField = createEl('div', 'pp-field');
    const ctxLabel = createEl('div', 'pp-field-label', '我的职场/专业背景语境（帮助 AI 准确识别行业术语缩写，如 MAT2、NG、QA 等）');
    const ctxInput = createEl('input', 'pp-input');
    ctxInput.type = 'text';
    ctxInput.value = cachedSettings.roleContext || '';
    ctxInput.placeholder = '例如：硬件制造/QA测试工程师，常通过 Teams 和邮件与欧美同事沟通测试与重测问题';
    ctxField.append(ctxLabel, ctxInput);

    // Actions row
    const actionsRow = createEl('div', 'pp-onboarding-row');
    const saveBtn = createEl('button', 'pp-btn primary', '✓ 保存设置并立即润色');
    saveBtn.type = 'button';
    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      saveBtn.textContent = '保存中…';
      await persistSettings({
        apiKey: keyInput.value.trim(),
        cloudModel: modelSelect.value,
        roleContext: ctxInput.value.trim()
      });
      saveBtn.disabled = false;
      saveBtn.textContent = '✓ 已保存';
      toggleSettingsDrawer(false);
      const targetText = savedOriginalBeforeFillBack || getCurrentInputText();
      if (targetText) {
        triggerPolish(targetText, true);
      }
    });

    const closeBtn = createEl('button', 'pp-btn', '关闭设置');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => toggleSettingsDrawer(false));

    const hintSpan = createEl('span', 'pp-sug-nuance', '提示：点击浏览器右上角 🧩 扩展图标也可打开「错题收藏本」与更多设置。');
    actionsRow.append(saveBtn, closeBtn, hintSpan);

    settingsDrawerEl.replaceChildren(grid, ctxField, actionsRow);
  }

  function renderErrorOrOnboarding(errorMessage, errorCode, pendingText) {
    const missingKey = !cachedSettings.apiKey || !cachedSettings.apiKey.trim();
    if (
      errorCode === 'NO_ENGINE_AVAILABLE' ||
      errorCode === 'MISSING_API_KEY' ||
      errorCode === 'INVALID_API_KEY' ||
      (missingKey && errorCode === 'EXTENSION_CONTEXT')
    ) {
      statusBadgeEl.className = 'pp-badge warn';
      statusBadgeEl.textContent = '请配置 API Key';

      const box = createEl('div', 'pp-onboarding');
      const desc = createEl(
        'div',
        'pp-overview',
        errorCode === 'INVALID_API_KEY'
          ? `API Key 验证未通过：${errorMessage}`
          : '首次使用：请在下方填入免费的 Google AI Studio API Key，即可启用与 Chrome 侧边栏同款的 Gemini 4 Hydrogen 地道职场润色（个人日常沟通完全在免费额度内）。'
      );

      const linkWrap = createEl('div', 'pp-sug-nuance');
      linkWrap.append(document.createTextNode('10 秒免费获取：打开 '));
      const link = createEl('a', 'pp-link', 'Google AI Studio (aistudio.google.com/apikey)');
      link.href = 'https://aistudio.google.com/apikey';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      linkWrap.append(link, document.createTextNode(' 点击 Create API key 后粘贴到下方（随时可点右上角「⚙ 引擎设置」修改）：'));

      const inputRow = createEl('div', 'pp-onboarding-row');
      const keyInput = createEl('input', 'pp-input');
      keyInput.type = 'password';
      keyInput.placeholder = '粘贴 AIza... 开头的 Gemini API Key（仅保存在你本地浏览器中）';
      keyInput.value = cachedSettings.apiKey || '';

      const saveBtn = createEl('button', 'pp-btn primary', '保存并立即润色');
      saveBtn.type = 'button';
      saveBtn.addEventListener('click', async () => {
        const val = keyInput.value.trim();
        if (!val) {
          keyInput.focus();
          return;
        }
        saveBtn.disabled = true;
        saveBtn.textContent = '保存中…';
        await persistSettings({ apiKey: val });
        triggerPolish(pendingText, true);
      });

      inputRow.append(keyInput, saveBtn);
      box.append(desc, linkWrap, inputRow);
      cardBodyEl.replaceChildren(box);
      return;
    }

    statusBadgeEl.className = 'pp-badge warn';
    statusBadgeEl.textContent = '请求未完成';
    const errWrap = createEl('div', 'pp-onboarding');
    const errNotice = createEl('div', 'pp-notice', errorMessage);
    const actionRow = createEl('div', 'pp-onboarding-row');
    const openCfgBtn = createEl('button', 'pp-btn', '⚙ 检查 / 修改 API Key');
    openCfgBtn.type = 'button';
    openCfgBtn.addEventListener('click', () => toggleSettingsDrawer(true));
    const retryBtn = createEl('button', 'pp-btn primary', '↻ 重新尝试');
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', () => triggerPolish(pendingText, true));
    actionRow.append(retryBtn, openCfgBtn);
    errWrap.append(errNotice, actionRow);
    cardBodyEl.replaceChildren(errWrap);
  }

  function renderPolishResult(data) {
    engineTagEl.textContent = data.fromCache ? `${data.engineLabel} · 秒开缓存` : data.engineLabel;

    if (data.is_already_natural) {
      statusBadgeEl.className = 'pp-badge ok';
      statusBadgeEl.textContent = '✓ 原句已很地道';
    } else {
      statusBadgeEl.className = 'pp-badge warn';
      statusBadgeEl.textContent = `发现 ${data.issues?.length || 1} 处可优化表达`;
    }

    const fragment = document.createDocumentFragment();

    if (data.fallbackNotice || data.upgradeHint) {
      const notice = createEl('div', 'pp-notice', data.fallbackNotice || data.upgradeHint);
      fragment.appendChild(notice);
    }

    if (data.overall_comment) {
      const overview = createEl('div', 'pp-overview', data.overall_comment);
      fragment.appendChild(overview);
    }

    // Section 1: Problem Diagnosis
    if (Array.isArray(data.issues) && data.issues.length > 0) {
      const issueBlock = createEl('div', '');
      const issueTitle = createEl('div', 'pp-section-label', '问题诊断（为什么不够地道）');
      const ul = createEl('ul', 'pp-issues-list');

      data.issues.forEach((issue, idx) => {
        const li = createEl('li', 'pp-issue-item');
        const num = createEl('span', 'pp-issue-num', String(idx + 1));
        const textWrap = createEl('div', '');

        if (issue.fragment) {
          const chip = createEl('code', 'pp-code-chip', issue.fragment);
          textWrap.appendChild(chip);
        }
        textWrap.appendChild(document.createTextNode(issue.problem || ''));

        if (issue.fix_point) {
          const fixEl = createEl('span', 'pp-fix-point', `→ ${issue.fix_point}`);
          textWrap.appendChild(fixEl);
        }

        li.append(num, textWrap);
        ul.appendChild(li);
      });

      issueBlock.append(issueTitle, ul);
      fragment.appendChild(issueBlock);
    }

    // Section 2: Scenario-based Suggestions
    if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
      const sugSection = createEl('div', '');
      const sugLabel = createEl('div', 'pp-section-label', '推荐地道表达（按沟通场景选择 · 可直接复制或回填核对中文）');
      const grid = createEl('div', 'pp-suggestions-grid');

      data.suggestions.forEach((sug) => {
        const card = createEl('div', sug.recommended ? 'pp-sug-card recommended' : 'pp-sug-card');
        const top = createEl('div', 'pp-sug-top');

        const head = createEl('div', 'pp-sug-header');
        const scenario = createEl('span', 'pp-sug-scenario', sug.scenario);
        head.appendChild(scenario);

        if (sug.recommended) {
          const recPill = createEl('span', 'pp-rec-pill', '首选推荐');
          head.appendChild(recPill);
        }

        const eng = createEl('div', 'pp-sug-english', sug.english);
        top.append(head, eng);

        if (sug.chinese_nuance) {
          const nuance = createEl('div', 'pp-sug-nuance', sug.chinese_nuance);
          top.appendChild(nuance);
        }

        const actions = createEl('div', 'pp-sug-actions');

        // 1. Copy button
        const copyBtn = createEl('button', 'pp-btn primary', '复制英文');
        copyBtn.type = 'button';
        copyBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(sug.english);
            copyBtn.textContent = '✓ 已复制';
            setTimeout(() => {
              copyBtn.textContent = '复制英文';
            }, 1600);
          } catch {
            copyBtn.textContent = '复制失败';
          }
        });

        // 2. Fill-back into Google Translate button
        const fillBtn = createEl('button', 'pp-btn', '⇄ 回填核对中文');
        fillBtn.type = 'button';
        fillBtn.title = '将此句填入左侧 Google Translate 输入框，立刻核对右侧中文翻译是否完全符合本意';
        fillBtn.addEventListener('click', () => {
          fillTextIntoGoogleTranslate(sug.english, false);
          fillBtn.textContent = '✓ 已回填';
          setTimeout(() => {
            fillBtn.textContent = '⇄ 回填核对中文';
          }, 1500);
        });

        // 3. Save to Phrasebook ("原句 vs 地道表达" 错题本)
        const saveBtn = createEl('button', 'pp-btn', '☆ 记入错题本');
        saveBtn.type = 'button';
        saveBtn.addEventListener('click', async () => {
          saveBtn.disabled = true;
          const res = await chrome.runtime.sendMessage({
            type: 'SAVE_PHRASEBOOK_ITEM',
            payload: {
              originalText: data.originalText || currentSourceText,
              polishedText: sug.english,
              scenario: sug.scenario,
              chineseNuance: sug.chinese_nuance,
              issues: data.issues,
              proTip: data.pro_tip,
              engineLabel: data.engineLabel
            }
          });
          saveBtn.disabled = false;
          if (res?.ok) {
            saveBtn.className = 'pp-btn saved';
            saveBtn.textContent = '★ 已收入错题本';
          }
        });

        actions.append(copyBtn, fillBtn, saveBtn);
        card.append(top, actions);
        grid.appendChild(card);
      });

      sugSection.append(sugLabel, grid);
      fragment.appendChild(sugSection);
    }

    // Section 3: Pro Tip
    if (data.pro_tip) {
      const tip = createEl('div', 'pp-tip-box', `💡 ${data.pro_tip}`);
      fragment.appendChild(tip);
    }

    cardBodyEl.replaceChildren(fragment);
  }

  async function init() {
    try {
      const stored = await chrome.storage.local.get('settings');
      if (stored?.settings) {
        cachedSettings = { ...cachedSettings, ...stored.settings };
        autoTriggerEnabled = cachedSettings.autoTrigger !== false;
      }
    } catch {
      // Ignore initial storage read error
    }

    // Listen to storage changes so updating settings in popup or another tab syncs immediately
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.settings?.newValue) {
        cachedSettings = { ...cachedSettings, ...changes.settings.newValue };
        autoTriggerEnabled = cachedSettings.autoTrigger !== false;
        updateSettingsButtonAppearance();
      }
    });

    // Event delegation on document so textarea replacement by Google's SPA never breaks listeners
    document.addEventListener(
      'paste',
      (e) => {
        if (e.target instanceof HTMLTextAreaElement) {
          setTimeout(() => {
            schedulePolish(e.target.value, PASTE_DELAY_MS);
          }, 40);
        }
      },
      true
    );

    document.addEventListener(
      'input',
      (e) => {
        if (e.target instanceof HTMLTextAreaElement) {
          schedulePolish(e.target.value, INPUT_DEBOUNCE_MS);
        }
      },
      true
    );

    // Observe SPA URL/DOM changes (e.g., clicking Clear 'X' button, History items, or theme toggle)
    let lastHref = location.href;
    const observer = new MutationObserver(() => {
      if (location.href !== lastHref) {
        lastHref = location.href;
        const currentText = getCurrentInputText();
        schedulePolish(currentText, INPUT_DEBOUNCE_MS);
      }
      if (hostEl && !hostEl.isConnected && !hostEl.hidden) {
        ensureCardMounted();
      }
      syncThemeAttribute();
    });

    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    }

    // Check if Google Translate already loaded with `?text=...` in URL (just like opening a saved link)
    const initialText = getCurrentInputText();
    if (initialText && isEnglishDraft(initialText)) {
      schedulePolish(initialText, 500);
    }
  }

  init();
})();

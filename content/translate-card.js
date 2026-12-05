/**
 * Phrase Polish — Google Translate Native-Styled Polish Toolbar & Card (Content Script)
 *
 * Key UX Principles:
 * 1. Click-to-Polish by Default: Shows a lightweight, unobtrusive Material action bar
 *    (`✦ 润色地道表达`) matching Google Translate's native `Text / Images / Documents`
 *    buttons — never auto-fires on single-word lookups unless the user clicks (or presses Alt+P).
 * 2. Native Google Translate Typography & Surfaces: Uses Google Sans / Roboto at 14px UI,
 *    15px Chinese explanations, and 18px spacious English sentences inside 8px `#dadce0` cards.
 * 3. Built-in Phrasebook & Settings Drawers: View, search, export Markdown, and backup/restore
 *    JSON phrasebook items right on `translate.google.com`.
 * 4. Pure DOM Construction (`createElement` + `replaceChildren`, zero `innerHTML`) for strict
 *    compatibility with Google Translate's `TrustedTypes` CSP.
 */

(() => {
  if (globalThis.__PHRASE_POLISH_INITIALIZED__) return;
  globalThis.__PHRASE_POLISH_INITIALIZED__ = true;

  const HOST_ID = 'phrase-polish-host';
  const AUTO_DEBOUNCE_MS = 950;

  let hostEl = null;
  let shadowRoot = null;
  let toolbarEl = null;
  let polishTriggerBtn = null;
  let restoreDraftBtn = null;
  let phrasebookToggleBtn = null;
  let settingsToggleBtn = null;

  let settingsDrawerEl = null;
  let phrasebookDrawerEl = null;
  let resultCardEl = null;
  let resultHeaderBadgeEl = null;
  let resultEngineTagEl = null;
  let resultBodyEl = null;

  let debounceTimer = null;
  let activeRequestId = 0;
  let currentDraftText = '';
  let lastPolishedText = '';
  let savedOriginalBeforeFillBack = '';
  let skipNextInputValue = '';
  let activeDrawer = 'none'; // 'none' | 'settings' | 'phrasebook'
  let phrasebookCache = [];
  let pbQuizMode = false;
  let pbFilterDueOnly = false;
  let pbSearchQuery = '';
  let showDiffHighlight = true;
  let diffToggleBtnEl = null;
  let lastResultData = null;

  const EBBINGHAUS_DAYS = [1, 3, 7, 14, 30, 60];

  let cachedSettings = {
    engineMode: 'auto',
    apiKey: '',
    cloudModel: 'gemini-4-hydrogen',
    roleContext: '外企/跨国团队职场沟通（涉及工程、研发、测试 QA/QC 或项目协作，常通过 Teams/Slack 和邮件与同事沟通）',
    triggerMode: 'manual',
    gistToken: '',
    gistId: '',
    gistHtmlUrl: '',
    lastSyncAt: '',
    autoCloudSync: true
  };

  const NATIVE_GT_STYLES = `
    :host {
      --gt-bg-light: #ffffff;
      --gt-bg-dark: #202124;
      --gt-subtle-light: #f8f9fa;
      --gt-subtle-dark: #292a2d;
      --gt-tonal-bg-light: #e8f0fe;
      --gt-tonal-bg-dark: #1f3760;
      --gt-tonal-hover-light: #d2e3fc;
      --gt-tonal-hover-dark: #28477a;
      --gt-tonal-fg-light: #1967d2;
      --gt-tonal-fg-dark: #8ab4f8;
      --gt-border-light: #dadce0;
      --gt-border-dark: #3c4043;
      --gt-rec-border-light: #aecbfa;
      --gt-rec-border-dark: #4c8df6;
      --gt-text-primary-light: #202124;
      --gt-text-primary-dark: #e8eaed;
      --gt-text-body-light: #3c4043;
      --gt-text-body-dark: #bdc1c6;
      --gt-text-muted-light: #5f6368;
      --gt-text-muted-dark: #9aa0a6;
      --gt-ok-bg-light: #e6f4ea;
      --gt-ok-bg-dark: #1e3a28;
      --gt-ok-fg-light: #137333;
      --gt-ok-fg-dark: #81c995;
      --gt-warn-bg-light: #fef7e0;
      --gt-warn-bg-dark: #3b2f13;
      --gt-warn-fg-light: #b06000;
      --gt-warn-fg-dark: #fdd663;
      --gt-del-bg-light: #fce8e6;
      --gt-del-bg-dark: #3c2020;
      --gt-del-fg-light: #c5221f;
      --gt-del-fg-dark: #f28b82;

      --gt-bg: var(--gt-bg-light);
      --gt-subtle: var(--gt-subtle-light);
      --gt-tonal-bg: var(--gt-tonal-bg-light);
      --gt-tonal-hover: var(--gt-tonal-hover-light);
      --gt-tonal-fg: var(--gt-tonal-fg-light);
      --gt-border: var(--gt-border-light);
      --gt-rec-border: var(--gt-rec-border-light);
      --gt-text-primary: var(--gt-text-primary-light);
      --gt-text-body: var(--gt-text-body-light);
      --gt-text-muted: var(--gt-text-muted-light);
      --gt-ok-bg: var(--gt-ok-bg-light);
      --gt-ok-fg: var(--gt-ok-fg-light);
      --gt-warn-bg: var(--gt-warn-bg-light);
      --gt-warn-fg: var(--gt-warn-fg-light);
      --gt-del-bg: var(--gt-del-bg-light);
      --gt-del-fg: var(--gt-del-fg-light);

      color-scheme: light dark;
      display: block;
      width: 100%;
      max-width: 1280px;
      margin: 10px auto 16px;
      box-sizing: border-box;
      font-family: "Google Sans", Roboto, "Noto Sans SC", "PingFang SC", "Microsoft YaHei", Arial, sans-serif;
      font-size: 14px;
      color: var(--gt-text-primary);
    }

    @media (prefers-color-scheme: dark) {
      :host {
        --gt-bg: var(--gt-bg-dark);
        --gt-subtle: var(--gt-subtle-dark);
        --gt-tonal-bg: var(--gt-tonal-bg-dark);
        --gt-tonal-hover: var(--gt-tonal-hover-dark);
        --gt-tonal-fg: var(--gt-tonal-fg-dark);
        --gt-border: var(--gt-border-dark);
        --gt-rec-border: var(--gt-rec-border-dark);
        --gt-text-primary: var(--gt-text-primary-dark);
        --gt-text-body: var(--gt-text-body-dark);
        --gt-text-muted: var(--gt-text-muted-dark);
        --gt-ok-bg: var(--gt-ok-bg-dark);
        --gt-ok-fg: var(--gt-ok-fg-dark);
        --gt-warn-bg: var(--gt-warn-bg-dark);
        --gt-warn-fg: var(--gt-warn-fg-dark);
        --gt-del-bg: var(--gt-del-bg-dark);
        --gt-del-fg: var(--gt-del-fg-dark);
      }
    }

    @supports (color: light-dark(white, black)) {
      :host {
        --gt-bg: light-dark(var(--gt-bg-light), var(--gt-bg-dark));
        --gt-subtle: light-dark(var(--gt-subtle-light), var(--gt-subtle-dark));
        --gt-tonal-bg: light-dark(var(--gt-tonal-bg-light), var(--gt-tonal-bg-dark));
        --gt-tonal-hover: light-dark(var(--gt-tonal-hover-light), var(--gt-tonal-hover-dark));
        --gt-tonal-fg: light-dark(var(--gt-tonal-fg-light), var(--gt-tonal-fg-dark));
        --gt-border: light-dark(var(--gt-border-light), var(--gt-border-dark));
        --gt-rec-border: light-dark(var(--gt-rec-border-light), var(--gt-rec-border-dark));
        --gt-text-primary: light-dark(var(--gt-text-primary-light), var(--gt-text-primary-dark));
        --gt-text-body: light-dark(var(--gt-text-body-light), var(--gt-text-body-dark));
        --gt-text-muted: light-dark(var(--gt-text-muted-light), var(--gt-text-muted-dark));
        --gt-ok-bg: light-dark(var(--gt-ok-bg-light), var(--gt-ok-bg-dark));
        --gt-ok-fg: light-dark(var(--gt-ok-fg-light), var(--gt-ok-fg-dark));
        --gt-warn-bg: light-dark(var(--gt-warn-bg-light), var(--gt-warn-bg-dark));
        --gt-warn-fg: light-dark(var(--gt-warn-fg-light), var(--gt-warn-fg-dark));
        --gt-del-bg: light-dark(var(--gt-del-bg-light), var(--gt-del-bg-dark));
        --gt-del-fg: light-dark(var(--gt-del-fg-light), var(--gt-del-fg-dark));
      }
    }

    :host([data-page-theme="dark"]) {
      color-scheme: dark;
      --gt-bg: var(--gt-bg-dark);
      --gt-subtle: var(--gt-subtle-dark);
      --gt-tonal-bg: var(--gt-tonal-bg-dark);
      --gt-tonal-hover: var(--gt-tonal-hover-dark);
      --gt-tonal-fg: var(--gt-tonal-fg-dark);
      --gt-border: var(--gt-border-dark);
      --gt-rec-border: var(--gt-rec-border-dark);
      --gt-text-primary: var(--gt-text-primary-dark);
      --gt-text-body: var(--gt-text-body-dark);
      --gt-text-muted: var(--gt-text-muted-dark);
      --gt-ok-bg: var(--gt-ok-bg-dark);
      --gt-ok-fg: var(--gt-ok-fg-dark);
      --gt-warn-bg: var(--gt-warn-bg-dark);
      --gt-warn-fg: var(--gt-warn-fg-dark);
      --gt-del-bg: var(--gt-del-bg-dark);
      --gt-del-fg: var(--gt-del-fg-dark);
    }

    :host([data-page-theme="light"]) {
      color-scheme: light;
      --gt-bg: var(--gt-bg-light);
      --gt-subtle: var(--gt-subtle-light);
      --gt-tonal-bg: var(--gt-tonal-bg-light);
      --gt-tonal-hover: var(--gt-tonal-hover-light);
      --gt-tonal-fg: var(--gt-tonal-fg-light);
      --gt-border: var(--gt-border-light);
      --gt-rec-border: var(--gt-rec-border-light);
      --gt-text-primary: var(--gt-text-primary-light);
      --gt-text-body: var(--gt-text-body-light);
      --gt-text-muted: var(--gt-text-muted-light);
      --gt-ok-bg: var(--gt-ok-bg-light);
      --gt-ok-fg: var(--gt-ok-fg-light);
      --gt-warn-bg: var(--gt-warn-bg-light);
      --gt-warn-fg: var(--gt-warn-fg-light);
      --gt-del-bg: var(--gt-del-bg-light);
      --gt-del-fg: var(--gt-del-fg-light);
    }

    :host([data-needs-side-pad="true"]) {
      padding: 0 16px;
    }

    :host([hidden]) {
      display: none !important;
    }

    /* Native Google Translate Action Bar (matches top Text/Images/Documents buttons) */
    .gt-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }

    .gt-toolbar-group {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .gt-btn {
      appearance: none;
      height: 36px;
      padding: 0 15px;
      border-radius: 8px;
      border: 1px solid var(--gt-border);
      background: var(--gt-bg);
      color: var(--gt-tonal-fg);
      font-family: inherit;
      font-size: 14px;
      font-weight: 500;
      letter-spacing: 0.01em;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: background-color 0.15s ease, border-color 0.15s ease;
      white-space: nowrap;
    }

    .gt-btn:hover {
      background: var(--gt-subtle);
    }

    .gt-btn.tonal {
      background: var(--gt-tonal-bg);
      color: var(--gt-tonal-fg);
      border-color: transparent;
    }

    .gt-btn.tonal:hover {
      background: var(--gt-tonal-hover);
    }

    .gt-btn.neutral {
      color: var(--gt-text-body);
    }

    .gt-btn.saved {
      background: var(--gt-ok-bg);
      color: var(--gt-ok-fg);
      border-color: transparent;
    }

    .gt-btn.compact {
      height: 32px;
      padding: 0 12px;
      font-size: 13.5px;
    }

    .gt-btn[hidden] {
      display: none !important;
    }

    .gt-kbd {
      font-size: 12px;
      font-weight: 400;
      opacity: 0.78;
      margin-left: 2px;
    }

    /* Native Google Translate Card Surface (8px radius, 1px #dadce0 border) */
    .gt-surface {
      background: var(--gt-bg);
      border: 1px solid var(--gt-border);
      border-radius: 8px;
      box-shadow: 0 1px 2px 0 rgba(60, 64, 67, 0.12);
      overflow: hidden;
      margin-bottom: 12px;
    }

    .gt-surface[hidden] {
      display: none !important;
    }

    .gt-card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 20px;
      border-bottom: 1px solid var(--gt-border);
      background: var(--gt-subtle);
      flex-wrap: wrap;
    }

    .gt-card-header-left {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .gt-card-title {
      font-size: 15px;
      font-weight: 500;
      color: var(--gt-text-primary);
    }

    .gt-pill {
      font-size: 13px;
      font-weight: 500;
      padding: 2px 10px;
      border-radius: 999px;
      background: var(--gt-tonal-bg);
      color: var(--gt-tonal-fg);
    }

    .gt-pill.ok {
      background: var(--gt-ok-bg);
      color: var(--gt-ok-fg);
    }

    .gt-pill.warn {
      background: var(--gt-warn-bg);
      color: var(--gt-warn-fg);
    }

    .gt-meta-tag {
      font-size: 13px;
      color: var(--gt-text-muted);
    }

    .gt-card-body {
      padding: 20px 24px;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }

    .gt-loading {
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: 15px;
      color: var(--gt-text-muted);
      padding: 8px 0;
    }

    .gt-spinner {
      width: 18px;
      height: 18px;
      border: 2px solid var(--gt-border);
      border-top-color: var(--gt-tonal-fg);
      border-radius: 50%;
      animation: gt-spin 0.8s linear infinite;
      flex-shrink: 0;
    }

    @keyframes gt-spin {
      to { transform: rotate(360deg); }
    }

    .gt-overview {
      font-size: 15px;
      line-height: 1.65;
      color: var(--gt-text-body);
    }

    .gt-section-heading {
      font-size: 14px;
      font-weight: 500;
      color: var(--gt-text-muted);
      margin-bottom: 10px;
    }

    .gt-issues-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .gt-issue-row {
      display: flex;
      align-items: baseline;
      gap: 10px;
      font-size: 15px;
      line-height: 1.65;
      color: var(--gt-text-body);
      padding: 10px 14px;
      border-radius: 8px;
      background: var(--gt-subtle);
    }

    .gt-issue-idx {
      font-size: 13px;
      font-weight: 600;
      color: var(--gt-tonal-fg);
      flex-shrink: 0;
    }

    .gt-code {
      font-family: Roboto Mono, ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 14px;
      padding: 2px 7px;
      border-radius: 4px;
      background: var(--gt-bg);
      border: 1px solid var(--gt-border);
      color: var(--gt-text-primary);
      margin-right: 8px;
    }

    .gt-fix-arrow {
      margin-left: 8px;
      color: var(--gt-tonal-fg);
      font-weight: 500;
    }

    /* Full-width spacious suggestion rows matching Google Translate reading comfort */
    .gt-suggestions-stack {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .gt-sug-row {
      border: 1px solid var(--gt-border);
      border-radius: 8px;
      padding: 16px 20px;
      background: var(--gt-bg);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .gt-sug-row.recommended {
      border-color: var(--gt-rec-border);
      background: var(--gt-subtle);
    }

    .gt-sug-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }

    .gt-sug-scenario {
      font-size: 14px;
      font-weight: 500;
      color: var(--gt-text-muted);
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }

    .gt-sug-english {
      font-size: 18px;
      font-weight: 400;
      line-height: 1.5;
      color: var(--gt-text-primary);
      letter-spacing: 0.005em;
      word-break: break-word;
      padding: 2px 0;
    }

    .gt-sug-nuance {
      font-size: 14px;
      line-height: 1.6;
      color: var(--gt-text-muted);
    }

    .gt-sug-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      margin-top: 4px;
    }

    .gt-tip {
      font-size: 14px;
      line-height: 1.65;
      color: var(--gt-text-body);
      padding: 12px 16px;
      border-radius: 8px;
      background: var(--gt-subtle);
      border-left: 3px solid var(--gt-tonal-fg);
    }

    /* Settings & Phrasebook Drawers */
    .gt-drawer-body {
      padding: 18px 24px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .gt-form-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 14px;
    }

    .gt-field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .gt-label {
      font-size: 14px;
      font-weight: 500;
      color: var(--gt-text-body);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .gt-input,
    .gt-select {
      height: 38px;
      padding: 0 12px;
      font-family: inherit;
      font-size: 14px;
      color: var(--gt-text-primary);
      background: var(--gt-bg);
      border: 1px solid var(--gt-border);
      border-radius: 8px;
      flex: 1;
      min-width: 200px;
    }

    .gt-row {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .gt-link {
      color: var(--gt-tonal-fg);
      text-decoration: none;
      font-weight: 500;
    }

    .gt-link:hover {
      text-decoration: underline;
    }

    .gt-notice {
      font-size: 14px;
      line-height: 1.6;
      padding: 12px 16px;
      border-radius: 8px;
      background: var(--gt-warn-bg);
      color: var(--gt-warn-fg);
    }

    /* Inline Phrasebook Items */
    .gt-pb-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-height: 420px;
      overflow-y: auto;
    }

    .gt-pb-item {
      border: 1px solid var(--gt-border);
      border-radius: 8px;
      padding: 14px 16px;
      background: var(--gt-subtle);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .gt-pb-orig {
      font-size: 14.5px;
      color: var(--gt-text-muted);
    }

    .gt-pb-good {
      font-size: 16.5px;
      font-weight: 500;
      color: var(--gt-text-primary);
      transition: filter 0.18s ease;
    }

    .gt-pb-good.masked {
      filter: blur(6px);
      cursor: pointer;
      user-select: none;
    }

    /* Word-level Inline Diff & Ebbinghaus Due Dot */
    .gt-due-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #ea8600;
      display: inline-block;
      flex-shrink: 0;
    }

    .gt-diff-line {
      font-size: 14px;
      line-height: 1.65;
      color: var(--gt-text-muted);
      padding: 6px 10px;
      border-radius: 6px;
      background: var(--gt-subtle);
      border: 1px dashed var(--gt-border);
      word-break: break-word;
    }

    .gt-diff-label {
      font-size: 13px;
      font-weight: 500;
      color: var(--gt-text-muted);
      margin-right: 6px;
    }

    .gt-diff-del {
      background: var(--gt-del-bg);
      color: var(--gt-del-fg);
      text-decoration: line-through;
      padding: 1px 5px;
      border-radius: 4px;
      margin: 0 2px;
    }

    .gt-diff-ins {
      background: var(--gt-ok-bg);
      color: var(--gt-ok-fg);
      text-decoration: none;
      font-weight: 500;
      padding: 1px 5px;
      border-radius: 4px;
      margin: 0 2px;
    }

    .gt-divider {
      height: 1px;
      background: var(--gt-border);
      margin: 4px 0;
    }
  `;

  function createEl(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (typeof text === 'string') node.textContent = text;
    return node;
  }

  function detectGoogleTranslateTheme() {
    try {
      const bg = getComputedStyle(document.body).backgroundColor;
      const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (match) {
        const luminance = (0.299 * Number(match[1]) + 0.587 * Number(match[2]) + 0.114 * Number(match[3])) / 255;
        return luminance < 0.45 ? 'dark' : 'light';
      }
    } catch {
      // Ignore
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
      if (ta.offsetParent !== null || ta.clientHeight > 0) return ta;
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
      const parentStyle = getComputedStyle(bestRow.parentElement);
      const hasParentPad = parseFloat(parentStyle.paddingLeft || '0') >= 12;
      return { parent: bestRow.parentElement, after: bestRow, needsSidePad: !hasParentPad };
    }

    let fallback = textarea.parentElement;
    for (let i = 0; i < 5 && fallback?.parentElement && fallback.parentElement !== document.body; i++) {
      fallback = fallback.parentElement;
    }
    if (fallback && fallback.parentElement) {
      return { parent: fallback.parentElement, after: fallback, needsSidePad: true };
    }
    return null;
  }

  function isChineseDominant(text) {
    const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
    const latin = (text.match(/[A-Za-z]/g) || []).length;
    return cjk >= 2 && cjk > latin * 0.5;
  }

  function getCurrentInputText() {
    const textarea = findSourceTextarea();
    if (textarea && typeof textarea.value === 'string') {
      return textarea.value.trim();
    }
    try {
      const urlText = new URL(location.href).searchParams.get('text');
      if (urlText) return urlText.trim();
    } catch {
      // Ignore
    }
    return '';
  }

  function isItemDueForReview(item) {
    if (!item?.nextReviewAt) return false;
    const dueTs = Date.parse(item.nextReviewAt);
    return Number.isFinite(dueTs) && dueTs <= Date.now();
  }

  function getDueItemsCount() {
    return phrasebookCache.filter(isItemDueForReview).length;
  }

  /**
   * Word-level LCS diff between original English draft and polished English suggestion.
   */
  function computeWordDiffOps(origStr, newStr) {
    const a = String(origStr || '').trim().split(/\s+/).filter(Boolean);
    const b = String(newStr || '').trim().split(/\s+/).filter(Boolean);
    const m = a.length;
    const n = b.length;
    if (m === 0 || n === 0 || m * n > 6400) return [];

    const norm = (w) => w.replace(/^[.,!?;:"'()]+|[.,!?;:"'()]+$/g, '').toLowerCase();
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (a[i] === b[j] || (norm(a[i]) && norm(a[i]) === norm(b[j]))) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
    }

    const rawOps = [];
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j] || (norm(a[i]) && norm(a[i]) === norm(b[j]))) {
        rawOps.push({ type: 'same', text: b[j] });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        rawOps.push({ type: 'del', text: a[i] });
        i++;
      } else {
        rawOps.push({ type: 'ins', text: b[j] });
        j++;
      }
    }
    while (i < m) rawOps.push({ type: 'del', text: a[i++] });
    while (j < n) rawOps.push({ type: 'ins', text: b[j++] });

    // Merge adjacent identical operation types for cleaner visual chips
    const merged = [];
    for (const op of rawOps) {
      const prev = merged.at(-1);
      if (prev && prev.type === op.type) {
        prev.text += ` ${op.text}`;
      } else {
        merged.push({ ...op });
      }
    }
    return merged;
  }

  function renderWordDiffElement(origStr, newStr) {
    const ops = computeWordDiffOps(origStr, newStr);
    if (!ops.some((op) => op.type !== 'same')) return null;

    const line = createEl('div', 'gt-diff-line');
    line.appendChild(createEl('span', 'gt-diff-label', '改动对比：'));

    ops.forEach((op, idx) => {
      if (idx > 0) line.appendChild(document.createTextNode(' '));
      if (op.type === 'del') {
        line.appendChild(createEl('del', 'gt-diff-del', op.text));
      } else if (op.type === 'ins') {
        line.appendChild(createEl('ins', 'gt-diff-ins', op.text));
      } else {
        line.appendChild(document.createTextNode(op.text));
      }
    });
    return line;
  }

  function ensureMounted() {
    const textarea = findSourceTextarea();
    const anchor = findMountAnchor(textarea);

    if (!hostEl) {
      hostEl = document.createElement('div');
      hostEl.id = HOST_ID;
      hostEl.hidden = true;

      shadowRoot = hostEl.attachShadow({ mode: 'open' });
      const styleEl = createEl('style', '', NATIVE_GT_STYLES);

      // 1. Native Action Toolbar
      toolbarEl = createEl('div', 'gt-toolbar');
      const leftBtns = createEl('div', 'gt-toolbar-group');
      const rightBtns = createEl('div', 'gt-toolbar-group');

      polishTriggerBtn = createEl('button', 'gt-btn tonal');
      polishTriggerBtn.type = 'button';
      updatePolishButtonLabel('');
      polishTriggerBtn.addEventListener('click', () => {
        const text = savedOriginalBeforeFillBack || getCurrentInputText();
        if (text) {
          triggerPolish(text, true);
        }
      });

      restoreDraftBtn = createEl('button', 'gt-btn neutral', '↩ 恢复我的原句');
      restoreDraftBtn.type = 'button';
      restoreDraftBtn.hidden = true;
      restoreDraftBtn.addEventListener('click', () => {
        if (savedOriginalBeforeFillBack) {
          fillTextIntoGoogleTranslate(savedOriginalBeforeFillBack, true);
          savedOriginalBeforeFillBack = '';
          restoreDraftBtn.hidden = true;
        }
      });

      leftBtns.append(polishTriggerBtn, restoreDraftBtn);

      phrasebookToggleBtn = createEl('button', 'gt-btn neutral');
      phrasebookToggleBtn.type = 'button';
      updatePhrasebookCountButton();
      phrasebookToggleBtn.addEventListener('click', () => {
        toggleDrawer('phrasebook');
      });

      settingsToggleBtn = createEl('button', 'gt-btn neutral');
      settingsToggleBtn.type = 'button';
      updateSettingsButtonAppearance();
      settingsToggleBtn.addEventListener('click', () => {
        toggleDrawer('settings');
      });

      rightBtns.append(phrasebookToggleBtn, settingsToggleBtn);
      toolbarEl.append(leftBtns, rightBtns);

      // 2. Settings Drawer
      settingsDrawerEl = createEl('section', 'gt-surface');
      settingsDrawerEl.hidden = true;

      // 3. Phrasebook Drawer
      phrasebookDrawerEl = createEl('section', 'gt-surface');
      phrasebookDrawerEl.hidden = true;

      // 4. Polish Result Card (hidden until user clicks button!)
      resultCardEl = createEl('section', 'gt-surface');
      resultCardEl.hidden = true;

      const cardHeader = createEl('header', 'gt-card-header');
      const cardHeaderLeft = createEl('div', 'gt-card-header-left');
      const cardTitle = createEl('span', 'gt-card-title', '✦ 地道职场表达建议');
      resultHeaderBadgeEl = createEl('span', 'gt-pill', '分析中');
      resultEngineTagEl = createEl('span', 'gt-meta-tag', '');
      cardHeaderLeft.append(cardTitle, resultHeaderBadgeEl, resultEngineTagEl);

      const cardHeaderRight = createEl('div', 'gt-toolbar-group');

      diffToggleBtnEl = createEl('button', 'gt-btn tonal compact', '对比改动: 开');
      diffToggleBtnEl.type = 'button';
      diffToggleBtnEl.addEventListener('click', () => {
        showDiffHighlight = !showDiffHighlight;
        diffToggleBtnEl.className = showDiffHighlight ? 'gt-btn tonal compact' : 'gt-btn neutral compact';
        diffToggleBtnEl.textContent = showDiffHighlight ? '对比改动: 开' : '对比改动: 关';
        if (lastResultData) renderPolishResult(lastResultData);
      });

      const rerunBtn = createEl('button', 'gt-btn neutral compact', '重新生成');
      rerunBtn.type = 'button';
      rerunBtn.addEventListener('click', () => {
        const text = savedOriginalBeforeFillBack || getCurrentInputText();
        if (text) triggerPolish(text, true);
      });

      const hideCardBtn = createEl('button', 'gt-btn neutral compact', '收起');
      hideCardBtn.type = 'button';
      hideCardBtn.addEventListener('click', () => {
        resultCardEl.hidden = true;
      });
      cardHeaderRight.append(diffToggleBtnEl, rerunBtn, hideCardBtn);
      cardHeader.append(cardHeaderLeft, cardHeaderRight);

      resultBodyEl = createEl('div', 'gt-card-body');
      resultCardEl.append(cardHeader, resultBodyEl);

      shadowRoot.append(styleEl, toolbarEl, settingsDrawerEl, phrasebookDrawerEl, resultCardEl);
    }

    if (anchor) {
      hostEl.setAttribute('data-needs-side-pad', String(Boolean(anchor.needsSidePad)));
      if (hostEl.parentElement !== anchor.parent) {
        anchor.after.insertAdjacentElement('afterend', hostEl);
      }
    } else if (!hostEl.isConnected && document.body) {
      hostEl.setAttribute('data-needs-side-pad', 'true');
      document.body.appendChild(hostEl);
    }

    syncThemeAttribute();
  }

  function updatePolishButtonLabel(text) {
    if (!polishTriggerBtn) return;
    const isZh = isChineseDominant(text);
    const labelText = isZh ? '✦ 生成地道职场英文' : '✦ 润色地道表达';
    const mainSpan = createEl('span', '', labelText);
    const kbdSpan = createEl('span', 'gt-kbd', '(Alt+P)');
    polishTriggerBtn.replaceChildren(mainSpan, kbdSpan);
  }

  function updateSettingsButtonAppearance() {
    if (!settingsToggleBtn) return;
    const hasKey = Boolean(cachedSettings.apiKey && cachedSettings.apiKey.trim());
    settingsToggleBtn.className = hasKey ? 'gt-btn neutral' : 'gt-btn tonal';
    settingsToggleBtn.textContent = hasKey ? '设置' : '设置 API Key';
  }

  function updatePhrasebookCountButton() {
    if (!phrasebookToggleBtn) return;
    const dueCount = getDueItemsCount();
    if (dueCount > 0) {
      const dot = createEl('span', 'gt-due-dot');
      dot.title = `艾宾浩斯遗忘曲线提醒：今日有 ${dueCount} 条易错表达待复习`;
      const txt = createEl('span', '', `错题本 (${phrasebookCache.length} · 待复习 ${dueCount})`);
      phrasebookToggleBtn.replaceChildren(dot, txt);
    } else {
      phrasebookToggleBtn.replaceChildren(document.createTextNode(`错题本 (${phrasebookCache.length})`));
    }
  }

  function toggleDrawer(which) {
    ensureMounted();
    if (activeDrawer === which) {
      activeDrawer = 'none';
      settingsDrawerEl.hidden = true;
      phrasebookDrawerEl.hidden = true;
      return;
    }

    activeDrawer = which;
    if (which === 'settings') {
      phrasebookDrawerEl.hidden = true;
      renderSettingsDrawer();
      settingsDrawerEl.hidden = false;
    } else if (which === 'phrasebook') {
      settingsDrawerEl.hidden = true;
      renderPhrasebookDrawer();
      phrasebookDrawerEl.hidden = false;
    }
  }

  async function persistSettings(partial) {
    const next = { ...cachedSettings, ...partial };
    cachedSettings = next;
    updateSettingsButtonAppearance();
    await chrome.storage.local.set({ settings: next });
    try {
      await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', payload: next });
    } catch {
      // Direct storage write already persisted settings
    }
  }

  function renderSettingsDrawer() {
    const header = createEl('header', 'gt-card-header');
    header.append(
      createEl('span', 'gt-card-title', '引擎与职场语境设置'),
      (() => {
        const closeBtn = createEl('button', 'gt-btn neutral compact', '关闭');
        closeBtn.type = 'button';
        closeBtn.addEventListener('click', () => toggleDrawer('settings'));
        return closeBtn;
      })()
    );

    const body = createEl('div', 'gt-drawer-body');
    const grid = createEl('div', 'gt-form-grid');

    // API Key field
    const keyField = createEl('div', 'gt-field');
    const keyLabel = createEl('div', 'gt-label');
    keyLabel.appendChild(createEl('span', '', 'Google AI Studio API Key'));
    const keyLink = createEl('a', 'gt-link', '免费申请 Key ↗');
    keyLink.href = 'https://aistudio.google.com/apikey';
    keyLink.target = '_blank';
    keyLink.rel = 'noopener noreferrer';
    keyLabel.appendChild(keyLink);

    const keyRow = createEl('div', 'gt-row');
    const keyInput = createEl('input', 'gt-input');
    keyInput.type = 'password';
    keyInput.placeholder = '粘贴 AIza... 开头的 API Key（仅保存在本地浏览器）';
    keyInput.value = cachedSettings.apiKey || '';

    const showBtn = createEl('button', 'gt-btn neutral', '显示');
    showBtn.type = 'button';
    showBtn.addEventListener('click', () => {
      const hidden = keyInput.type === 'password';
      keyInput.type = hidden ? 'text' : 'password';
      showBtn.textContent = hidden ? '隐藏' : '显示';
    });
    keyRow.append(keyInput, showBtn);
    keyField.append(keyLabel, keyRow);

    // Model + Trigger Mode
    const modelField = createEl('div', 'gt-field');
    modelField.appendChild(createEl('div', 'gt-label', 'Gemini 云端模型'));
    const modelSelect = createEl('select', 'gt-select');
    for (const opt of [
      { value: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen（推荐：与 Chrome 侧边栏同款）' },
      { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite（极速响应，最省配额）' },
      { value: 'gemini-4-argon', label: 'Gemini 4 Argon（深度推理，适合长邮件）' }
    ]) {
      const o = createEl('option', '', opt.label);
      o.value = opt.value;
      o.selected = (cachedSettings.cloudModel || 'gemini-4-hydrogen') === opt.value;
      modelSelect.appendChild(o);
    }
    modelField.appendChild(modelSelect);

    grid.append(keyField, modelField);

    // Role Context + Trigger Mode row
    const ctxField = createEl('div', 'gt-field');
    ctxField.appendChild(createEl('div', 'gt-label', '我的职场/专业背景语境（帮助 AI 准确识别行业缩写，如 MAT2、NG、QA 等）'));
    const ctxInput = createEl('input', 'gt-input');
    ctxInput.type = 'text';
    ctxInput.value = cachedSettings.roleContext || '';
    ctxInput.placeholder = '例如：硬件制造/QA测试工程师，常通过 Teams 和邮件与欧美同事沟通测试与重测问题';
    ctxField.appendChild(ctxInput);

    const modeField = createEl('div', 'gt-field');
    modeField.appendChild(createEl('div', 'gt-label', '触发方式'));
    const modeSelect = createEl('select', 'gt-select');
    for (const opt of [
      { value: 'manual', label: '点击「✦ 润色地道表达」按钮时才触发（推荐：查单词不打扰）' },
      { value: 'auto', label: '输入英文句子后自动触发润色' }
    ]) {
      const o = createEl('option', '', opt.label);
      o.value = opt.value;
      o.selected = (cachedSettings.triggerMode || 'manual') === opt.value;
      modeSelect.appendChild(o);
    }
    modeField.appendChild(modeSelect);

    const footer = createEl('div', 'gt-row');
    const saveBtn = createEl('button', 'gt-btn tonal', '保存设置');
    saveBtn.type = 'button';

    // Cloud Sync (Private GitHub Gist) Section
    const divider = createEl('div', 'gt-divider');
    const syncGrid = createEl('div', 'gt-form-grid');

    const tokenField = createEl('div', 'gt-field');
    const tokenLabel = createEl('div', 'gt-label');
    tokenLabel.appendChild(createEl('span', '', '多端云同步：GitHub Token（仅需 gist 权限）'));
    const tokenLink = createEl('a', 'gt-link', '一键生成 Token ↗');
    tokenLink.href = 'https://github.com/settings/tokens/new?scopes=gist&description=Phrase+Polish+Sync';
    tokenLink.target = '_blank';
    tokenLink.rel = 'noopener noreferrer';
    tokenLabel.appendChild(tokenLink);
    const tokenInput = createEl('input', 'gt-input');
    tokenInput.type = 'password';
    tokenInput.placeholder = 'ghp_...（收藏与复习时自动双向同步到你的私有 Gist）';
    tokenInput.value = cachedSettings.gistToken || '';
    tokenField.append(tokenLabel, tokenInput);

    const gistField = createEl('div', 'gt-field');
    const gistLabel = createEl('div', 'gt-label');
    gistLabel.appendChild(createEl('span', '', '私有 Gist ID（留空自动查找或新建）'));
    if (cachedSettings.gistHtmlUrl) {
      const openGist = createEl('a', 'gt-link', '查看云端笔记 ↗');
      openGist.href = cachedSettings.gistHtmlUrl;
      openGist.target = '_blank';
      openGist.rel = 'noopener noreferrer';
      gistLabel.appendChild(openGist);
    }
    const gistIdInput = createEl('input', 'gt-input');
    gistIdInput.type = 'text';
    gistIdInput.placeholder = '留空即可：第二台电脑只填同一 Token 也会自动发现绑定';
    gistIdInput.value = cachedSettings.gistId || '';
    gistField.append(gistLabel, gistIdInput);

    syncGrid.append(tokenField, gistField);

    const syncStatusText = createEl(
      'span',
      'gt-meta-tag',
      cachedSettings.lastSyncAt ? `上次云同步：${cachedSettings.lastSyncAt.slice(0, 16).replace('T', ' ')}` : ''
    );

    const syncNowBtn = createEl('button', 'gt-btn neutral', '⇄ 保存并立即双向云同步');
    syncNowBtn.type = 'button';
    syncNowBtn.addEventListener('click', async () => {
      syncNowBtn.disabled = true;
      syncNowBtn.textContent = '正在同步…';
      await persistSettings({
        apiKey: keyInput.value.trim(),
        cloudModel: modelSelect.value,
        roleContext: ctxInput.value.trim(),
        triggerMode: modeSelect.value,
        gistToken: tokenInput.value.trim(),
        gistId: gistIdInput.value.trim()
      });
      const res = await chrome.runtime.sendMessage({
        type: 'SYNC_GIST',
        payload: {
          gistToken: tokenInput.value.trim(),
          gistId: gistIdInput.value.trim()
        }
      });
      syncNowBtn.disabled = false;
      if (res?.ok) {
        gistIdInput.value = res.data.gistId || '';
        phrasebookCache = res.data.items || phrasebookCache;
        updatePhrasebookCountButton();
        syncStatusText.textContent = `✓ 已同步 ${res.data.total} 条至私有 Gist`;
        syncNowBtn.textContent = '⇄ 保存并立即双向云同步';
      } else {
        syncStatusText.textContent = `⚠️ ${res?.error || '同步失败'}`;
        syncNowBtn.textContent = '⇄ 重试云同步';
      }
    });

    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      await persistSettings({
        apiKey: keyInput.value.trim(),
        cloudModel: modelSelect.value,
        roleContext: ctxInput.value.trim(),
        triggerMode: modeSelect.value,
        gistToken: tokenInput.value.trim(),
        gistId: gistIdInput.value.trim()
      });
      saveBtn.disabled = false;
      toggleDrawer('settings');
      const text = savedOriginalBeforeFillBack || getCurrentInputText();
      if (text && keyInput.value.trim() && !resultCardEl.hidden) {
        triggerPolish(text, true);
      }
    });
    footer.append(saveBtn, syncNowBtn, syncStatusText);

    body.append(grid, ctxField, modeField, divider, syncGrid, footer);
    settingsDrawerEl.replaceChildren(header, body);
  }

  function renderPhrasebookDrawer() {
    const dueCount = getDueItemsCount();
    const header = createEl('header', 'gt-card-header');
    const left = createEl('div', 'gt-card-header-left');
    left.append(
      createEl('span', 'gt-card-title', `地道表达错题收藏本 (${phrasebookCache.length})`),
      createEl(
        'span',
        'gt-meta-tag',
        cachedSettings.gistId ? '已开启私有 GitHub Gist 多端同步' : '本地存储 · 可在设置中绑定私有 Gist 多端同步'
      )
    );

    const right = createEl('div', 'gt-toolbar-group');

    if (cachedSettings.gistToken) {
      const cloudSyncBtn = createEl('button', 'gt-btn tonal compact', '⇄ 云同步');
      cloudSyncBtn.type = 'button';
      cloudSyncBtn.addEventListener('click', async () => {
        cloudSyncBtn.disabled = true;
        cloudSyncBtn.textContent = '同步中…';
        const res = await chrome.runtime.sendMessage({ type: 'SYNC_GIST', payload: {} });
        cloudSyncBtn.disabled = false;
        if (res?.ok && Array.isArray(res.data?.items)) {
          phrasebookCache = res.data.items;
          updatePhrasebookCountButton();
          renderPhrasebookDrawer();
        } else {
          cloudSyncBtn.textContent = '同步失败';
        }
      });
      right.appendChild(cloudSyncBtn);
    }

    const exportMdBtn = createEl('button', 'gt-btn neutral compact', '导出 Markdown');
    exportMdBtn.type = 'button';
    exportMdBtn.addEventListener('click', () => downloadPhrasebookFile('md'));

    const exportJsonBtn = createEl('button', 'gt-btn neutral compact', '备份 JSON');
    exportJsonBtn.type = 'button';
    exportJsonBtn.addEventListener('click', () => downloadPhrasebookFile('json'));

    const importJsonBtn = createEl('button', 'gt-btn neutral compact', '导入恢复');
    importJsonBtn.type = 'button';
    const hiddenFileInput = document.createElement('input');
    hiddenFileInput.type = 'file';
    hiddenFileInput.accept = '.json,application/json';
    hiddenFileInput.hidden = true;
    hiddenFileInput.addEventListener('change', async () => {
      const file = hiddenFileInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const items = Array.isArray(parsed) ? parsed : parsed?.items;
        const res = await chrome.runtime.sendMessage({ type: 'IMPORT_PHRASEBOOK', payload: { items } });
        if (res?.ok && Array.isArray(res.data)) {
          phrasebookCache = res.data;
          updatePhrasebookCountButton();
          renderPhrasebookDrawer();
        }
      } catch {
        // Ignore invalid JSON file
      }
    });
    importJsonBtn.addEventListener('click', () => hiddenFileInput.click());

    const closeBtn = createEl('button', 'gt-btn neutral compact', '关闭');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => toggleDrawer('phrasebook'));

    right.append(exportMdBtn, exportJsonBtn, importJsonBtn, hiddenFileInput, closeBtn);
    header.append(left, right);

    const body = createEl('div', 'gt-drawer-body');
    const controlsRow = createEl('div', 'gt-row');

    const allFilterBtn = createEl(
      'button',
      !pbFilterDueOnly ? 'gt-btn tonal compact' : 'gt-btn neutral compact',
      `全部 (${phrasebookCache.length})`
    );
    allFilterBtn.type = 'button';
    allFilterBtn.addEventListener('click', () => {
      pbFilterDueOnly = false;
      renderPhrasebookDrawer();
    });

    const dueFilterBtn = createEl(
      'button',
      pbFilterDueOnly ? 'gt-btn tonal compact' : 'gt-btn neutral compact',
      `⏰ 今日待复习 (${dueCount})`
    );
    dueFilterBtn.type = 'button';
    dueFilterBtn.addEventListener('click', () => {
      pbFilterDueOnly = !pbFilterDueOnly;
      if (pbFilterDueOnly) pbQuizMode = true; // Auto-enable recall mask when reviewing due items!
      renderPhrasebookDrawer();
    });

    const searchInput = createEl('input', 'gt-input');
    searchInput.type = 'search';
    searchInput.placeholder = '搜索原句、地道表达或关键词（如 retest、NG）…';
    searchInput.value = pbSearchQuery;

    const quizBtn = createEl(
      'button',
      pbQuizMode ? 'gt-btn tonal compact' : 'gt-btn neutral compact',
      pbQuizMode ? '✓ 遮挡自测中' : '遮挡自测'
    );
    quizBtn.type = 'button';
    quizBtn.addEventListener('click', () => {
      pbQuizMode = !pbQuizMode;
      renderPhrasebookDrawer();
    });

    controlsRow.append(allFilterBtn, dueFilterBtn, searchInput, quizBtn);

    const listEl = createEl('div', 'gt-pb-list');
    const renderItems = () => {
      const q = searchInput.value.trim().toLowerCase();
      pbSearchQuery = searchInput.value;
      let filtered = pbFilterDueOnly ? phrasebookCache.filter(isItemDueForReview) : phrasebookCache;
      if (q) {
        filtered = filtered.filter((item) =>
          [item.originalText, item.polishedText, item.scenario, item.proTip, ...(item.issuesSummary || [])]
            .join(' ')
            .toLowerCase()
            .includes(q)
        );
      }

      if (filtered.length === 0) {
        listEl.replaceChildren(
          createEl(
            'div',
            'gt-sug-nuance',
            phrasebookCache.length === 0
              ? '暂无收藏记录。润色句子后点击任意改写方案下的「记入错题本」，即可在这里随时查阅、自测或导出备份。'
              : pbFilterDueOnly
                ? '🎉 太棒了！今日按艾宾浩斯遗忘曲线到期的表达已全部复习完毕。'
                : '未找到匹配的收藏记录。'
          )
        );
        return;
      }

      const nodes = filtered.map((item) => {
        const isDue = isItemDueForReview(item);
        const stageIdx = Math.min((item.reviewStage || 0) + 1, EBBINGHAUS_DAYS.length - 1);
        const nextDays = EBBINGHAUS_DAYS[stageIdx];

        const card = createEl('div', 'gt-pb-item');
        const top = createEl('div', 'gt-sug-top');
        const leftMeta = createEl('span', 'gt-sug-scenario', item.scenario || '地道表达');
        if (isDue) {
          leftMeta.appendChild(createEl('span', 'gt-pill warn', '待复习'));
        }
        const nextDateStr = item.nextReviewAt ? item.nextReviewAt.slice(0, 10) : '';
        top.append(
          leftMeta,
          createEl(
            'span',
            'gt-meta-tag',
            `已复习 ${item.reviewCount || 0} 次${nextDateStr ? ` · 下次复习 ${nextDateStr}` : ''}`
          )
        );

        const orig = createEl('div', 'gt-pb-orig', `原句：${item.originalText}`);
        const good = createEl('div', pbQuizMode ? 'gt-pb-good masked' : 'gt-pb-good', `地道：${item.polishedText}`);
        if (pbQuizMode) {
          good.title = '点击揭晓地道表达';
          good.addEventListener('click', () => good.classList.toggle('masked'));
        }

        card.append(top, orig, good);
        if (item.proTip) {
          card.appendChild(createEl('div', 'gt-sug-nuance', `💡 ${item.proTip}`));
        }

        const act = createEl('div', 'gt-sug-actions');
        const cpBtn = createEl('button', 'gt-btn tonal compact', '复制');
        cpBtn.type = 'button';
        cpBtn.addEventListener('click', async () => {
          await navigator.clipboard.writeText(item.polishedText);
          cpBtn.textContent = '已复制';
          setTimeout(() => { cpBtn.textContent = '复制'; }, 1300);
        });

        const remBtn = createEl('button', 'gt-btn saved compact', `✓ 记住了 (${nextDays}天后复测)`);
        remBtn.type = 'button';
        remBtn.addEventListener('click', async () => {
          const res = await chrome.runtime.sendMessage({
            type: 'UPDATE_PHRASEBOOK_REVIEW',
            payload: { id: item.id, outcome: 'remembered' }
          });
          if (res?.ok && Array.isArray(res.data)) {
            phrasebookCache = res.data;
            updatePhrasebookCountButton();
            renderPhrasebookDrawer();
          }
        });

        const againBtn = createEl('button', 'gt-btn neutral compact', '↻ 明天再测');
        againBtn.type = 'button';
        againBtn.addEventListener('click', async () => {
          const res = await chrome.runtime.sendMessage({
            type: 'UPDATE_PHRASEBOOK_REVIEW',
            payload: { id: item.id, outcome: 'again' }
          });
          if (res?.ok && Array.isArray(res.data)) {
            phrasebookCache = res.data;
            updatePhrasebookCountButton();
            renderPhrasebookDrawer();
          }
        });

        const delBtn = createEl('button', 'gt-btn neutral compact', '删除');
        delBtn.type = 'button';
        delBtn.addEventListener('click', async () => {
          const res = await chrome.runtime.sendMessage({ type: 'DELETE_PHRASEBOOK_ITEM', payload: { id: item.id } });
          if (res?.ok && Array.isArray(res.data)) {
            phrasebookCache = res.data;
            updatePhrasebookCountButton();
            renderPhrasebookDrawer();
          }
        });

        act.append(cpBtn, remBtn, againBtn, delBtn);
        card.appendChild(act);
        return card;
      });
      listEl.replaceChildren(...nodes);
    };

    searchInput.addEventListener('input', renderItems);
    renderItems();

    body.append(controlsRow, listEl);
    phrasebookDrawerEl.replaceChildren(header, body);
  }

  function downloadPhrasebookFile(format) {
    if (phrasebookCache.length === 0) return;
    const today = new Date().toISOString().slice(0, 10);
    let content = '';
    let mime = 'text/plain;charset=utf-8';
    let ext = 'txt';

    if (format === 'json') {
      content = JSON.stringify({ exportedAt: new Date().toISOString(), items: phrasebookCache }, null, 2);
      mime = 'application/json;charset=utf-8';
      ext = 'json';
    } else {
      const lines = [`# 职场英语地道表达错题本 (${today})`, ''];
      phrasebookCache.forEach((item, idx) => {
        lines.push(`## ${idx + 1}. [${item.scenario || '职场沟通'}] (${(item.createdAt || '').slice(0, 10)})`);
        lines.push(`- **我的原句**：\`${item.originalText}\``);
        lines.push(`- **地道表达**：**${item.polishedText}**`);
        if (item.chineseNuance) lines.push(`- **语感说明**：${item.chineseNuance}`);
        if (item.proTip) lines.push(`- **规律总结**：${item.proTip}`);
        lines.push('');
      });
      content = lines.join('\n');
      mime = 'text/markdown;charset=utf-8';
      ext = 'md';
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `phrase-polish-phrasebook-${today}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function fillTextIntoGoogleTranslate(newText, isRestoringOriginal = false) {
    const textarea = findSourceTextarea();
    if (!textarea) return;

    if (!isRestoringOriginal && !savedOriginalBeforeFillBack && lastResultData?.originalText) {
      savedOriginalBeforeFillBack = lastResultData.originalText;
      if (restoreDraftBtn) restoreDraftBtn.hidden = false;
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

  function handleInputUpdated(rawText) {
    clearTimeout(debounceTimer);

    if (!isTextTranslateMode()) {
      if (hostEl) hostEl.hidden = true;
      return;
    }

    const trimmed = String(rawText || '').trim();
    currentDraftText = trimmed;

    if (!trimmed) {
      lastPolishedText = '';
      savedOriginalBeforeFillBack = '';
      if (restoreDraftBtn) restoreDraftBtn.hidden = true;
      if (resultCardEl) resultCardEl.hidden = true;
      // If there are Ebbinghaus due items today, keep toolbar visible as a gentle review reminder!
      if (getDueItemsCount() > 0) {
        ensureMounted();
        hostEl.hidden = false;
        polishTriggerBtn.hidden = true;
      } else if (hostEl && activeDrawer === 'none') {
        hostEl.hidden = true;
      }
      return;
    }

    if (skipNextInputValue && trimmed === skipNextInputValue) {
      skipNextInputValue = '';
      return;
    }

    ensureMounted();
    hostEl.hidden = false;
    polishTriggerBtn.hidden = false;
    updatePolishButtonLabel(trimmed);

    // If user changed the input text in manual mode, collapse previous stale result card cleanly
    if (trimmed !== lastPolishedText && (cachedSettings.triggerMode || 'manual') === 'manual') {
      if (resultCardEl) resultCardEl.hidden = true;
      savedOriginalBeforeFillBack = '';
      if (restoreDraftBtn) restoreDraftBtn.hidden = true;
      return;
    }

    // Optional auto-trigger mode (only if user explicitly switched triggerMode to 'auto' AND >= 2 words)
    if (cachedSettings.triggerMode === 'auto' && trimmed !== lastPolishedText) {
      const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
      if (wordCount >= 2) {
        debounceTimer = setTimeout(() => {
          triggerPolish(trimmed, false);
        }, AUTO_DEBOUNCE_MS);
      }
    }
  }

  async function triggerPolish(text, forceRefresh) {
    const normalized = String(text || '').trim();
    if (!normalized) return;

    ensureMounted();
    hostEl.hidden = false;
    resultCardEl.hidden = false;

    if (!forceRefresh) {
      savedOriginalBeforeFillBack = '';
      if (restoreDraftBtn) restoreDraftBtn.hidden = true;
    }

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
        renderErrorOrOnboarding(response?.error || '润色请求未完成', response?.code, normalized);
        return;
      }

      lastResultData = response.data;
      renderPolishResult(response.data);
    } catch (err) {
      if (reqId !== activeRequestId) return;
      renderErrorOrOnboarding(
        err instanceof Error ? err.message : '扩展刚刚更新，请刷新当前页面后重试。',
        'EXTENSION_CONTEXT',
        normalized
      );
    }
  }

  function renderLoadingState() {
    resultHeaderBadgeEl.className = 'gt-pill';
    resultHeaderBadgeEl.textContent = '正在分析…';
    resultEngineTagEl.textContent = '';

    const wrap = createEl('div', 'gt-loading');
    wrap.append(
      createEl('div', 'gt-spinner'),
      createEl('span', '', '正在结合职场语境分析表达并生成三种场景改写…')
    );
    resultBodyEl.replaceChildren(wrap);
  }

  function renderErrorOrOnboarding(errorMessage, errorCode, pendingText) {
    const missingKey = !cachedSettings.apiKey || !cachedSettings.apiKey.trim();
    if (
      errorCode === 'NO_ENGINE_AVAILABLE' ||
      errorCode === 'MISSING_API_KEY' ||
      errorCode === 'INVALID_API_KEY' ||
      (missingKey && errorCode === 'EXTENSION_CONTEXT')
    ) {
      resultHeaderBadgeEl.className = 'gt-pill warn';
      resultHeaderBadgeEl.textContent = '请先配置 API Key';

      const wrap = createEl('div', 'gt-field');
      const desc = createEl(
        'div',
        'gt-overview',
        errorCode === 'INVALID_API_KEY'
          ? `API Key 验证未通过：${errorMessage}`
          : '首次使用请填入免费的 Google AI Studio API Key，即可调用 Gemini 4 Hydrogen 模型进行地道职场表达润色（个人日常使用完全在免费额度内）。'
      );

      const helpRow = createEl('div', 'gt-sug-nuance');
      helpRow.appendChild(document.createTextNode('获取方式：前往 '));
      const a = createEl('a', 'gt-link', 'Google AI Studio (aistudio.google.com/apikey)');
      a.href = 'https://aistudio.google.com/apikey';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      helpRow.append(a, document.createTextNode(' 创建 Key 后粘贴在下方：'));

      const row = createEl('div', 'gt-row');
      const input = createEl('input', 'gt-input');
      input.type = 'password';
      input.placeholder = '粘贴 AIza... 开头的 Gemini API Key（仅保存在本地浏览器）';
      input.value = cachedSettings.apiKey || '';

      const saveBtn = createEl('button', 'gt-btn tonal', '保存并立即润色');
      saveBtn.type = 'button';
      saveBtn.addEventListener('click', async () => {
        const val = input.value.trim();
        if (!val) {
          input.focus();
          return;
        }
        saveBtn.disabled = true;
        await persistSettings({ apiKey: val });
        saveBtn.disabled = false;
        triggerPolish(pendingText, true);
      });

      row.append(input, saveBtn);
      wrap.append(desc, helpRow, row);
      resultBodyEl.replaceChildren(wrap);
      return;
    }

    resultHeaderBadgeEl.className = 'gt-pill warn';
    resultHeaderBadgeEl.textContent = '请求未完成';
    const notice = createEl('div', 'gt-notice', errorMessage);
    const row = createEl('div', 'gt-row');
    const retryBtn = createEl('button', 'gt-btn tonal', '重试');
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', () => triggerPolish(pendingText, true));
    const cfgBtn = createEl('button', 'gt-btn neutral', '检查 API Key 设置');
    cfgBtn.type = 'button';
    cfgBtn.addEventListener('click', () => toggleDrawer('settings'));
    row.append(retryBtn, cfgBtn);
    resultBodyEl.replaceChildren(notice, row);
  }

  function renderPolishResult(data) {
    resultEngineTagEl.textContent = data.fromCache ? `${data.engineLabel} · 缓存` : data.engineLabel;

    if (data.is_already_natural) {
      resultHeaderBadgeEl.className = 'gt-pill ok';
      resultHeaderBadgeEl.textContent = '✓ 原句表达已很地道';
    } else {
      resultHeaderBadgeEl.className = 'gt-pill';
      resultHeaderBadgeEl.textContent = data.issues?.length ? `${data.issues.length} 处表达优化点` : '推荐地道改写';
    }

    const frag = document.createDocumentFragment();

    if (data.fallbackNotice || data.upgradeHint) {
      frag.appendChild(createEl('div', 'gt-notice', data.fallbackNotice || data.upgradeHint));
    }

    if (data.overall_comment) {
      frag.appendChild(createEl('div', 'gt-overview', data.overall_comment));
    }

    // Issues Diagnosis
    if (Array.isArray(data.issues) && data.issues.length > 0) {
      const sec = createEl('div', '');
      sec.appendChild(createEl('div', 'gt-section-heading', '问题分析'));
      const ul = createEl('ul', 'gt-issues-list');

      data.issues.forEach((issue, idx) => {
        const li = createEl('li', 'gt-issue-row');
        li.appendChild(createEl('span', 'gt-issue-idx', `${idx + 1}.`));
        const content = createEl('div', '');
        if (issue.fragment) {
          content.appendChild(createEl('code', 'gt-code', issue.fragment));
        }
        content.appendChild(document.createTextNode(issue.problem || ''));
        if (issue.fix_point) {
          content.appendChild(createEl('span', 'gt-fix-arrow', `→ ${issue.fix_point}`));
        }
        li.appendChild(content);
        ul.appendChild(li);
      });

      sec.appendChild(ul);
      frag.appendChild(sec);
    }

    // Full-width readable Scenario Suggestions
    if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
      const sec = createEl('div', '');
      sec.appendChild(createEl('div', 'gt-section-heading', '推荐修改方案（按沟通场景选择）'));
      const stack = createEl('div', 'gt-suggestions-stack');

      data.suggestions.forEach((sug, idx) => {
        const row = createEl('div', sug.recommended ? 'gt-sug-row recommended' : 'gt-sug-row');

        const top = createEl('div', 'gt-sug-top');
        const scenWrap = createEl('span', 'gt-sug-scenario', `${idx + 1}. ${sug.scenario}`);
        if (sug.recommended) {
          scenWrap.appendChild(createEl('span', 'gt-pill', '首选推荐'));
        }
        top.appendChild(scenWrap);

        const eng = createEl('div', 'gt-sug-english', sug.english);
        row.append(top, eng);

        // Word-level Inline Diff highlight (when source is English and diff toggle is active)
        const baseOrig = data.originalText || currentDraftText;
        if (showDiffHighlight && baseOrig && !isChineseDominant(baseOrig)) {
          const diffEl = renderWordDiffElement(baseOrig, sug.english);
          if (diffEl) {
            row.appendChild(diffEl);
          }
        }

        if (sug.chinese_nuance) {
          row.appendChild(createEl('div', 'gt-sug-nuance', sug.chinese_nuance));
        }

        const actions = createEl('div', 'gt-sug-actions');

        const copyBtn = createEl('button', 'gt-btn tonal compact', '复制英文');
        copyBtn.type = 'button';
        copyBtn.addEventListener('click', async () => {
          await navigator.clipboard.writeText(sug.english);
          copyBtn.textContent = '✓ 已复制';
          setTimeout(() => { copyBtn.textContent = '复制英文'; }, 1500);
        });

        const fillBtn = createEl('button', 'gt-btn neutral compact', '⇄ 回填核对中文');
        fillBtn.type = 'button';
        fillBtn.addEventListener('click', () => {
          fillTextIntoGoogleTranslate(sug.english, false);
          fillBtn.textContent = '✓ 已回填';
          setTimeout(() => { fillBtn.textContent = '⇄ 回填核对中文'; }, 1500);
        });

        const saveBtn = createEl('button', 'gt-btn neutral compact', '☆ 记入错题本');
        saveBtn.type = 'button';
        saveBtn.addEventListener('click', async () => {
          saveBtn.disabled = true;
          const res = await chrome.runtime.sendMessage({
            type: 'SAVE_PHRASEBOOK_ITEM',
            payload: {
              originalText: data.originalText || currentDraftText,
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
            saveBtn.className = 'gt-btn saved compact';
            saveBtn.textContent = '★ 已收藏';
            const pbRes = await chrome.runtime.sendMessage({ type: 'GET_PHRASEBOOK' });
            if (pbRes?.ok && Array.isArray(pbRes.data)) {
              phrasebookCache = pbRes.data;
              updatePhrasebookCountButton();
              if (activeDrawer === 'phrasebook') renderPhrasebookDrawer();
            }
          }
        });

        actions.append(copyBtn, fillBtn, saveBtn);
        row.appendChild(actions);
        stack.appendChild(row);
      });

      sec.appendChild(stack);
      frag.appendChild(sec);
    }

    if (data.pro_tip) {
      frag.appendChild(createEl('div', 'gt-tip', `💡 ${data.pro_tip}`));
    }

    resultBodyEl.replaceChildren(frag);
  }

  async function init() {
    try {
      const stored = await chrome.storage.local.get(['settings', 'phrasebook']);
      if (stored?.settings) {
        cachedSettings = { ...cachedSettings, ...stored.settings };
      }
      if (Array.isArray(stored?.phrasebook)) {
        phrasebookCache = stored.phrasebook;
      }
    } catch {
      // Ignore storage init error
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local') {
        if (changes.settings?.newValue) {
          cachedSettings = { ...cachedSettings, ...changes.settings.newValue };
          updateSettingsButtonAppearance();
        }
        if (Array.isArray(changes.phrasebook?.newValue)) {
          phrasebookCache = changes.phrasebook.newValue;
          updatePhrasebookCountButton();
          if (activeDrawer === 'phrasebook') renderPhrasebookDrawer();
        }
      }
    });

    // Keyboard shortcut Alt+P to trigger polish immediately
    document.addEventListener('keydown', (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'p') {
        const text = savedOriginalBeforeFillBack || getCurrentInputText();
        if (text) {
          e.preventDefault();
          triggerPolish(text, true);
        }
      }
    });

    document.addEventListener(
      'paste',
      (e) => {
        if (e.target instanceof HTMLTextAreaElement) {
          setTimeout(() => handleInputUpdated(e.target.value), 40);
        }
      },
      true
    );

    document.addEventListener(
      'input',
      (e) => {
        if (e.target instanceof HTMLTextAreaElement) {
          handleInputUpdated(e.target.value);
        }
      },
      true
    );

    let lastHref = location.href;
    const observer = new MutationObserver(() => {
      if (location.href !== lastHref) {
        lastHref = location.href;
        handleInputUpdated(getCurrentInputText());
      }
      if (hostEl && !hostEl.isConnected && !hostEl.hidden) {
        ensureMounted();
      }
      syncThemeAttribute();
    });

    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style']
      });
    }

    const initialText = getCurrentInputText();
    handleInputUpdated(initialText);

    // Silent background Gist pull/merge on page open if token is configured and >10 min since last sync
    if (cachedSettings.gistToken && cachedSettings.autoCloudSync !== false) {
      const lastMs = Date.parse(cachedSettings.lastSyncAt || '') || 0;
      if (Date.now() - lastMs > 10 * 60 * 1000) {
        try {
          const syncRes = await chrome.runtime.sendMessage({ type: 'SYNC_GIST', payload: {} });
          if (syncRes?.ok && Array.isArray(syncRes.data?.items)) {
            phrasebookCache = syncRes.data.items;
            updatePhrasebookCountButton();
            if (!getCurrentInputText() && getDueItemsCount() > 0) {
              handleInputUpdated('');
            }
          }
        } catch {
          // Ignore silent sync error
        }
      }
    }
  }

  init();
})();

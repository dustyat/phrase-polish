/**
 * Phrase Polish — Popup Controller (Phrasebook + Dual-Engine Settings)
 */

const tabBtnPhrasebook = document.getElementById('tab-btn-phrasebook');
const tabBtnSettings = document.getElementById('tab-btn-settings');
const panelPhrasebook = document.getElementById('panel-phrasebook');
const panelSettings = document.getElementById('panel-settings');
const phrasebookCountEl = document.getElementById('phrasebook-count');

const pbSearchInput = document.getElementById('pb-search');
const pbDueOnlyToggle = document.getElementById('pb-due-only');
const pbDueLabel = document.getElementById('pb-due-label');
const pbQuizToggle = document.getElementById('pb-quiz-mode');
const pbSyncBtn = document.getElementById('pb-sync-btn');
const pbExportBtn = document.getElementById('pb-export-md');
const pbExportJsonBtn = document.getElementById('pb-export-json');
const pbImportJsonBtn = document.getElementById('pb-import-json');
const pbImportFileInput = document.getElementById('pb-import-file');
const pbListEl = document.getElementById('pb-list');

const settingsForm = document.getElementById('settings-form');
const engineModeSelect = document.getElementById('engine-mode');
const apiKeyInput = document.getElementById('api-key');
const toggleKeyVisBtn = document.getElementById('toggle-key-vis');
const cloudModelSelect = document.getElementById('cloud-model');
const localAiBadge = document.getElementById('local-ai-badge');
const localAiDesc = document.getElementById('local-ai-desc');
const roleContextInput = document.getElementById('role-context');
const triggerModeSelect = document.getElementById('trigger-mode');
const gistTokenInput = document.getElementById('gist-token');
const gistIdInput = document.getElementById('gist-id');
const gistSyncNowBtn = document.getElementById('gist-sync-now');
const gistSyncHint = document.getElementById('gist-sync-hint');
const saveToastEl = document.getElementById('save-toast');

const EBBINGHAUS_DAYS = [1, 3, 7, 14, 30, 60];

let allPhrasebookItems = [];
let quizMode = false;
let dueOnlyMode = false;

function isItemDue(item) {
  if (!item?.nextReviewAt) return false;
  const ts = Date.parse(item.nextReviewAt);
  return Number.isFinite(ts) && ts <= Date.now();
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (typeof text === 'string') node.textContent = text;
  return node;
}

function switchTab(target) {
  const isPhrasebook = target === 'phrasebook';
  tabBtnPhrasebook.classList.toggle('active', isPhrasebook);
  tabBtnPhrasebook.setAttribute('aria-selected', String(isPhrasebook));
  tabBtnSettings.classList.toggle('active', !isPhrasebook);
  tabBtnSettings.setAttribute('aria-selected', String(!isPhrasebook));

  panelPhrasebook.hidden = !isPhrasebook;
  panelSettings.hidden = isPhrasebook;
}

function formatShortDate(isoStr) {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

function renderPhrasebook() {
  const dueCount = allPhrasebookItems.filter(isItemDue).length;
  phrasebookCountEl.textContent = dueCount > 0 ? `${allPhrasebookItems.length} · 待复习 ${dueCount}` : String(allPhrasebookItems.length);
  pbDueLabel.textContent = `待复习 (${dueCount})`;

  const query = pbSearchInput.value.trim().toLowerCase();
  let filtered = dueOnlyMode ? allPhrasebookItems.filter(isItemDue) : allPhrasebookItems;
  if (query) {
    filtered = filtered.filter((item) => {
      const haystack = [
        item.originalText,
        item.polishedText,
        item.scenario,
        item.chineseNuance,
        item.proTip,
        ...(item.issuesSummary || [])
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }

  if (filtered.length === 0) {
    const empty = el(
      'div',
      'empty-state',
      allPhrasebookItems.length === 0
        ? '还没有收藏记录。\n在 Google Translate 润色英文句子后，点击「☆ 记入错题本」，即可按艾宾浩斯遗忘曲线定期复盘。'
        : dueOnlyMode
          ? '🎉 今日到期的表达已全部复习完毕！'
          : '没有匹配的收藏条目，请尝试其他关键词。'
    );
    empty.style.whiteSpace = 'pre-line';
    pbListEl.replaceChildren(empty);
    return;
  }

  const cards = filtered.map((item) => {
    const due = isItemDue(item);
    const nextDays = EBBINGHAUS_DAYS[Math.min((item.reviewStage || 0) + 1, EBBINGHAUS_DAYS.length - 1)];
    const card = el('article', 'pb-item');

    const meta = el('div', 'pb-meta');
    const scenario = el('span', 'pb-scenario', `${item.scenario || '地道表达'}${due ? ' · ⏰ 待复习' : ''}`);
    const nextStr = formatShortDate(item.nextReviewAt);
    const rightMeta = el(
      'span',
      '',
      `已复习 ${item.reviewCount || 0} 次${nextStr ? ` · 下次 ${nextStr}` : ''}`
    );
    meta.append(scenario, rightMeta);

    const origLine = el('div', 'pb-line pb-orig', `原句：${item.originalText}`);
    const goodLine = el(
      'div',
      quizMode ? 'pb-line pb-good masked' : 'pb-line pb-good',
      `地道：${item.polishedText}`
    );
    if (quizMode) {
      goodLine.title = '点击揭晓地道表达';
      goodLine.addEventListener('click', () => {
        goodLine.classList.toggle('masked');
      });
    }

    card.append(meta, origLine, goodLine);

    const noteParts = [];
    if (Array.isArray(item.issuesSummary) && item.issuesSummary.length > 0) {
      noteParts.push(`诊断：${item.issuesSummary.join('；')}`);
    }
    if (item.proTip) {
      noteParts.push(`贴士：${item.proTip}`);
    }
    if (noteParts.length > 0) {
      const notes = el('div', 'pb-notes', noteParts.join(' | '));
      card.appendChild(notes);
    }

    const actions = el('div', 'pb-actions');

    const copyBtn = el('button', 'btn', '复制地道句');
    copyBtn.type = 'button';
    copyBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(item.polishedText);
      copyBtn.textContent = '✓ 已复制';
      setTimeout(() => {
        copyBtn.textContent = '复制地道句';
      }, 1300);
    });

    const reviewBtn = el('button', 'btn primary', `✓ 记住了 (${nextDays}天)`);
    reviewBtn.type = 'button';
    reviewBtn.addEventListener('click', async () => {
      const res = await chrome.runtime.sendMessage({
        type: 'UPDATE_PHRASEBOOK_REVIEW',
        payload: { id: item.id, outcome: 'remembered' }
      });
      if (res?.ok && Array.isArray(res.data)) {
        allPhrasebookItems = res.data;
        renderPhrasebook();
      }
    });

    const againBtn = el('button', 'btn', '↻ 明天再测');
    againBtn.type = 'button';
    againBtn.addEventListener('click', async () => {
      const res = await chrome.runtime.sendMessage({
        type: 'UPDATE_PHRASEBOOK_REVIEW',
        payload: { id: item.id, outcome: 'again' }
      });
      if (res?.ok && Array.isArray(res.data)) {
        allPhrasebookItems = res.data;
        renderPhrasebook();
      }
    });

    const delBtn = el('button', 'btn danger', '删除');
    delBtn.type = 'button';
    delBtn.addEventListener('click', async () => {
      const res = await chrome.runtime.sendMessage({
        type: 'DELETE_PHRASEBOOK_ITEM',
        payload: { id: item.id }
      });
      if (res?.ok && Array.isArray(res.data)) {
        allPhrasebookItems = res.data;
        renderPhrasebook();
      }
    });

    actions.append(copyBtn, reviewBtn, againBtn, delBtn);
    card.appendChild(actions);
    return card;
  });

  pbListEl.replaceChildren(...cards);
}

function exportPhrasebookMarkdown() {
  if (allPhrasebookItems.length === 0) return;

  const today = formatShortDate(new Date().toISOString());
  const lines = [
    `# 职场英语地道表达错题本 (${today})`,
    '',
    `> 共沉淀 **${allPhrasebookItems.length}** 条实战沟通表达对比`,
    ''
  ];

  allPhrasebookItems.forEach((item, index) => {
    lines.push(`## ${index + 1}. [${item.scenario || '职场沟通'}] (${formatShortDate(item.createdAt)})`);
    lines.push(`- **我的原句**：\`${item.originalText}\``);
    lines.push(`- **地道表达**：**${item.polishedText}**`);
    if (item.chineseNuance) {
      lines.push(`- **语感与回译**：${item.chineseNuance}`);
    }
    if (Array.isArray(item.issuesSummary) && item.issuesSummary.length > 0) {
      lines.push(`- **修改要点**：${item.issuesSummary.join('；')}`);
    }
    if (item.proTip) {
      lines.push(`- **规律贴士**：${item.proTip}`);
    }
    lines.push(`- **复习次数**：${item.reviewCount || 0}`);
    lines.push('');
  });

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `phrase-polish-notes-${today}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function initPopup() {
  tabBtnPhrasebook.addEventListener('click', () => switchTab('phrasebook'));
  tabBtnSettings.addEventListener('click', () => switchTab('settings'));

  pbSearchInput.addEventListener('input', () => renderPhrasebook());
  pbDueOnlyToggle.addEventListener('change', () => {
    dueOnlyMode = pbDueOnlyToggle.checked;
    if (dueOnlyMode) {
      quizMode = true;
      pbQuizToggle.checked = true;
    }
    renderPhrasebook();
  });
  pbQuizToggle.addEventListener('change', () => {
    quizMode = pbQuizToggle.checked;
    renderPhrasebook();
  });
  pbSyncBtn.addEventListener('click', async () => {
    pbSyncBtn.disabled = true;
    pbSyncBtn.textContent = '同步中…';
    const res = await chrome.runtime.sendMessage({ type: 'SYNC_GIST', payload: {} });
    pbSyncBtn.disabled = false;
    pbSyncBtn.textContent = '⇄ 云同步';
    if (res?.ok && Array.isArray(res.data?.items)) {
      allPhrasebookItems = res.data.items;
      renderPhrasebook();
    }
  });
  pbExportBtn.addEventListener('click', exportPhrasebookMarkdown);
  pbExportJsonBtn.addEventListener('click', () => {
    if (allPhrasebookItems.length === 0) return;
    const today = formatShortDate(new Date().toISOString());
    const blob = new Blob(
      [JSON.stringify({ exportedAt: new Date().toISOString(), items: allPhrasebookItems }, null, 2)],
      { type: 'application/json;charset=utf-8' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `phrase-polish-backup-${today}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });
  pbImportJsonBtn.addEventListener('click', () => pbImportFileInput.click());
  pbImportFileInput.addEventListener('change', async () => {
    const file = pbImportFileInput.files?.[0];
    if (!file) return;
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      const items = Array.isArray(parsed) ? parsed : parsed?.items;
      const res = await chrome.runtime.sendMessage({ type: 'IMPORT_PHRASEBOOK', payload: { items } });
      if (res?.ok && Array.isArray(res.data)) {
        allPhrasebookItems = res.data;
        renderPhrasebook();
      }
    } catch {
      // Ignore malformed JSON
    }
  });

  toggleKeyVisBtn.addEventListener('click', () => {
    const isPwd = apiKeyInput.type === 'password';
    apiKeyInput.type = isPwd ? 'text' : 'password';
    toggleKeyVisBtn.textContent = isPwd ? '隐藏' : '显示';
  });

  const [settingsRes, pbRes] = await Promise.all([
    chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }),
    chrome.runtime.sendMessage({ type: 'GET_PHRASEBOOK' })
  ]);

  if (pbRes?.ok && Array.isArray(pbRes.data)) {
    allPhrasebookItems = pbRes.data;
  }
  renderPhrasebook();

  if (settingsRes?.ok && settingsRes.data) {
    const { settings, localStatus } = settingsRes.data;
    engineModeSelect.value = settings.engineMode || 'auto';
    apiKeyInput.value = settings.apiKey || '';
    cloudModelSelect.value = settings.cloudModel || 'gemini-4-hydrogen';
    roleContextInput.value = settings.roleContext || '';
    triggerModeSelect.value = settings.triggerMode || 'manual';
    gistTokenInput.value = settings.gistToken || '';
    gistIdInput.value = settings.gistId || '';
    pbSyncBtn.hidden = !settings.gistToken;
    if (settings.lastSyncAt) {
      gistSyncHint.textContent = `上次成功同步：${settings.lastSyncAt.slice(0, 16).replace('T', ' ')}`;
    }

    if (localStatus?.available) {
      localAiBadge.className = 'status-pill ok';
      localAiBadge.textContent = '已就绪';
    } else if (localStatus?.canDownload) {
      localAiBadge.className = 'status-pill';
      localAiBadge.textContent = '未下载模型';
    } else {
      localAiBadge.className = 'status-pill';
      localAiBadge.textContent = '未启用';
    }
    localAiDesc.textContent = localStatus?.reason || '';

    // Auto-focus settings tab whenever API key is not configured yet (unless local Nano is ready)
    if (!settings.apiKey && !localStatus?.available) {
      switchTab('settings');
      apiKeyInput.focus();
    }
  }

  gistSyncNowBtn.addEventListener('click', async () => {
    gistSyncNowBtn.disabled = true;
    gistSyncNowBtn.textContent = '同步中…';
    const res = await chrome.runtime.sendMessage({
      type: 'SYNC_GIST',
      payload: {
        gistToken: gistTokenInput.value.trim(),
        gistId: gistIdInput.value.trim()
      }
    });
    gistSyncNowBtn.disabled = false;
    gistSyncNowBtn.textContent = '⇄ 立即云同步';
    if (res?.ok) {
      gistIdInput.value = res.data.gistId || '';
      allPhrasebookItems = res.data.items || allPhrasebookItems;
      pbSyncBtn.hidden = false;
      gistSyncHint.textContent = `✓ 已成功双向同步 ${res.data.total} 条记录`;
      renderPhrasebook();
    } else {
      gistSyncHint.textContent = `⚠️ ${res?.error || '同步失败'}`;
    }
  });

  settingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      engineMode: engineModeSelect.value,
      apiKey: apiKeyInput.value.trim(),
      cloudModel: cloudModelSelect.value,
      roleContext: roleContextInput.value.trim(),
      triggerMode: triggerModeSelect.value,
      gistToken: gistTokenInput.value.trim(),
      gistId: gistIdInput.value.trim()
    };

    const res = await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', payload });
    if (res?.ok) {
      pbSyncBtn.hidden = !payload.gistToken;
      saveToastEl.textContent = '✓ 设置已保存，在 Google Translate 页面立即生效';
      setTimeout(() => {
        saveToastEl.textContent = '';
      }, 2500);
    }
  });
}

document.addEventListener('DOMContentLoaded', initPopup);

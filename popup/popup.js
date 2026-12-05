/**
 * Phrase Polish — Popup Controller (Phrasebook + Dual-Engine Settings)
 */

const tabBtnPhrasebook = document.getElementById('tab-btn-phrasebook');
const tabBtnSettings = document.getElementById('tab-btn-settings');
const panelPhrasebook = document.getElementById('panel-phrasebook');
const panelSettings = document.getElementById('panel-settings');
const phrasebookCountEl = document.getElementById('phrasebook-count');

const pbSearchInput = document.getElementById('pb-search');
const pbQuizToggle = document.getElementById('pb-quiz-mode');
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
const saveToastEl = document.getElementById('save-toast');

let allPhrasebookItems = [];
let quizMode = false;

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
  phrasebookCountEl.textContent = String(allPhrasebookItems.length);

  const query = pbSearchInput.value.trim().toLowerCase();
  const filtered = query
    ? allPhrasebookItems.filter((item) => {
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
      })
    : allPhrasebookItems;

  if (filtered.length === 0) {
    const empty = el(
      'div',
      'empty-state',
      allPhrasebookItems.length === 0
        ? '还没有收藏记录。\n在 Google Translate 粘贴英文句子后，点击任意地道改写下方的「☆ 记入错题本」，即可沉淀到这里定期复盘。'
        : '没有匹配的收藏条目，请尝试其他关键词。'
    );
    empty.style.whiteSpace = 'pre-line';
    pbListEl.replaceChildren(empty);
    return;
  }

  const cards = filtered.map((item) => {
    const card = el('article', 'pb-item');

    const meta = el('div', 'pb-meta');
    const scenario = el('span', 'pb-scenario', item.scenario || '地道表达');
    const rightMeta = el(
      'span',
      '',
      `${formatShortDate(item.updatedAt || item.createdAt)} · 已复习 ${item.reviewCount || 0} 次`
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

    const reviewBtn = el('button', 'btn', '打卡复习 +1');
    reviewBtn.type = 'button';
    reviewBtn.addEventListener('click', async () => {
      const res = await chrome.runtime.sendMessage({
        type: 'UPDATE_PHRASEBOOK_REVIEW',
        payload: { id: item.id }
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

    actions.append(copyBtn, reviewBtn, delBtn);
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
  pbQuizToggle.addEventListener('change', () => {
    quizMode = pbQuizToggle.checked;
    renderPhrasebook();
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

  settingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      engineMode: engineModeSelect.value,
      apiKey: apiKeyInput.value.trim(),
      cloudModel: cloudModelSelect.value,
      roleContext: roleContextInput.value.trim(),
      triggerMode: triggerModeSelect.value
    };

    const res = await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', payload });
    if (res?.ok) {
      saveToastEl.textContent = '✓ 设置已保存，在 Google Translate 页面立即生效';
      setTimeout(() => {
        saveToastEl.textContent = '';
      }, 2500);
    }
  });
}

document.addEventListener('DOMContentLoaded', initPopup);

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { packageExtension, EXTENSION_RUNTIME_FILES } from '../scripts/package-extension.mjs';
import { compareSemver, bumpPatchSemver } from '../scripts/cws-publish.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.deepEqual(buf.subarray(0, 8), pngSig, `${filePath} is not a valid PNG`);
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', `${filePath} missing IHDR`);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

async function runTests() {
  // 1. Validate manifest.json & referenced files + icon dimensions
  const manifestPath = path.join(rootDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.manifest_version, 3, 'Must be Manifest V3');
  assert.ok(fs.existsSync(path.join(rootDir, manifest.background.service_worker)), 'Service worker missing');
  assert.ok(fs.existsSync(path.join(rootDir, manifest.action.default_popup)), 'Popup HTML missing');

  for (const cs of manifest.content_scripts) {
    for (const jsRel of cs.js) {
      assert.ok(fs.existsSync(path.join(rootDir, jsRel)), `Content script missing: ${jsRel}`);
    }
  }

  for (const [sizeStr, iconRel] of Object.entries(manifest.icons)) {
    const expected = Number(sizeStr);
    const fullIconPath = path.join(rootDir, iconRel);
    assert.ok(fs.existsSync(fullIconPath), `Icon missing: ${iconRel}`);
    const dims = readPngDimensions(fullIconPath);
    assert.equal(dims.width, expected, `Icon ${iconRel} width ${dims.width} !== ${expected}`);
    assert.equal(dims.height, expected, `Icon ${iconRel} height ${dims.height} !== ${expected}`);
  }

  // 2. Verify zero innerHTML / eval / .then() chains in extension JS files
  const jsFiles = [
    'service-worker.js',
    'content/translate-card.js',
    'popup/popup.js'
  ];

  for (const rel of jsFiles) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.ok(!src.includes('.innerHTML'), `${rel} must not use .innerHTML (TrustedTypes & XSS safety)`);
    assert.ok(!src.includes('eval('), `${rel} must not use eval()`);
    assert.ok(!src.includes('.then('), `${rel} must use async/await instead of .then()`);
  }

  // 3. Verify popup.html CSP & accessibility basics
  const popupHtml = fs.readFileSync(path.join(rootDir, 'popup/popup.html'), 'utf8');
  assert.ok(popupHtml.includes('<meta name="color-scheme" content="light dark">'), 'Missing color-scheme meta');
  assert.ok(!/\son\w+\s*=/i.test(popupHtml), 'popup.html must not contain inline event handlers');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(popupHtml), 'popup.html must not contain inline scripts');

  // 4. Functional Smoke Test of service-worker.js Dual-Engine & Phrasebook CRUD
  const localStore = {};
  const sessionStore = {};
  let onMessageHandler = null;
  let onInstalledHandler = null;

  const makeStorageArea = (backing) => ({
    async get(keys) {
      if (!keys) return { ...backing };
      if (typeof keys === 'string') return { [keys]: backing[keys] };
      if (Array.isArray(keys)) {
        const out = {};
        for (const k of keys) out[k] = backing[k];
        return out;
      }
      const out = { ...keys };
      for (const k of Object.keys(keys)) {
        if (k in backing) out[k] = backing[k];
      }
      return out;
    },
    async set(obj) {
      Object.assign(backing, structuredClone(obj));
    },
    async remove(key) {
      delete backing[key];
    }
  });

  let mockFetchImpl = async () => {
    throw new Error('Unexpected fetch');
  };

  const sandbox = {
    console,
    structuredClone,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Promise,
    Date,
    Map,
    Set,
    Number,
    Math,
    JSON,
    Object,
    Array,
    String,
    Boolean,
    Number,
    Error,
    DOMException,
    AbortSignal,
    fetch: (...args) => mockFetchImpl(...args),
    chrome: {
      runtime: {
        onInstalled: { addListener: (fn) => { onInstalledHandler = fn; } },
        onMessage: { addListener: (fn) => { onMessageHandler = fn; } }
      },
      storage: {
        local: makeStorageArea(localStore),
        session: makeStorageArea(sessionStore)
      }
    }
  };
  sandbox.globalThis = sandbox;

  const swCode = fs.readFileSync(path.join(rootDir, 'service-worker.js'), 'utf8');
  vm.createContext(sandbox);
  vm.runInContext(swCode, sandbox, { filename: 'service-worker.js' });

  assert.equal(typeof onInstalledHandler, 'function', 'onInstalled listener registered synchronously');
  assert.equal(typeof onMessageHandler, 'function', 'onMessage listener registered synchronously');

  await onInstalledHandler({ reason: 'install' });

  const sendMessageToSW = (msg) =>
    new Promise((resolve) => {
      const keepOpen = onMessageHandler(msg, {}, (resp) => resolve(resp));
      assert.equal(keepOpen, true, 'onMessage must return true for async sendResponse');
    });

  // Regression test: Fresh install with empty apiKey and LanguageModel in 'downloadable' state
  // must NOT call LanguageModel.create() (which hangs MV3 service workers) and must immediately return NO_ENGINE_AVAILABLE
  let createCalledWhenDownloadable = false;
  sandbox.LanguageModel = {
    async availability() {
      return 'downloadable';
    },
    async create() {
      createCalledWhenDownloadable = true;
      return new Promise(() => {}); // Would hang forever if called
    }
  };

  const freshInstallRes = await sendMessageToSW({
    type: 'POLISH_TEXT',
    payload: { text: 'if MAT2 NG, how many times could be retest?' }
  });
  assert.equal(freshInstallRes.ok, false);
  assert.equal(freshInstallRes.code, 'NO_ENGINE_AVAILABLE');
  assert.equal(createCalledWhenDownloadable, false, 'Must never call LanguageModel.create() when only downloadable');
  delete sandbox.LanguageModel;

  // Save API key
  const saveRes = await sendMessageToSW({
    type: 'SAVE_SETTINGS',
    payload: { apiKey: 'AIzaTestKey123', engineMode: 'auto', cloudModel: 'gemini-4-hydrogen' }
  });
  assert.equal(saveRes.ok, true);

  // Mock Gemini v1/interactions response with steps[].model_output
  mockFetchImpl = async (url, opts) => {
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1/interactions');
    const body = JSON.parse(opts.body);
    assert.equal(body.model, 'gemini-4-hydrogen');
    assert.equal(body.store, false);
    assert.equal(body.response_format.type, 'text');
    assert.equal(body.response_format.mime_type, 'application/json');

    return {
      ok: true,
      status: 200,
      async json() {
        return {
          id: 'inter_123',
          status: 'completed',
          steps: [
            {
              type: 'model_output',
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    is_already_natural: false,
                    overall_comment: '原句缺少系动词且被动分词错误。',
                    issues: [
                      {
                        fragment: 'if MAT2 NG',
                        problem: '缺少动词',
                        fix_point: '改为 if MAT2 fails'
                      }
                    ],
                    suggestions: [
                      {
                        scenario: '地道专业表达',
                        english: 'How many retests are allowed if MAT2 fails?',
                        chinese_nuance: '名词化 retests 更地道',
                        recommended: true
                      }
                    ],
                    pro_tip: '询问次数上限常用 How many X are allowed'
                  })
                }
              ]
            }
          ]
        };
      }
    };
  };

  const polishRes = await sendMessageToSW({
    type: 'POLISH_TEXT',
    payload: { text: 'if MAT2 NG, how many times could be retest?' }
  });
  assert.equal(polishRes.ok, true);
  assert.equal(polishRes.data.engine, 'cloud');
  assert.equal(polishRes.data.suggestions[0].english, 'How many retests are allowed if MAT2 fails?');

  // Verify session cache hit on repeat call
  const cachedRes = await sendMessageToSW({
    type: 'POLISH_TEXT',
    payload: { text: 'if MAT2 NG, how many times could be retest?' }
  });
  assert.equal(cachedRes.ok, true);
  assert.equal(cachedRes.data.fromCache, true);

  // Test Dual-Engine Fallback to Chrome Local Gemini Nano when Cloud API fails
  mockFetchImpl = async () => ({
    ok: false,
    status: 503,
    statusText: 'Service Unavailable',
    async json() {
      return { error: { message: 'Temporary overload' } };
    }
  });

  sandbox.LanguageModel = {
    async availability() {
      return 'available';
    },
    async create() {
      return {
        async prompt() {
          return JSON.stringify({
            is_already_natural: false,
            overall_comment: '本地模型分析完成',
            issues: [],
            suggestions: [
              {
                scenario: '简明日常沟通',
                english: 'If MAT2 fails, how many times can it be retested?',
                chinese_nuance: '自然清晰',
                recommended: true
              }
            ],
            pro_tip: 'be + 过去分词'
          });
        },
        destroy() {}
      };
    }
  };

  const fallbackRes = await sendMessageToSW({
    type: 'POLISH_TEXT',
    payload: { text: 'if MAT2 NG, how many times could be retest?', forceRefresh: true }
  });
  assert.equal(fallbackRes.ok, true);
  assert.equal(fallbackRes.data.engine, 'local');
  assert.ok(fallbackRes.data.fallbackNotice.includes('已自动切换至 Chrome 本地模型兜底'));

  // Test Phrasebook CRUD
  const pbSave = await sendMessageToSW({
    type: 'SAVE_PHRASEBOOK_ITEM',
    payload: {
      originalText: 'if MAT2 NG, how many times could be retest?',
      polishedText: 'How many retests are allowed if MAT2 fails?',
      scenario: '地道专业表达',
      issues: [{ fragment: 'if MAT2 NG', fix_point: '改为 if MAT2 fails' }],
      proTip: '名词化 retest'
    }
  });
  assert.equal(pbSave.ok, true);
  assert.equal(pbSave.data.total, 1);

  const pbReview = await sendMessageToSW({
    type: 'UPDATE_PHRASEBOOK_REVIEW',
    payload: { id: pbSave.data.entry.id }
  });
  assert.equal(pbReview.ok, true);
  assert.equal(pbReview.data[0].reviewCount, 1);

  const pbDelete = await sendMessageToSW({
    type: 'DELETE_PHRASEBOOK_ITEM',
    payload: { id: pbSave.data.entry.id }
  });
  assert.equal(pbDelete.ok, true);
  assert.equal(pbDelete.data.length, 0);

  // Test Phrasebook JSON Import & Default Manual Trigger Mode
  const settingsCheck = await sendMessageToSW({ type: 'GET_SETTINGS' });
  assert.equal(settingsCheck.ok, true);
  assert.equal(settingsCheck.data.settings.triggerMode, 'manual', 'Default trigger mode must be manual');

  const pbImport = await sendMessageToSW({
    type: 'IMPORT_PHRASEBOOK',
    payload: {
      items: [
        {
          id: 'pb_item_1',
          originalText: 'please check attachment',
          polishedText: 'Please find the attached file for your review.',
          scenario: '正式邮件沟通 (Email)'
        }
      ]
    }
  });
  assert.equal(pbImport.ok, true);
  assert.equal(pbImport.data.length, 1);
  assert.equal(pbImport.data[0].reviewStage, 0);

  // Test Ebbinghaus Spaced Repetition ('remembered' advances stage 0 -> 1 [3 days], 'again' resets to stage 0 [1 day])
  const srsStep1 = await sendMessageToSW({
    type: 'UPDATE_PHRASEBOOK_REVIEW',
    payload: { id: 'pb_item_1', outcome: 'remembered' }
  });
  assert.equal(srsStep1.ok, true);
  assert.equal(srsStep1.data[0].reviewStage, 1);
  const diffDays1 = (Date.parse(srsStep1.data[0].nextReviewAt) - Date.now()) / 86_400_000;
  assert.ok(diffDays1 > 2.8 && diffDays1 <= 3.1, `Expected ~3 days next review, got ${diffDays1}`);

  const srsAgain = await sendMessageToSW({
    type: 'UPDATE_PHRASEBOOK_REVIEW',
    payload: { id: 'pb_item_1', outcome: 'again' }
  });
  assert.equal(srsAgain.ok, true);
  assert.equal(srsAgain.data[0].reviewStage, 0);

  // Test Bidirectional Private GitHub Gist Sync (auto-discovery + merge + tombstones)
  let gistPatchedPayload = null;
  mockFetchImpl = async (url, opts) => {
    if (url === 'https://api.github.com/gists?per_page=50' && opts.method === 'GET') {
      return {
        ok: true,
        status: 200,
        async json() {
          return [{ id: 'gist_abc123', files: { 'phrase-polish-sync.json': {} } }];
        }
      };
    }
    if (url === 'https://api.github.com/gists/gist_abc123' && opts.method === 'GET') {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            id: 'gist_abc123',
            html_url: 'https://gist.github.com/dustyat/gist_abc123',
            files: {
              'phrase-polish-sync.json': {
                content: JSON.stringify({
                  version: 1,
                  items: [
                    {
                      id: 'pb_remote_1',
                      originalText: 'wait your reply',
                      polishedText: 'Looking forward to hearing from you.',
                      scenario: '正式邮件沟通 (Email)',
                      createdAt: '2026-12-01T00:00:00Z'
                    }
                  ],
                  deletedIds: []
                })
              }
            }
          };
        }
      };
    }
    if (url === 'https://api.github.com/gists/gist_abc123' && opts.method === 'PATCH') {
      gistPatchedPayload = JSON.parse(opts.body);
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            id: 'gist_abc123',
            html_url: 'https://gist.github.com/dustyat/gist_abc123'
          };
        }
      };
    }
    throw new Error(`Unexpected URL in Gist test: ${url}`);
  };

  const gistSyncRes = await sendMessageToSW({
    type: 'SYNC_GIST',
    payload: { gistToken: 'ghp_testToken123', gistId: '' }
  });
  assert.equal(gistSyncRes.ok, true);
  assert.equal(gistSyncRes.data.gistId, 'gist_abc123');
  assert.equal(gistSyncRes.data.total, 2, 'Local and remote Gist items must merge to 2 items');
  assert.ok(gistPatchedPayload.files['phrase-polish-notes.md'].content.includes('Looking forward to hearing from you.'));

  // 5. Verify ZIP Packager & Semver helpers for Chrome Web Store release automation
  assert.equal(compareSemver('1.0.1', '1.0.0'), 1);
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('1.0.0', '1.2.0'), -1);
  assert.equal(bumpPatchSemver('1.0.0'), '1.0.1');

  const pkgInfo = packageExtension();
  assert.equal(pkgInfo.fileCount, EXTENSION_RUNTIME_FILES.length);
  assert.ok(fs.existsSync(pkgInfo.versionedZipPath), 'Versioned ZIP was not created');
  const zipBytes = fs.readFileSync(pkgInfo.versionedZipPath);
  assert.equal(zipBytes.readUInt32LE(0), 0x04034b50, 'Invalid PKZIP signature');
  const zipAscii = zipBytes.toString('utf8');
  assert.ok(zipAscii.includes('manifest.json'), 'ZIP missing manifest.json');
  assert.ok(!zipAscii.includes('CHROMEWEBSTORE.md'), 'ZIP must exclude CHROMEWEBSTORE.md');
  assert.ok(!zipAscii.includes('verify-extension.mjs'), 'ZIP must exclude test files');

  console.log('ALL EXTENSION CHECKS & SMOKE TESTS PASSED!');
}

await runTests();

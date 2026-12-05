/**
 * Chrome Web Store API v2 Automated Uploader & Publisher (`chromewebstore.googleapis.com/v2`)
 *
 * Environment variables required for live publishing:
 * - CWS_PUBLISHER_ID
 * - CWS_EXTENSION_ID
 * - CWS_CLIENT_ID
 * - CWS_CLIENT_SECRET
 * - CWS_REFRESH_TOKEN
 *
 * Flags:
 * - `--allow-missing-secrets`: Exit 0 with setup instructions when secrets are not configured yet
 * - `--auto-bump-if-needed`: Automatically increment patch version in manifest.json & repackage
 *   if the current manifest version is <= the version already on Chrome Web Store
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageExtension, ROOT_DIR } from './package-extension.mjs';

const args = new Set(process.argv.slice(2));
const allowMissingSecrets = args.has('--allow-missing-secrets');
const autoBumpIfNeeded = args.has('--auto-bump-if-needed');

function appendSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    fs.appendFileSync(summaryPath, `${markdown}\n`, 'utf8');
  }
}

function writeGitHubOutput(key, value) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) {
    fs.appendFileSync(outputPath, `${key}=${value}\n`, 'utf8');
  }
}

export function compareSemver(a, b) {
  const pa = String(a || '0.0.0').split('.').map((n) => Number(n) || 0);
  const pb = String(b || '0.0.0').split('.').map((n) => Number(n) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function bumpPatchSemver(ver) {
  const parts = String(ver || '1.0.0').split('.').map((n) => Number(n) || 0);
  while (parts.length < 3) parts.push(0);
  parts[2] += 1;
  return `${parts[0]}.${parts[1]}.${parts[2]}`;
}

export function updateProjectVersion(newVersion) {
  const manifestPath = path.join(ROOT_DIR, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.version = newVersion;
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const pkgPath = path.join(ROOT_DIR, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    pkg.version = newVersion;
    fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  }

  const cwsDocPath = path.join(ROOT_DIR, 'CHROMEWEBSTORE.md');
  if (fs.existsSync(cwsDocPath)) {
    const today = new Date().toISOString().split('T')[0];
    let doc = fs.readFileSync(cwsDocPath, 'utf8');
    doc = doc.replace(/^> Last Updated: .*$/m, `> Last Updated: ${today}`);
    const row = `| ${newVersion} | ${today} | Automated update release v${newVersion}. | Submitted |`;
    if (!doc.includes(`| ${newVersion} |`)) {
      doc = doc.replace(
        /(\| Version \| Date \| Changes \| Status \|\r?\n\|[-| ]+\|\r?\n)/,
        `$1${row}\n`
      );
    }
    fs.writeFileSync(cwsDocPath, doc, 'utf8');
  }
}

async function fetchAccessToken({ clientId, clientSecret, refreshToken }) {
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  });

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(15000)
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`OAuth2 token refresh failed (${resp.status}): ${errText}`);
  }

  const data = await resp.json();
  if (!data.access_token) {
    throw new Error('OAuth2 token response did not include access_token');
  }
  return data.access_token;
}

async function fetchStoreItemStatus({ accessToken, publisherId, extensionId }) {
  const url = `https://chromewebstore.googleapis.com/v2/publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(extensionId)}:fetchStatus`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(15000)
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Chrome Web Store fetchStatus failed (${resp.status}): ${errText}`);
  }
  return await resp.json();
}

function extractHighestRemoteVersion(statusData) {
  const candidates = [];
  const pubChannels = statusData?.publishedItemRevisionStatus?.distributionChannels || [];
  const subChannels = statusData?.submittedItemRevisionStatus?.distributionChannels || [];
  for (const ch of [...pubChannels, ...subChannels]) {
    if (ch?.crxVersion) candidates.push(ch.crxVersion);
  }
  let highest = '';
  for (const v of candidates) {
    if (!highest || compareSemver(v, highest) > 0) {
      highest = v;
    }
  }
  return highest;
}

async function uploadZipPackage({ accessToken, publisherId, extensionId, zipPath }) {
  const zipBytes = fs.readFileSync(zipPath);
  const url = `https://chromewebstore.googleapis.com/upload/v2/publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(extensionId)}:upload`;

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/zip'
    },
    body: zipBytes,
    signal: AbortSignal.timeout(60000)
  });

  const text = await resp.text();
  if (!resp.ok) {
    throw new Error(`Chrome Web Store package upload failed (${resp.status}): ${text}`);
  }

  return JSON.parse(text);
}

async function waitForAsyncUpload({ accessToken, publisherId, extensionId }) {
  for (let attempt = 1; attempt <= 12; attempt++) {
    await new Promise((r) => setTimeout(r, 5000));
    const status = await fetchStoreItemStatus({ accessToken, publisherId, extensionId });
    const state = status?.lastAsyncUploadState;
    console.log(`Upload processing check #${attempt}: ${state}`);
    if (state === 'SUCCEEDED') return;
    if (state === 'FAILED') {
      throw new Error(`Chrome Web Store async package processing failed: ${JSON.stringify(status)}`);
    }
  }
  throw new Error('Timed out waiting for Chrome Web Store async upload processing to finish.');
}

async function cancelPendingSubmission({ accessToken, publisherId, extensionId }) {
  const url = `https://chromewebstore.googleapis.com/v2/publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(extensionId)}:cancelSubmission`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({}),
    signal: AbortSignal.timeout(20000)
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Chrome Web Store cancelSubmission failed (${resp.status}): ${errText}`);
  }

  // Poll briefly until state leaves PENDING_REVIEW
  for (let i = 0; i < 8; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const st = await fetchStoreItemStatus({ accessToken, publisherId, extensionId });
    if (st?.submittedItemRevisionStatus?.state !== 'PENDING_REVIEW') {
      return st;
    }
  }
  return await fetchStoreItemStatus({ accessToken, publisherId, extensionId });
}

async function publishStoreItem({ accessToken, publisherId, extensionId }) {
  const url = `https://chromewebstore.googleapis.com/v2/publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(extensionId)}:publish`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ publishType: 'DEFAULT_PUBLISH' }),
    signal: AbortSignal.timeout(30000)
  });

  const text = await resp.text();
  if (!resp.ok) {
    throw new Error(`Chrome Web Store publish failed (${resp.status}): ${text}`);
  }
  return JSON.parse(text);
}

async function main() {
  const publisherId = (process.env.CWS_PUBLISHER_ID || '').trim();
  const extensionId = (process.env.CWS_EXTENSION_ID || '').trim();
  const clientId = (process.env.CWS_CLIENT_ID || '').trim();
  const clientSecret = (process.env.CWS_CLIENT_SECRET || '').trim();
  const refreshToken = (process.env.CWS_REFRESH_TOKEN || '').trim();

  const missing = [
    !publisherId && 'CWS_PUBLISHER_ID',
    !extensionId && 'CWS_EXTENSION_ID',
    !clientId && 'CWS_CLIENT_ID',
    !clientSecret && 'CWS_CLIENT_SECRET',
    !refreshToken && 'CWS_REFRESH_TOKEN'
  ].filter(Boolean);

  if (missing.length > 0) {
    const msg = [
      '### ⏳ Chrome Web Store 自动发布待激活（首次手动建项后全自动生效）',
      '',
      `检测到尚未配置以下 GitHub Actions Secrets：\`${missing.join('`, `')}\`。`,
      '',
      '1. 从本次 Actions Artifacts（或本地 `dist/phrase-polish-v1.0.0.zip`）获取首发安装包，前往 [Chrome Web Store Developer Console](https://chrome.google.com/webstore/devconsole) 完成首次上传并填写 `CHROMEWEBSTORE.md` 中的文案与隐私政策链接。',
      '2. 在本地终端运行 `npm run cws:setup` 一键完成 Google OAuth 授权并将 5 个 Secrets 自动写入 GitHub。',
      '3. 完成后，后续每次 `git push` 到 `main` 都会全自动打包、自增版本号并发布到 Chrome Web Store！'
    ].join('\n');

    console.log(msg);
    appendSummary(msg);
    writeGitHubOutput('published', 'false');

    if (allowMissingSecrets) {
      process.exit(0);
    }
    process.exit(1);
  }

  console.log('1/4 Refreshing Google OAuth2 access token...');
  const accessToken = await fetchAccessToken({ clientId, clientSecret, refreshToken });

  console.log('2/4 Checking current Chrome Web Store item status...');
  let statusData = await fetchStoreItemStatus({ accessToken, publisherId, extensionId });
  const subState = statusData?.submittedItemRevisionStatus?.state;

  if (subState === 'PENDING_REVIEW') {
    console.log('Detected previous submission in PENDING_REVIEW; cancelling previous pending review to submit latest build...');
    statusData = await cancelPendingSubmission({ accessToken, publisherId, extensionId });
  }

  const remoteVersion = extractHighestRemoteVersion(statusData);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'manifest.json'), 'utf8'));
  let targetVersion = manifest.version;
  let versionBumped = false;

  if (remoteVersion && compareSemver(targetVersion, remoteVersion) <= 0) {
    if (!autoBumpIfNeeded) {
      throw new Error(
        `manifest.json version (${targetVersion}) must be greater than Chrome Web Store version (${remoteVersion}). Run 'npm run release' or pass --auto-bump-if-needed.`
      );
    }
    targetVersion = bumpPatchSemver(remoteVersion);
    console.log(`Auto-bumping version ${manifest.version} -> ${targetVersion} (store has ${remoteVersion})`);
    updateProjectVersion(targetVersion);
    versionBumped = true;
  }

  const pkgInfo = packageExtension();
  writeGitHubOutput('version', pkgInfo.version);
  writeGitHubOutput('version_bumped', String(versionBumped));
  writeGitHubOutput('zip_path', pkgInfo.versionedZipPath);

  console.log(`3/4 Uploading ${path.basename(pkgInfo.versionedZipPath)} to Chrome Web Store API v2...`);
  const uploadResult = await uploadZipPackage({
    accessToken,
    publisherId,
    extensionId,
    zipPath: pkgInfo.versionedZipPath
  });

  if (uploadResult.uploadState === 'IN_PROGRESS' || uploadResult.uploadState === 'UPLOAD_IN_PROGRESS') {
    await waitForAsyncUpload({ accessToken, publisherId, extensionId });
  } else if (uploadResult.uploadState && uploadResult.uploadState !== 'SUCCEEDED') {
    throw new Error(`Unexpected uploadState: ${JSON.stringify(uploadResult)}`);
  }

  console.log(`4/4 Submitting v${pkgInfo.version} for publication...`);
  const publishResult = await publishStoreItem({ accessToken, publisherId, extensionId });

  const okSummary = [
    `### ✅ Chrome Web Store 自动提审成功 (v${pkgInfo.version})`,
    `- **Extension ID**: \`${extensionId}\``,
    `- **Publish State**: \`${publishResult.state || 'SUBMITTED'}\``
  ].join('\n');
  console.log(okSummary);
  appendSummary(okSummary);
  writeGitHubOutput('published', 'true');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('CWS Publish Error:', err.message);
    process.exit(1);
  });
}

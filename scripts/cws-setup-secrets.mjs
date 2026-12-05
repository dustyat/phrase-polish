/**
 * Interactive One-Time Setup Wizard for Chrome Web Store API v2 + GitHub Actions Secrets
 *
 * Run locally once after uploading v1.0.0.zip in the Chrome Web Store Developer Console:
 *   npm run cws:setup
 */

import http from 'node:http';
import readline from 'node:readline/promises';
import { execFileSync, spawn } from 'node:child_process';
import { stdin as input, stdout as output } from 'node:process';

function openBrowser(url) {
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

function setGitHubSecret(name, value) {
  execFileSync('gh', ['secret', 'set', name], {
    input: value,
    stdio: ['pipe', 'inherit', 'inherit']
  });
}

async function main() {
  const rl = readline.createInterface({ input, output });

  console.log('\n============================================================');
  console.log('  Phrase Polish — Chrome Web Store 自动发布一键配置向导');
  console.log('============================================================\n');
  console.log('准备事项（仅首次需要 2 分钟）：');
  console.log('1. 在 https://chrome.google.com/webstore/devconsole 首次上传 dist/phrase-polish-v1.0.0.zip');
  console.log('   - 在「Account (账户)」页面复制你的 Publisher ID (发布商 ID)');
  console.log('   - 在刚上传的插件详情页复制 32 位 Extension ID (扩展程序 ID)');
  console.log('2. 在 https://console.cloud.google.com/ 启用「Chrome Web Store API」：');
  console.log('   - OAuth 同意屏幕发布状态设为「In production (正式版)」（避免 7 天过期）');
  console.log('   - 创建「Desktop app (桌面应用)」类型的 OAuth Client ID，拿到 Client ID 与 Client Secret\n');

  const DEFAULT_PUB_ID = '18b694af-210c-44c3-8977-140a66e2decc';
  const DEFAULT_EXT_ID = 'dapenmembcidbbenkeofcgkibpjcgiho';

  const pubAns = (await rl.question(`请输入 CWS_PUBLISHER_ID [回车默认 ${DEFAULT_PUB_ID}]: `)).trim();
  const extAns = (await rl.question(`请输入 CWS_EXTENSION_ID [回车默认 ${DEFAULT_EXT_ID}]: `)).trim();
  const publisherId = pubAns || DEFAULT_PUB_ID;
  const extensionId = extAns || DEFAULT_EXT_ID;
  const clientId = (await rl.question('请输入 Google OAuth CWS_CLIENT_ID: ')).trim();
  const clientSecret = (await rl.question('请输入 Google OAuth CWS_CLIENT_SECRET: ')).trim();
  rl.close();

  if (!publisherId || !extensionId || !clientId || !clientSecret) {
    throw new Error('四项参数均不能为空，请重新运行 npm run cws:setup。');
  }

  // Start ephemeral loopback server for Desktop OAuth2 redirect
  const { promise: codePromise, resolve: resolveCode, reject: rejectCode } = Promise.withResolvers();

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname !== '/oauth2callback') {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const err = reqUrl.searchParams.get('error');
    const code = reqUrl.searchParams.get('code');
    if (err || !code) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h2>授权未完成，请返回终端重试。</h2>');
      rejectCode(new Error(`OAuth error: ${err || 'missing code'}`));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h2>✓ Chrome Web Store API 授权成功！可以关闭此页面返回终端。</h2>');
    resolveCode(code);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const redirectUri = `http://127.0.0.1:${port}/oauth2callback`;

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'https://www.googleapis.com/auth/chromewebstore');
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');

  console.log('\n正在打开浏览器请求 Google 授权（若未自动弹出，请手动复制下方链接打开）：');
  console.log(authUrl.toString());
  openBrowser(authUrl.toString());

  let code;
  try {
    code = await codePromise;
  } finally {
    server.close();
  }

  console.log('\n正在换取长期 Refresh Token 并验证 Chrome Web Store API v2 连接...');
  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    })
  });

  if (!tokenResp.ok) {
    throw new Error(`Token 交换失败 (${tokenResp.status}): ${await tokenResp.text()}`);
  }

  const tokenData = await tokenResp.json();
  if (!tokenData.refresh_token) {
    throw new Error('未返回 refresh_token，请确认同意屏幕勾选了权限并重试。');
  }

  // Verify CWS API v2 fetchStatus works right now
  const checkResp = await fetch(
    `https://chromewebstore.googleapis.com/v2/publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(extensionId)}:fetchStatus`,
    { headers: { Authorization: `Bearer ${tokenData.access_token}` } }
  );

  if (!checkResp.ok) {
    throw new Error(
      `Chrome Web Store API v2 连通性验证失败 (${checkResp.status})，请核对 Publisher ID 和 Extension ID：${await checkResp.text()}`
    );
  }

  console.log('✓ Chrome Web Store API v2 连通验证成功！正在写入 GitHub Actions Secrets...');
  setGitHubSecret('CWS_PUBLISHER_ID', publisherId);
  setGitHubSecret('CWS_EXTENSION_ID', extensionId);
  setGitHubSecret('CWS_CLIENT_ID', clientId);
  setGitHubSecret('CWS_CLIENT_SECRET', clientSecret);
  setGitHubSecret('CWS_REFRESH_TOKEN', tokenData.refresh_token);

  console.log('\n🎉 全部 5 个 Secrets 已成功配置到 GitHub 仓库！');
  console.log('从现在起，每次本地更新测试并推送到 main 分支，GitHub Actions 将全自动上传并发布新版本到 Chrome Web Store！');
}

main().catch((err) => {
  console.error('\n配置中止:', err.message);
  process.exit(1);
});

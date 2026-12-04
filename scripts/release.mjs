/**
 * One-command Local Release Runner (`npm run release` or `node scripts/release.mjs [patch|minor|major]`)
 *
 * 1. Runs all static checks & unit/smoke tests (`tests/verify-extension.mjs`)
 * 2. Bumps semantic version in `manifest.json`, `package.json`, and `CHROMEWEBSTORE.md`
 * 3. Builds clean `dist/phrase-polish-v<version>.zip`
 * 4. Commits, tags `v<version>`, and pushes to `origin main` (which triggers GitHub Actions CWS auto-publish)
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { packageExtension, ROOT_DIR } from './package-extension.mjs';
import { updateProjectVersion } from './cws-publish.mjs';

function runGit(args) {
  execFileSync('git', args, { cwd: ROOT_DIR, stdio: 'inherit' });
}

function bumpVersion(current, bumpType) {
  const parts = String(current || '1.0.0').split('.').map((n) => Number(n) || 0);
  while (parts.length < 3) parts.push(0);
  if (bumpType === 'major') return `${parts[0] + 1}.0.0`;
  if (bumpType === 'minor') return `${parts[0]}.${parts[1] + 1}.0`;
  return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
}

function main() {
  const bumpType = process.argv[2] || 'patch';
  if (!['patch', 'minor', 'major'].includes(bumpType)) {
    throw new Error(`Invalid bump type "${bumpType}". Expected patch, minor, or major.`);
  }

  console.log('1/4 Running extension verification & smoke tests...');
  execFileSync(process.execPath, [path.join(ROOT_DIR, 'tests', 'verify-extension.mjs')], {
    cwd: ROOT_DIR,
    stdio: 'inherit'
  });

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'manifest.json'), 'utf8'));
  const nextVersion = bumpVersion(manifest.version, bumpType);

  console.log(`2/4 Bumping version ${manifest.version} -> ${nextVersion}...`);
  updateProjectVersion(nextVersion);

  console.log('3/4 Packaging clean Chrome Web Store ZIP...');
  const pkg = packageExtension();
  console.log(`Built ${path.relative(ROOT_DIR, pkg.versionedZipPath)} (${(pkg.byteLength / 1024).toFixed(1)} KB)`);

  console.log('4/4 Committing, tagging, and pushing to GitHub (triggers CWS auto-publish)...');
  runGit(['add', '-A']);
  runGit(['commit', '-m', `release: v${nextVersion}`]);
  runGit(['tag', '-a', `v${nextVersion}`, '-m', `Release v${nextVersion}`]);
  runGit(['push', 'origin', 'main', '--follow-tags']);

  console.log(`\n✓ Released v${nextVersion} and pushed to GitHub! GitHub Actions is now publishing to Chrome Web Store.`);
}

main();

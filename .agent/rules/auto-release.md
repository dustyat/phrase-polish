# Auto-Test, Version Bump, Push & Chrome Web Store Release Rule

Whenever modifying any runtime Chrome extension file in this repository (`manifest.json`, `service-worker.js`, `content/**`, `popup/**`, or `icons/**`):

1. **Verify Locally First**: Always run `npm test` (`node tests/verify-extension.mjs`) and syntax checks (`node --check`) until zero errors remain.
2. **Bump Extension Version Before Pushing**:
   - Unless the user explicitly asked not to release yet, bump the semantic version (`patch` for bug fixes/tweaks, `minor` for new features) in `manifest.json`, `package.json`, and `CHROMEWEBSTORE.md` (either via `npm run release` or before committing).
   - Run `npm run package` to verify `dist/phrase-polish-v<version>.zip` builds cleanly.
3. **Auto-Push to Trigger Chrome Web Store Update**:
   - Stage, commit, tag `v<version>`, and `git push origin main --follow-tags` so `.github/workflows/ci-and-publish.yml` automatically uploads and submits the updated version to the Chrome Web Store via API v2.

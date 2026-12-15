import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkMobileVersionAlignment,
  extractChangelogSection,
  parseReleaseTag,
  verifyExtensionVersions,
} from './verify-release.mjs';

const VERIFY_RELEASE_SCRIPT = fileURLToPath(new URL('./verify-release.mjs', import.meta.url));

test('parseReleaseTag accepts vX.Y.Z, vX.Y.Z.W, and prerelease suffixes while rejecting invalid tags', () => {
  assert.deepEqual(parseReleaseTag('v4.0.3'), {
    tag: 'v4.0.3',
    version: '4.0.3',
    prerelease: null,
    tagVersion: '4.0.3',
  });
  assert.deepEqual(parseReleaseTag('v4.0.3.1'), {
    tag: 'v4.0.3.1',
    version: '4.0.3.1',
    prerelease: null,
    tagVersion: '4.0.3.1',
  });
  assert.deepEqual(parseReleaseTag('v4.3.0-beta.1'), {
    tag: 'v4.3.0-beta.1',
    version: '4.3.0',
    prerelease: 'beta.1',
    tagVersion: '4.3.0-beta.1',
  });
  assert.deepEqual(parseReleaseTag('v4.0.3-rc.2'), {
    tag: 'v4.0.3-rc.2',
    version: '4.0.3',
    prerelease: 'rc.2',
    tagVersion: '4.0.3-rc.2',
  });

  assert.throws(() => parseReleaseTag('4.0.3'), /Invalid release tag/);
  assert.throws(() => parseReleaseTag('v4.0.3-foo'), /Invalid release tag/);
  assert.throws(() => parseReleaseTag('v4.0.3-'), /Invalid release tag/);
  assert.throws(() => parseReleaseTag(''), /Invalid release tag/);
});

test('verifyExtensionVersions checks manifest.json and package.json match tag version', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noodle-release-test-'));
  try {
    const extDir = path.join(tmpDir, 'apps', 'extension');
    fs.mkdirSync(path.join(extDir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(extDir, 'src', 'manifest.json'), JSON.stringify({ version: '4.1.0' }));
    fs.writeFileSync(path.join(extDir, 'package.json'), JSON.stringify({ version: '4.1.0' }));

    assert.deepEqual(verifyExtensionVersions('4.1.0', tmpDir), {
      manifestVersion: '4.1.0',
      packageVersion: '4.1.0',
    });

    assert.throws(() => verifyExtensionVersions('4.1.1', tmpDir), /manifest\.json.*package\.json/s);

    fs.writeFileSync(path.join(extDir, 'package.json'), JSON.stringify({ version: '4.0.9' }));
    assert.throws(() => verifyExtensionVersions('4.1.0', tmpDir), /package\.json/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('extractChangelogSection prefers exact version section and falls back to Unreleased', () => {
  const sampleChangelog = `# Changelog

---

## [Unreleased]

### Added
- Pending feature

---

## [4.0.3] - 2026-11-11
### Added
- Tour overhaul
### Fixed
- Sync bug

## [4.0.2] - 2026-10-29
### Added
- Older item
`;

  const exact = extractChangelogSection(sampleChangelog, '4.0.3');
  assert.equal(exact.source, 'version');
  assert.match(exact.markdown, /Tour overhaul/);
  assert.doesNotMatch(exact.markdown, /Older item/);
  assert.doesNotMatch(exact.markdown, /Pending feature/);

  const fallbackUnreleased = extractChangelogSection(sampleChangelog, '4.0.4');
  assert.equal(fallbackUnreleased.source, 'unreleased');
  assert.match(fallbackUnreleased.markdown, /Pending feature/);

  const fallbackDefault = extractChangelogSection('# Changelog\n', '9.9.9');
  assert.equal(fallbackDefault.source, 'fallback');
  assert.equal(fallbackDefault.markdown, 'Release v9.9.9. See CHANGELOG.md for details.');
});

test('checkMobileVersionAlignment reports alignment when apps/mobile exists and ignores missing fixtures', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noodle-mobile-ver-test-'));
  try {
    assert.deepEqual(checkMobileVersionAlignment('4.1.0', tmpDir), {
      present: false,
      aligned: true,
      appJsonVersion: null,
      mobilePackageVersion: null,
      fallbackVersion: null,
    });

    const mobileDir = path.join(tmpDir, 'apps', 'mobile');
    const servicesDir = path.join(mobileDir, 'src', 'services');
    fs.mkdirSync(servicesDir, { recursive: true });
    fs.writeFileSync(path.join(mobileDir, 'app.json'), JSON.stringify({ expo: { version: '4.1.0' } }));
    fs.writeFileSync(path.join(mobileDir, 'package.json'), JSON.stringify({ version: '4.1.0' }));
    fs.writeFileSync(
      path.join(servicesDir, 'updateChecker.ts'),
      "const FALLBACK_APP_VERSION = '4.1.0';\n"
    );

    assert.deepEqual(checkMobileVersionAlignment('4.1.0', tmpDir), {
      present: true,
      aligned: true,
      appJsonVersion: '4.1.0',
      mobilePackageVersion: '4.1.0',
      fallbackVersion: '4.1.0',
    });

    assert.equal(checkMobileVersionAlignment('4.2.0', tmpDir).aligned, false);

    // Mismatched FALLBACK_APP_VERSION alone breaks alignment
    fs.writeFileSync(
      path.join(servicesDir, 'updateChecker.ts'),
      "const FALLBACK_APP_VERSION = '4.0.9';\n"
    );
    const mismatch = checkMobileVersionAlignment('4.1.0', tmpDir);
    assert.equal(mismatch.aligned, false);
    assert.equal(mismatch.fallbackVersion, '4.0.9');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('verify-release CLI fails when mobile version is out of alignment with tag', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noodle-cli-ver-test-'));
  try {
    const extDir = path.join(tmpDir, 'apps', 'extension');
    fs.mkdirSync(path.join(extDir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(extDir, 'src', 'manifest.json'), JSON.stringify({ version: '4.2.4' }));
    fs.writeFileSync(path.join(extDir, 'package.json'), JSON.stringify({ version: '4.2.4' }));

    const mobileDir = path.join(tmpDir, 'apps', 'mobile');
    fs.mkdirSync(mobileDir, { recursive: true });
    fs.writeFileSync(path.join(mobileDir, 'app.json'), JSON.stringify({ expo: { version: '4.2.3' } }));
    fs.writeFileSync(path.join(mobileDir, 'package.json'), JSON.stringify({ version: '4.2.4' }));

    assert.throws(
      () => execFileSync(process.execPath, [VERIFY_RELEASE_SCRIPT, '--tag', 'v4.2.4', '--root', tmpDir], { stdio: 'pipe' }),
      /Mobile version verification failed/
    );

    // Align app.json + package.json + typed FALLBACK_APP_VERSION -> CLI succeeds
    const servicesDir = path.join(mobileDir, 'src', 'services');
    fs.mkdirSync(servicesDir, { recursive: true });
    fs.writeFileSync(path.join(mobileDir, 'app.json'), JSON.stringify({ expo: { version: '4.2.4' } }));
    fs.writeFileSync(
      path.join(servicesDir, 'updateChecker.ts'),
      "const FALLBACK_APP_VERSION: string = '4.2.4';\n"
    );
    const out = execFileSync(process.execPath, [VERIFY_RELEASE_SCRIPT, '--tag', 'v4.2.4', '--root', tmpDir], {
      encoding: 'utf-8',
    });
    assert.match(out, /Verified mobile app\.json, package\.json, and FALLBACK_APP_VERSION match v4\.2\.4/);

    // Drift in FALLBACK_APP_VERSION alone fails the CLI
    fs.writeFileSync(
      path.join(servicesDir, 'updateChecker.ts'),
      "const FALLBACK_APP_VERSION: string = '4.2.0';\n"
    );
    assert.throws(
      () => execFileSync(process.execPath, [VERIFY_RELEASE_SCRIPT, '--tag', 'v4.2.4', '--root', tmpDir], { stdio: 'pipe' }),
      /FALLBACK_APP_VERSION/
    );

    // Prerelease tag verifies against base numeric version 4.2.4 across manifests and mobile files
    fs.writeFileSync(
      path.join(servicesDir, 'updateChecker.ts'),
      "const FALLBACK_APP_VERSION: string = '4.2.4';\n"
    );
    const betaOut = execFileSync(
      process.execPath,
      [VERIFY_RELEASE_SCRIPT, '--tag', 'v4.2.4-beta.1', '--root', tmpDir],
      { encoding: 'utf-8' }
    );
    assert.match(betaOut, /prerelease beta\.1/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});


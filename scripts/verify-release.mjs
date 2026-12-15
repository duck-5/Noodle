import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');

/**
 * Parses and validates a git release tag (e.g. "v4.0.3" or prerelease "v4.3.0-beta.1")
 * into its base numeric manifest version and optional prerelease tag metadata.
 */
export function parseReleaseTag(rawTag) {
  const tag = String(rawTag ?? '').trim();
  const match = /^v(\d+\.\d+\.\d+(?:\.\d+)?)(?:-((?:alpha|beta|rc)(?:\.\d+)?))?$/.exec(tag);
  if (!match) {
    throw new Error(
      `Invalid release tag "${tag}". Expected format "vX.Y.Z" (or "vX.Y.Z.W") with optional "-alpha[.N]/-beta[.N]/-rc[.N]" prerelease suffix.`
    );
  }
  const version = match[1];
  const prerelease = match[2] ?? null;
  const tagVersion = prerelease ? `${version}-${prerelease}` : version;
  return { tag, version, prerelease, tagVersion };
}

/**
 * Verifies that both apps/extension/src/manifest.json and apps/extension/package.json
 * match the release tag version.
 */
export function verifyExtensionVersions(expectedVersion, rootDir = DEFAULT_ROOT_DIR) {
  const manifestPath = path.join(rootDir, 'apps', 'extension', 'src', 'manifest.json');
  const packageJsonPath = path.join(rootDir, 'apps', 'extension', 'package.json');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'));

  const errors = [];
  if (manifest.version !== expectedVersion) {
    errors.push(`apps/extension/src/manifest.json has version "${manifest.version}", expected "${expectedVersion}"`);
  }
  if (pkg.version !== expectedVersion) {
    errors.push(`apps/extension/package.json has version "${pkg.version}", expected "${expectedVersion}"`);
  }

  if (errors.length > 0) {
    throw new Error(`Version verification failed:\n - ${errors.join('\n - ')}`);
  }

  return {
    manifestVersion: manifest.version,
    packageVersion: pkg.version,
  };
}

/**
 * Checks whether apps/mobile/app.json and apps/mobile/package.json match the release tag version.
 * Returns { aligned, appJsonVersion, mobilePackageVersion } without failing extension-only fixtures.
 */
export function checkMobileVersionAlignment(expectedVersion, rootDir = DEFAULT_ROOT_DIR) {
  const appJsonPath = path.join(rootDir, 'apps', 'mobile', 'app.json');
  const mobilePkgPath = path.join(rootDir, 'apps', 'mobile', 'package.json');
  const hasAppJson = fs.existsSync(appJsonPath);
  const hasMobilePkg = fs.existsSync(mobilePkgPath);
  if (!hasAppJson && !hasMobilePkg) {
    return {
      present: false,
      aligned: true,
      appJsonVersion: null,
      mobilePackageVersion: null,
      fallbackVersion: null,
    };
  }

  const appJson = hasAppJson ? JSON.parse(fs.readFileSync(appJsonPath, 'utf-8')) : null;
  const mobilePkg = hasMobilePkg ? JSON.parse(fs.readFileSync(mobilePkgPath, 'utf-8')) : null;
  const appJsonVersion = appJson?.expo?.version ?? null;
  const mobilePackageVersion = mobilePkg?.version ?? null;

  let fallbackVersion = null;
  let fallbackParseFailed = false;
  const updateCheckerPath = path.join(rootDir, 'apps', 'mobile', 'src', 'services', 'updateChecker.ts');
  if (fs.existsSync(updateCheckerPath)) {
    const updateCheckerText = fs.readFileSync(updateCheckerPath, 'utf-8');
    if (updateCheckerText.includes('FALLBACK_APP_VERSION')) {
      const match = /const\s+FALLBACK_APP_VERSION(?:\s*:\s*[^=]+)?\s*=\s*['"]([^'"]+)['"]/.exec(
        updateCheckerText
      );
      if (match) {
        fallbackVersion = match[1];
      } else {
        fallbackParseFailed = true;
        fallbackVersion = '<unparseable>';
      }
    }
  }

  const aligned =
    appJsonVersion === expectedVersion &&
    mobilePackageVersion === expectedVersion &&
    !fallbackParseFailed &&
    (fallbackVersion === null || fallbackVersion === expectedVersion);

  return {
    present: true,
    aligned,
    appJsonVersion,
    mobilePackageVersion,
    fallbackVersion,
  };
}

/**
 * Extracts the markdown body for `## [<version>]` from CHANGELOG.md.
 * Falls back to `## [Unreleased]` if a dedicated version section is not yet cut.
 */
export function extractChangelogSection(changelogText, version) {
  const lines = String(changelogText ?? '').split(/\r?\n/);

  const readSection = (headerPrefix) => {
    const startIdx = lines.findIndex((line) => line.trim().startsWith(headerPrefix));
    if (startIdx === -1) return '';

    const collected = [];
    for (let i = startIdx + 1; i < lines.length; i += 1) {
      const line = lines[i];
      if (/^##\s+/.test(line)) break;
      // Stop before horizontal separator right before next section
      if (line.trim() === '---' && i + 1 < lines.length && /^##\s+/.test(lines[i + 1])) {
        break;
      }
      collected.push(line);
    }

    return collected.join('\n').trim();
  };

  const versionNotes = readSection(`## [${version}]`);
  if (versionNotes) {
    return { markdown: versionNotes, source: 'version' };
  }

  const unreleasedNotes = readSection('## [Unreleased]');
  if (unreleasedNotes) {
    return { markdown: unreleasedNotes, source: 'unreleased' };
  }

  return {
    markdown: `Release v${version}. See CHANGELOG.md for details.`,
    source: 'fallback',
  };
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--tag' && i + 1 < argv.length) {
      args.tag = argv[++i];
    } else if (token === '--output' && i + 1 < argv.length) {
      args.output = argv[++i];
    } else if (token === '--root' && i + 1 < argv.length) {
      args.root = argv[++i];
    }
  }
  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const rawTag = args.tag || process.env.GITHUB_REF_NAME;
  const rootDir = args.root ? path.resolve(args.root) : DEFAULT_ROOT_DIR;

  const { tag, version, prerelease, tagVersion } = parseReleaseTag(rawTag);
  verifyExtensionVersions(version, rootDir);
  console.log(
    `[OK] Verified tag "${tag}" matches manifest.json and package.json (v${version}${prerelease ? `, prerelease ${prerelease}` : ''}).`
  );

  const mobileAlignment = checkMobileVersionAlignment(version, rootDir);
  if (mobileAlignment.present) {
    if (mobileAlignment.aligned) {
      console.log(`[OK] Verified mobile app.json, package.json, and FALLBACK_APP_VERSION match v${version}.`);
    } else {
      throw new Error(
        `Mobile version verification failed (expected "${version}"):\n` +
          ` - apps/mobile/app.json: ${mobileAlignment.appJsonVersion}\n` +
          ` - apps/mobile/package.json: ${mobileAlignment.mobilePackageVersion}` +
          (mobileAlignment.fallbackVersion !== null
            ? `\n - apps/mobile/src/services/updateChecker.ts (FALLBACK_APP_VERSION): ${mobileAlignment.fallbackVersion}`
            : '')
      );
    }
  }

  const changelogPath = path.join(rootDir, 'CHANGELOG.md');
  const changelogText = fs.existsSync(changelogPath) ? fs.readFileSync(changelogPath, 'utf-8') : '';
  const exactTagSection = prerelease ? extractChangelogSection(changelogText, tagVersion) : null;
  const { markdown, source } =
    exactTagSection && exactTagSection.source === 'version'
      ? exactTagSection
      : extractChangelogSection(changelogText, version);

  if (source === 'unreleased') {
    console.warn(
      `::warning::Section "## [${tagVersion}]" was not found in CHANGELOG.md; falling back to "## [Unreleased]" for release notes.`
    );
  } else if (source === 'fallback') {
    console.warn(
      `::warning::Neither "## [${tagVersion}]" nor "## [Unreleased]" had entries in CHANGELOG.md; using default release summary.`
    );
  } else {
    console.log(`[OK] Extracted release notes from CHANGELOG.md section.`);
  }

  if (args.output) {
    const outputPath = path.resolve(args.output);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, `${markdown}\n`, 'utf-8');
    console.log(`[OK] Wrote release notes to ${outputPath}`);
  }

  const githubOutputPath = process.env.GITHUB_OUTPUT;
  if (githubOutputPath) {
    fs.appendFileSync(
      githubOutputPath,
      `tag=${tag}\nversion=${version}\ntag_version=${tagVersion}\nprerelease=${prerelease ? 'true' : 'false'}\nnotes_source=${source}\n`,
      'utf-8'
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    console.error(`[ERROR] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}


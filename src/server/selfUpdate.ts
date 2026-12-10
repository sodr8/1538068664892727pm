import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const RESTART_EXIT_CODE = 42;
export const UPDATE_BUNDLE_FORMAT = 'pizzaschleppa-update-v1';
const MAX_COMPRESSED_BUNDLE_BYTES = 30 * 1024 * 1024;
const MAX_EXTRACTED_BUNDLE_BYTES = 64 * 1024 * 1024;
const MAX_TAR_ENTRIES = 600;
const ALLOWED_GITHUB_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'codeload.github.com',
]);

export interface UpdateManifest {
  format: string;
  version: string;
  commit: string;
  builtAt: string;
  installedAt?: string;
  source?: string;
  requiredDependencies?: Record<string, string>;
}

export interface UpdateHistoryEntry {
  timestamp: string;
  action: 'install' | 'rollback';
  fromVersion: string;
  toVersion: string;
  source: string;
  status: 'success' | 'rolled_back' | 'failed';
  message?: string;
}

export interface UpdateStateFile {
  status: 'idle' | 'restarting' | 'updated' | 'rolled_back' | 'failed';
  lastCheckedAt?: string;
  lastUpdatedAt?: string;
  targetVersion?: string;
  previousVersion?: string;
  rolledBackFrom?: string;
  errorMessage?: string;
  history: UpdateHistoryEntry[];
}

export interface GithubReleaseAssetInfo {
  name: string;
  downloadUrl: string;
  size: number;
  contentType: string;
}

export interface GithubReleaseSummary {
  tagName: string;
  version: string;
  name: string;
  publishedAt: string;
  prerelease: boolean;
  body: string;
  htmlUrl: string;
  bundleAsset: GithubReleaseAssetInfo | null;
  checksumAsset: GithubReleaseAssetInfo | null;
}

export interface RuntimeBuildInfo {
  version: string;
  commit: string;
  builtAt?: string;
  installedAt?: string;
  updateSource?: string;
  isHotUpdated: boolean;
}

export function normalizeGithubRepo(input: string | undefined | null): string | null {
  if (!input) return null;
  const trimmed = input
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  if (!trimmed) return null;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(trimmed)) {
    return null;
  }
  const parts = trimmed.split('/');
  if (parts.some((p) => p === '.' || p === '..')) return null;
  return trimmed;
}

export function validateGithubDownloadUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Ungültige Download-URL erhalten.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Nur HTTPS-Downloads von GitHub sind erlaubt.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Download-URLs mit eingebetteten Zugangsdaten sind nicht zulässig.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_GITHUB_DOWNLOAD_HOSTS.has(host)) {
    throw new Error(`Host „${host}“ ist für Update-Downloads nicht freigegeben.`);
  }
  return parsed;
}

export function parseSemverParts(rawVersion: string): {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
} | null {
  const cleaned = rawVersion.trim().replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!match) return null;
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    patch: Number.parseInt(match[3], 10),
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  if (!pa || !pb) {
    return a.localeCompare(b);
  }
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  // Release without prerelease is newer than prerelease (e.g. 1.0.0 > 1.0.0-sha.abc)
  if (pa.prerelease.length === 0 && pb.prerelease.length > 0) return 1;
  if (pa.prerelease.length > 0 && pb.prerelease.length === 0) return -1;

  const len = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i++) {
    const idA = pa.prerelease[i];
    const idB = pb.prerelease[i];
    if (idA === undefined) return -1;
    if (idB === undefined) return 1;
    const numA = /^\d+$/.test(idA) ? Number.parseInt(idA, 10) : null;
    const numB = /^\d+$/.test(idB) ? Number.parseInt(idB, 10) : null;
    if (numA !== null && numB !== null) {
      if (numA !== numB) return numA > numB ? 1 : -1;
    } else if (numA !== null) {
      return -1;
    } else if (numB !== null) {
      return 1;
    } else if (idA !== idB) {
      return idA > idB ? 1 : -1;
    }
  }
  return 0;
}

export function extractReleaseVersion(tagName: string, bundleAssetName?: string | null): string {
  if (bundleAssetName) {
    const match = bundleAssetName.trim().match(/^pizzaschleppa-update-v(.+)\.tar\.gz$/i);
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return tagName.trim().replace(/^v/i, '');
}

export function isReleaseNewerThanCurrent(candidateVersion: string, currentVersion: string): boolean {
  const cleanCandidate = candidateVersion.trim().replace(/^v/i, '');
  const cleanCurrent = currentVersion.trim().replace(/^v/i, '');
  if (!cleanCandidate || cleanCandidate === cleanCurrent) {
    return false;
  }

  const candParts = parseSemverParts(cleanCandidate);
  const currParts = parseSemverParts(cleanCurrent);
  if (candParts && currParts) {
    const sameBase =
      candParts.major === currParts.major &&
      candParts.minor === currParts.minor &&
      candParts.patch === currParts.patch;
    // Transition helper: legacy branch images used `<ver>-sha.<hash>` where `'s' > 'm'`
    // would wrongly hide `<ver>-main.<run>.<hash>` as "older" under lexicographical SemVer.
    if (
      sameBase &&
      currParts.prerelease[0] === 'sha' &&
      candParts.prerelease[0] === 'main' &&
      currParts.prerelease[1] !== candParts.prerelease[2]
    ) {
      return true;
    }
    return compareSemver(cleanCandidate, cleanCurrent) > 0;
  }

  return cleanCandidate !== cleanCurrent;
}

export function resolveRuntimeBuildInfo(appDir = process.cwd()): RuntimeBuildInfo {
  const resolvedApp = path.resolve(appDir);
  const distManifestPath = path.join(resolvedApp, 'dist', 'update-manifest.json');
  if (fs.existsSync(distManifestPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(distManifestPath, 'utf-8')) as Partial<UpdateManifest>;
      if (raw.format === UPDATE_BUNDLE_FORMAT && typeof raw.version === 'string' && raw.version.trim()) {
        return {
          version: raw.version.trim(),
          commit: typeof raw.commit === 'string' && raw.commit.trim() ? raw.commit.trim() : 'update',
          builtAt: typeof raw.builtAt === 'string' ? raw.builtAt : undefined,
          installedAt: typeof raw.installedAt === 'string' ? raw.installedAt : undefined,
          updateSource: typeof raw.source === 'string' ? raw.source : undefined,
          isHotUpdated: true,
        };
      }
    } catch {
      // Fall back to image/package env info if manifest is unreadable
    }
  }

  let pkgVersion = '0.0.0';
  try {
    const pkgRaw = JSON.parse(fs.readFileSync(path.join(resolvedApp, 'package.json'), 'utf-8')) as {
      version?: string;
    };
    if (pkgRaw.version?.trim()) pkgVersion = pkgRaw.version.trim();
  } catch {
    // Ignore missing package.json
  }

  return {
    version: process.env.APP_VERSION?.trim() || pkgVersion,
    commit: process.env.GIT_SHA?.trim() || 'local',
    isHotUpdated: false,
  };
}

export function getUpdateStatePath(dataDir: string): string {
  return path.join(path.resolve(dataDir), 'update-state.json');
}

export function readUpdateState(dataDir: string): UpdateStateFile {
  const filePath = getUpdateStatePath(dataDir);
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<UpdateStateFile>;
      return {
        status:
          parsed.status === 'restarting' ||
          parsed.status === 'updated' ||
          parsed.status === 'rolled_back' ||
          parsed.status === 'failed'
            ? parsed.status
            : 'idle',
        lastCheckedAt: typeof parsed.lastCheckedAt === 'string' ? parsed.lastCheckedAt : undefined,
        lastUpdatedAt: typeof parsed.lastUpdatedAt === 'string' ? parsed.lastUpdatedAt : undefined,
        targetVersion: typeof parsed.targetVersion === 'string' ? parsed.targetVersion : undefined,
        previousVersion: typeof parsed.previousVersion === 'string' ? parsed.previousVersion : undefined,
        rolledBackFrom: typeof parsed.rolledBackFrom === 'string' ? parsed.rolledBackFrom : undefined,
        errorMessage: typeof parsed.errorMessage === 'string' ? parsed.errorMessage : undefined,
        history: Array.isArray(parsed.history) ? parsed.history.slice(0, 20) : [],
      };
    } catch {
      // Ignore corrupt state file
    }
  }
  return { status: 'idle', history: [] };
}

export function writeUpdateState(dataDir: string, state: UpdateStateFile): void {
  const resolvedDir = path.resolve(dataDir);
  fs.mkdirSync(resolvedDir, { recursive: true });
  const target = getUpdateStatePath(resolvedDir);
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf-8');
  fs.renameSync(tmp, target);
}

export function finalizePendingUpdateState(dataDir: string, runningVersion: string): UpdateStateFile {
  const state = readUpdateState(dataDir);
  if (state.status === 'restarting') {
    const now = new Date().toISOString();
    const matched = !state.targetVersion || state.targetVersion === runningVersion;
    state.status = matched ? 'updated' : 'idle';
    state.lastUpdatedAt = now;
    if (matched) {
      state.errorMessage = undefined;
      if (state.history.length > 0 && state.history[0].status === 'success') {
        state.history[0].toVersion = runningVersion;
      }
    }
    writeUpdateState(dataDir, state);
  }
  return state;
}

function encodeOctal(value: number, width: number): string {
  return value.toString(8).padStart(width - 1, '0') + '\0';
}

export function packTarGzArchive(
  entries: Array<{ name: string; content: Buffer }>
): Buffer {
  const chunks: Buffer[] = [];

  for (const entry of entries) {
    const cleanName = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanName || cleanName.includes('..')) {
      throw new Error(`Ungültiger Archiv-Pfad: ${entry.name}`);
    }

    let nameField = cleanName;
    let prefixField = '';
    if (Buffer.byteLength(cleanName, 'utf-8') > 100) {
      const slashIdx = cleanName.lastIndexOf('/');
      if (slashIdx > 0) {
        prefixField = cleanName.slice(0, slashIdx);
        nameField = cleanName.slice(slashIdx + 1);
      }
    }
    if (
      Buffer.byteLength(nameField, 'utf-8') > 100 ||
      Buffer.byteLength(prefixField, 'utf-8') > 155
    ) {
      throw new Error(`Archiv-Pfad überschreitet USTAR-Grenze: ${cleanName}`);
    }

    const header = Buffer.alloc(512, 0);
    header.write(nameField, 0, 100, 'utf-8');
    header.write(encodeOctal(0o644, 8), 100, 8, 'ascii');
    header.write(encodeOctal(0, 8), 108, 8, 'ascii');
    header.write(encodeOctal(0, 8), 116, 8, 'ascii');
    header.write(encodeOctal(entry.content.length, 12), 124, 12, 'ascii');
    header.write(encodeOctal(Math.floor(Date.now() / 1000), 12), 136, 12, 'ascii');
    header.fill(0x20, 148, 156); // checksum placeholder spaces
    header[156] = '0'.charCodeAt(0); // regular file
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    if (prefixField) {
      header.write(prefixField, 345, 155, 'utf-8');
    }

    let checksum = 0;
    for (let i = 0; i < 512; i++) checksum += header[i];
    header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');

    chunks.push(header);
    if (entry.content.length > 0) {
      chunks.push(entry.content);
      const remainder = entry.content.length % 512;
      if (remainder !== 0) {
        chunks.push(Buffer.alloc(512 - remainder, 0));
      }
    }
  }

  // Two 512-byte zero blocks terminate a tar archive
  chunks.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(chunks), { level: 9 });
}

function readTarString(buf: Buffer, start: number, len: number): string {
  const slice = buf.subarray(start, start + len);
  const zero = slice.indexOf(0);
  return slice.subarray(0, zero === -1 ? len : zero).toString('utf-8');
}

function readTarOctal(buf: Buffer, start: number, len: number): number {
  const raw = readTarString(buf, start, len).trim();
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 8);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function verifyTarChecksum(header: Buffer): boolean {
  const expected = readTarOctal(header, 148, 8);
  let sum = 0;
  for (let i = 0; i < 512; i++) {
    sum += i >= 148 && i < 156 ? 0x20 : header[i];
  }
  return expected === sum;
}

export function extractTarGzSafely(tgzBytes: Buffer, destDir: string): number {
  if (tgzBytes.length === 0 || tgzBytes.length > MAX_COMPRESSED_BUNDLE_BYTES) {
    throw new Error('Update-Archiv ist leer oder überschreitet das Größenlimit von 30 MB.');
  }

  let tarBuf: Buffer;
  try {
    tarBuf = zlib.gunzipSync(tgzBytes, { maxOutputLength: MAX_EXTRACTED_BUNDLE_BYTES });
  } catch {
    throw new Error('Update-Archiv konnte nicht entpackt werden (ungültiges .tar.gz oder zu groß).');
  }

  const resolvedBase = path.resolve(destDir);
  fs.mkdirSync(resolvedBase, { recursive: true });

  let offset = 0;
  let fileCount = 0;
  let totalExtractedBytes = 0;
  let nextPaxPath: string | null = null;

  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    offset += 512;

    if (header.every((b) => b === 0)) {
      break;
    }
    if (!verifyTarChecksum(header)) {
      throw new Error('Ungültige Tar-Header-Prüfsumme im Update-Archiv.');
    }

    const typeByte = String.fromCharCode(header[156] || '0'.charCodeAt(0));
    const size = readTarOctal(header, 124, 12);
    const dataBlocks = Math.ceil(size / 512) * 512;
    if (offset + dataBlocks > tarBuf.length) {
      throw new Error('Unvollständiger Archiveintrag im Update-Paket.');
    }

    const rawName = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    let entryName = nextPaxPath ?? (prefix ? `${prefix}/${rawName}` : rawName);
    nextPaxPath = null;

    const payload = tarBuf.subarray(offset, offset + size);
    offset += dataBlocks;

    // Handle GNU longname ('L') or PAX extended header ('x') safely without executing
    if (typeByte === 'L') {
      nextPaxPath = payload.toString('utf-8').replace(/\0+$/g, '');
      continue;
    }
    if (typeByte === 'g') {
      continue;
    }
    if (typeByte === 'x') {
      const text = payload.toString('utf-8');
      for (const line of text.split('\n')) {
        const match = line.match(/^\d+\s+path=(.+)$/);
        if (match) {
          nextPaxPath = match[1];
          break;
        }
      }
      continue;
    }

    // Block symlinks, hardlinks, device nodes, FIFOs
    if (typeByte !== '0' && typeByte !== '\0' && typeByte !== '5') {
      throw new Error(`Nicht erlaubter Archiv-Eintragstyp („${typeByte}“) im Update-Paket.`);
    }

    entryName = entryName.replace(/^\.\//, '');
    if (
      !entryName ||
      entryName === '.' ||
      entryName.startsWith('/') ||
      entryName.includes('\\') ||
      entryName.includes('\0')
    ) {
      throw new Error(`Unsicherer Dateipfad im Update-Archiv: ${entryName}`);
    }

    const segments = entryName.split('/').filter(Boolean);
    if (segments.some((s) => s === '.' || s === '..')) {
      throw new Error(`Pfad-Traversal im Update-Archiv blockiert: ${entryName}`);
    }

    const targetPath = path.resolve(resolvedBase, ...segments);
    if (!targetPath.startsWith(resolvedBase + path.sep) && targetPath !== resolvedBase) {
      throw new Error(`Dateipfad verlässt Zielverzeichnis: ${entryName}`);
    }

    if (typeByte === '5') {
      fs.mkdirSync(targetPath, { recursive: true });
      continue;
    }

    fileCount += 1;
    totalExtractedBytes += size;
    if (fileCount > MAX_TAR_ENTRIES || totalExtractedBytes > MAX_EXTRACTED_BUNDLE_BYTES) {
      throw new Error('Update-Archiv überschreitet zulässige Datei- oder Größenlimits.');
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, payload);
  }

  return fileCount;
}

function collectFilesRecursive(dirPath: string, prefix: string): Array<{ name: string; content: Buffer }> {
  const results: Array<{ name: string; content: Buffer }> = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('pizzaschleppa-update-') && entry.name.endsWith('.tar.gz')) continue;
    if (entry.name.startsWith('pizzaschleppa-update-') && entry.name.endsWith('.sha256')) continue;
    const full = path.join(dirPath, entry.name);
    const rel = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full, rel));
    } else if (entry.isFile()) {
      results.push({ name: rel, content: fs.readFileSync(full) });
    }
  }
  return results;
}

export function createUpdateBundleFromBuild(options: {
  appDir: string;
  version: string;
  commit: string;
  outDir?: string;
}): {
  bundlePath: string;
  checksumPath: string;
  sha256: string;
  sizeBytes: number;
  manifest: UpdateManifest;
} {
  const resolvedApp = path.resolve(options.appDir);
  const distDir = path.join(resolvedApp, 'dist');
  const pkgPath = path.join(resolvedApp, 'package.json');

  if (!fs.existsSync(path.join(distDir, 'server.mjs')) || !fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error('dist/server.mjs oder dist/index.html fehlt. Bitte zuerst Build ausführen.');
  }

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
    version?: string;
    dependencies?: Record<string, string>;
  };

  const requiredDependencies: Record<string, string> = {};
  for (const dep of ['express', 'multer', 'dotenv', '@google/genai']) {
    if (pkg.dependencies?.[dep]) {
      requiredDependencies[dep] = pkg.dependencies[dep];
    }
  }

  const manifest: UpdateManifest = {
    format: UPDATE_BUNDLE_FORMAT,
    version: options.version.trim(),
    commit: options.commit.trim() || 'local',
    builtAt: new Date().toISOString(),
    requiredDependencies,
  };

  const pkgUpdated = JSON.stringify({ ...pkg, version: manifest.version }, null, 2) + '\n';
  const distEntries = collectFilesRecursive(distDir, 'dist').filter(
    (e) => e.name !== 'dist/update-manifest.json'
  );

  const archiveEntries: Array<{ name: string; content: Buffer }> = [
    { name: 'update-manifest.json', content: Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf-8') },
    { name: 'package.json', content: Buffer.from(pkgUpdated, 'utf-8') },
    ...distEntries,
  ];

  const tgz = packTarGzArchive(archiveEntries);
  const sha256 = crypto.createHash('sha256').update(tgz).digest('hex');

  const safeVer = manifest.version.replace(/[^A-Za-z0-9._-]/g, '-');
  const fileName = `pizzaschleppa-update-v${safeVer}.tar.gz`;
  const targetDir = path.resolve(options.outDir || distDir);
  fs.mkdirSync(targetDir, { recursive: true });

  const bundlePath = path.join(targetDir, fileName);
  const checksumPath = path.join(targetDir, `${fileName}.sha256`);
  fs.writeFileSync(bundlePath, tgz);
  fs.writeFileSync(checksumPath, `${sha256}  ${fileName}\n`, 'utf-8');

  return {
    bundlePath,
    checksumPath,
    sha256,
    sizeBytes: tgz.length,
    manifest,
  };
}

function resolveBundleRoot(stagingDir: string): string {
  if (fs.existsSync(path.join(stagingDir, 'dist', 'server.mjs'))) {
    return stagingDir;
  }
  const topEntries = fs.readdirSync(stagingDir, { withFileTypes: true }).filter((e) => e.isDirectory());
  if (topEntries.length === 1) {
    const nested = path.join(stagingDir, topEntries[0].name);
    if (fs.existsSync(path.join(nested, 'dist', 'server.mjs'))) {
      return nested;
    }
  }
  throw new Error('Ungültiges Update-Paket: dist/server.mjs wurde im Archiv nicht gefunden.');
}

function checkDependencyCompatibility(appDir: string, requiredDependencies?: Record<string, string>): void {
  if (!requiredDependencies) return;
  const nodeModulesDir = path.join(path.resolve(appDir), 'node_modules');
  if (!fs.existsSync(nodeModulesDir)) return;

  for (const [pkgName, requiredRange] of Object.entries(requiredDependencies)) {
    const installedPkgPath = path.join(nodeModulesDir, ...pkgName.split('/'), 'package.json');
    if (!fs.existsSync(installedPkgPath)) {
      throw new Error(
        `Dieses Update benötigt die neue Laufzeit-Abhängigkeit „${pkgName}“. Bitte einmalig ein aktuelles Docker-Image pullen.`
      );
    }
    try {
      const installedPkg = JSON.parse(fs.readFileSync(installedPkgPath, 'utf-8')) as { version?: string };
      const installedMajor = Number.parseInt((installedPkg.version || '').split('.')[0] || '', 10);
      const reqMatch = requiredRange.match(/(\d+)\./);
      const reqMajor = reqMatch ? Number.parseInt(reqMatch[1], 10) : NaN;
      if (Number.isFinite(installedMajor) && Number.isFinite(reqMajor) && installedMajor < reqMajor) {
        throw new Error(
          `Dieses Update benötigt ${pkgName} >= v${reqMajor} (installiert: v${installedPkg.version}). Bitte einmalig das neue Docker-Image pullen.`
        );
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Dieses Update benötigt')) {
        throw err;
      }
    }
  }
}

export function applyUpdateBundleBytes(
  tgzBytes: Buffer,
  options: {
    appDir: string;
    dataDir: string;
    currentVersion: string;
    sourceLabel: string;
    expectedSha256?: string;
  }
): { manifest: UpdateManifest; backupAvailable: boolean } {
  const resolvedApp = path.resolve(options.appDir);
  const resolvedData = path.resolve(options.dataDir);
  const distDir = path.join(resolvedApp, 'dist');
  const backupDir = path.join(resolvedApp, 'dist.backup');
  const stagingDir = path.join(resolvedData, `.update-staging-${Date.now()}`);

  if (options.expectedSha256) {
    const actualSha = crypto.createHash('sha256').update(tgzBytes).digest('hex').toLowerCase();
    const expected = options.expectedSha256.trim().split(/\s+/)[0].toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(expected) || actualSha !== expected) {
      throw new Error('SHA-256 Prüfsumme des Update-Pakets stimmt nicht überein.');
    }
  }

  try {
    extractTarGzSafely(tgzBytes, stagingDir);
    const rootDir = resolveBundleRoot(stagingDir);
    const stagedDist = path.join(rootDir, 'dist');
    const stagedServer = path.join(stagedDist, 'server.mjs');
    const stagedHtml = path.join(stagedDist, 'index.html');

    if (!fs.existsSync(stagedServer) || !fs.existsSync(stagedHtml)) {
      throw new Error('Update-Paket unvollständig: dist/server.mjs oder dist/index.html fehlt.');
    }

    let manifest: UpdateManifest = {
      format: UPDATE_BUNDLE_FORMAT,
      version: options.currentVersion,
      commit: 'manual',
      builtAt: new Date().toISOString(),
    };

    const manifestPath = path.join(rootDir, 'update-manifest.json');
    if (fs.existsSync(manifestPath)) {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as Partial<UpdateManifest>;
      if (parsed.format && parsed.format !== UPDATE_BUNDLE_FORMAT) {
        throw new Error(`Nicht unterstütztes Update-Format: ${parsed.format}`);
      }
      manifest = {
        format: UPDATE_BUNDLE_FORMAT,
        version: typeof parsed.version === 'string' && parsed.version.trim() ? parsed.version.trim() : options.currentVersion,
        commit: typeof parsed.commit === 'string' && parsed.commit.trim() ? parsed.commit.trim() : 'manual',
        builtAt: typeof parsed.builtAt === 'string' ? parsed.builtAt : new Date().toISOString(),
        requiredDependencies: parsed.requiredDependencies,
      };
    } else {
      const pkgPath = path.join(rootDir, 'package.json');
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: string };
        if (pkg.version?.trim()) manifest.version = pkg.version.trim();
      }
    }

    checkDependencyCompatibility(resolvedApp, manifest.requiredDependencies);

    const installedAt = new Date().toISOString();
    const installedManifest: UpdateManifest = {
      ...manifest,
      installedAt,
      source: options.sourceLabel,
    };
    fs.writeFileSync(
      path.join(stagedDist, 'update-manifest.json'),
      JSON.stringify(installedManifest, null, 2) + '\n',
      'utf-8'
    );

    // Ensure launcher.mjs remains available if the bundle omitted it
    const currentLauncher = path.join(distDir, 'launcher.mjs');
    const stagedLauncher = path.join(stagedDist, 'launcher.mjs');
    if (!fs.existsSync(stagedLauncher) && fs.existsSync(currentLauncher)) {
      fs.copyFileSync(currentLauncher, stagedLauncher);
    }

    // Back up current dist cleanly before replacing
    if (fs.existsSync(distDir)) {
      fs.rmSync(backupDir, { recursive: true, force: true });
      fs.cpSync(distDir, backupDir, { recursive: true });
      const currentPkgPath = path.join(resolvedApp, 'package.json');
      if (fs.existsSync(currentPkgPath)) {
        fs.copyFileSync(currentPkgPath, path.join(backupDir, '.package.backup.json'));
      }
    }

    // Replace active dist contents cleanly
    const stagedNext = path.join(resolvedApp, `.dist-next-${Date.now()}`);
    fs.cpSync(stagedDist, stagedNext, { recursive: true });
    fs.rmSync(distDir, { recursive: true, force: true });
    fs.renameSync(stagedNext, distDir);

    // Sync package.json version if writable
    const stagedPkg = path.join(rootDir, 'package.json');
    if (fs.existsSync(stagedPkg)) {
      try {
        fs.copyFileSync(stagedPkg, path.join(resolvedApp, 'package.json'));
      } catch {
        // Non-fatal if package.json is read-only
      }
    }

    const prevState = readUpdateState(resolvedData);
    const historyEntry: UpdateHistoryEntry = {
      timestamp: installedAt,
      action: 'install',
      fromVersion: options.currentVersion,
      toVersion: installedManifest.version,
      source: options.sourceLabel,
      status: 'success',
    };
    writeUpdateState(resolvedData, {
      status: 'restarting',
      lastCheckedAt: prevState.lastCheckedAt,
      lastUpdatedAt: installedAt,
      previousVersion: options.currentVersion,
      targetVersion: installedManifest.version,
      history: [historyEntry, ...prevState.history].slice(0, 20),
    });

    return {
      manifest: installedManifest,
      backupAvailable: fs.existsSync(path.join(backupDir, 'server.mjs')),
    };
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

export function rollbackDistBackup(
  appDir: string,
  dataDir: string,
  reason = 'Manuelles Rollback im Admin-Bereich ausgelöst.'
): RuntimeBuildInfo {
  const resolvedApp = path.resolve(appDir);
  const resolvedData = path.resolve(dataDir);
  const distDir = path.join(resolvedApp, 'dist');
  const backupDir = path.join(resolvedApp, 'dist.backup');

  if (!fs.existsSync(path.join(backupDir, 'server.mjs'))) {
    throw new Error('Keine Sicherung einer vorherigen Version (dist.backup) vorhanden.');
  }

  const currentInfo = resolveRuntimeBuildInfo(resolvedApp);
  const restoredTemp = path.join(resolvedApp, `.dist-rollback-${Date.now()}`);
  fs.cpSync(backupDir, restoredTemp, { recursive: true });
  const pkgBackup = path.join(restoredTemp, '.package.backup.json');
  if (fs.existsSync(pkgBackup)) {
    try {
      fs.copyFileSync(pkgBackup, path.join(resolvedApp, 'package.json'));
    } catch {
      // Ignore if package.json is read-only
    }
    fs.rmSync(pkgBackup, { force: true });
  }
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.renameSync(restoredTemp, distDir);

  const restoredInfo = resolveRuntimeBuildInfo(resolvedApp);
  const now = new Date().toISOString();
  const prevState = readUpdateState(resolvedData);
  const historyEntry: UpdateHistoryEntry = {
    timestamp: now,
    action: 'rollback',
    fromVersion: currentInfo.version,
    toVersion: restoredInfo.version,
    source: 'backup',
    status: 'rolled_back',
    message: reason,
  };
  writeUpdateState(resolvedData, {
    status: 'rolled_back',
    lastCheckedAt: prevState.lastCheckedAt,
    lastUpdatedAt: now,
    rolledBackFrom: currentInfo.version,
    targetVersion: restoredInfo.version,
    errorMessage: reason,
    history: [historyEntry, ...prevState.history].slice(0, 20),
  });

  return restoredInfo;
}

async function fetchGithubResponse(
  rawUrl: string,
  accept: string,
  githubToken?: string
): Promise<Response> {
  let currentUrl = validateGithubDownloadUrl(rawUrl).toString();
  for (let hop = 0; hop < 6; hop++) {
    const headers: Record<string, string> = {
      Accept: accept,
      'User-Agent': 'pizzaschleppa-music-updater/1.0',
    };
    const parsedHost = new URL(currentUrl).hostname.toLowerCase();
    // Only send GitHub auth token directly to github.com / api.github.com
    if (githubToken && (parsedHost === 'api.github.com' || parsedHost === 'github.com')) {
      headers.Authorization = `Bearer ${githubToken}`;
    }

    const res = await fetch(currentUrl, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(25000),
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) {
        throw new Error('GitHub-Weiterleitung ohne Zieladresse erhalten.');
      }
      const resolvedNext = new URL(loc, currentUrl).toString();
      currentUrl = validateGithubDownloadUrl(resolvedNext).toString();
      continue;
    }

    return res;
  }
  throw new Error('Zu viele Weiterleitungen beim Abrufen von GitHub.');
}

interface RawGithubAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
  content_type?: string;
}

interface RawGithubRelease {
  tag_name?: string;
  name?: string;
  published_at?: string;
  created_at?: string;
  prerelease?: boolean;
  draft?: boolean;
  body?: string;
  html_url?: string;
  assets?: RawGithubAsset[];
}

export async function fetchGithubReleases(
  repo: string,
  githubToken?: string
): Promise<GithubReleaseSummary[]> {
  const normalized = normalizeGithubRepo(repo);
  if (!normalized) {
    throw new Error('Ungültiges GitHub-Repository (erwartet: besitzer/repository).');
  }
  const apiUrl = `https://api.github.com/repos/${normalized}/releases?per_page=10`;
  const res = await fetchGithubResponse(apiUrl, 'application/vnd.github+json', githubToken);

  if (res.status === 404) {
    throw new Error(`GitHub-Repository „${normalized}“ oder Releases nicht gefunden.`);
  }
  if (!res.ok) {
    throw new Error(`GitHub API Fehler (${res.status}).`);
  }

  const rawList = (await res.json()) as RawGithubRelease[];
  if (!Array.isArray(rawList)) return [];

  const results: GithubReleaseSummary[] = [];
  for (const rel of rawList) {
    if (rel.draft || !rel.tag_name) continue;
    const assets = Array.isArray(rel.assets) ? rel.assets : [];

    const bundleRaw = assets.find(
      (a) =>
        typeof a.name === 'string' &&
        /^pizzaschleppa-update-.*\.tar\.gz$/i.test(a.name) &&
        typeof a.browser_download_url === 'string'
    );
    const checksumRaw = bundleRaw
      ? assets.find(
          (a) =>
            a.name === `${bundleRaw.name}.sha256` && typeof a.browser_download_url === 'string'
        )
      : undefined;

    const bundleAsset: GithubReleaseAssetInfo | null = bundleRaw
      ? {
          name: bundleRaw.name!,
          downloadUrl: validateGithubDownloadUrl(bundleRaw.browser_download_url!).toString(),
          size: Number(bundleRaw.size || 0),
          contentType: String(bundleRaw.content_type || 'application/gzip'),
        }
      : null;

    const checksumAsset: GithubReleaseAssetInfo | null = checksumRaw
      ? {
          name: checksumRaw.name!,
          downloadUrl: validateGithubDownloadUrl(checksumRaw.browser_download_url!).toString(),
          size: Number(checksumRaw.size || 0),
          contentType: String(checksumRaw.content_type || 'text/plain'),
        }
      : null;

    results.push({
      tagName: rel.tag_name,
      version: extractReleaseVersion(rel.tag_name, bundleAsset?.name),
      name: rel.name || rel.tag_name,
      publishedAt: rel.published_at || rel.created_at || '',
      prerelease: Boolean(rel.prerelease),
      body: typeof rel.body === 'string' ? rel.body : '',
      htmlUrl: typeof rel.html_url === 'string' ? rel.html_url : '',
      bundleAsset,
      checksumAsset,
    });
  }

  return results;
}

export async function downloadGithubBinaryAsset(
  url: string,
  githubToken?: string,
  maxBytes = MAX_COMPRESSED_BUNDLE_BYTES
): Promise<Buffer> {
  const res = await fetchGithubResponse(url, 'application/octet-stream', githubToken);
  if (!res.ok) {
    throw new Error(`Download von GitHub fehlgeschlagen (${res.status}).`);
  }
  const lenHeader = Number.parseInt(res.headers.get('content-length') || '0', 10);
  if (lenHeader > maxBytes) {
    throw new Error('Heruntergeladenes Update-Paket überschreitet das Größenlimit.');
  }
  const ab = await res.arrayBuffer();
  const buf = Buffer.from(ab);
  if (buf.length > maxBytes) {
    throw new Error('Heruntergeladenes Update-Paket überschreitet das Größenlimit.');
  }
  return buf;
}

import express from 'express';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import type {
  Album,
  BootstrapPayload,
  Collection,
  MusicLibrary,
  Song,
  SongRequest,
  SongRequestStatus,
  UserRole,
  UserSettings,
  UserStatus,
} from './src/types';
import {
  deriveFallbackTagsFromFilename,
  detectAudioFormat,
  parseAudioFileBytes,
  type ParsedAudioCover,
  type ParsedAudioTags,
} from './src/utils/audioMetadata';
import { decodeLyricsBytes, extractLrcMetadata, normalizeLyricsText } from './src/utils/lyrics';
import { sortSongRequests } from './src/utils/songRequests';
import { ensureSynthesizedTrack } from './src/server/audioSynth';
import {
  canUserAccessMediaFilename,
  canUserAccessSong,
  DEFAULT_USER_SETTINGS,
  filterAlbumsForUser,
  filterSongsForUser,
  normalizeUserSettings,
} from './src/server/musicLibraries';
import {
  createInitialDatabaseState,
  LEGACY_DEMO_ALBUM_IDS,
  LEGACY_DEMO_COLLECTION_IDS,
  LEGACY_DEMO_SONG_IDS,
  SEED_AUDIO_SPECS,
  type DatabaseState,
} from './src/server/seedData';
import {
  hashPassword,
  resolveAdminEnvConfig,
  sanitizeUser,
  signMediaToken,
  signSessionToken,
  verifyMediaToken,
  verifyPassword,
  verifySessionToken,
  type StoredUser,
} from './src/server/auth';
import {
  applyUpdateBundleBytes,
  downloadGithubBinaryAsset,
  fetchGithubReleases,
  finalizePendingUpdateState,
  isReleaseNewerThanCurrent,
  normalizeGithubRepo,
  readUpdateState,
  resolveRuntimeBuildInfo,
  RESTART_EXIT_CODE,
  rollbackDistBackup,
  writeUpdateState,
} from './src/server/selfUpdate';

const APP_DIR = path.resolve(process.env.PIZZASCHLEPPA_APP_DIR || process.cwd());
const PORT = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(APP_DIR, 'data'));
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'db.json');

const RUNTIME_BUILD = resolveRuntimeBuildInfo(APP_DIR);
const APP_VERSION = RUNTIME_BUILD.version;
const GIT_SHA = RUNTIME_BUILD.commit;
const ENV_GITHUB_REPO = normalizeGithubRepo(process.env.UPDATE_GITHUB_REPO);
const DEFAULT_GITHUB_REPO = normalizeGithubRepo(process.env.UPDATE_GITHUB_REPO_DEFAULT);

finalizePendingUpdateState(DATA_DIR, APP_VERSION);

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Ensure all seed WAV tracks exist so every song in the catalog plays real audio
for (const spec of SEED_AUDIO_SPECS) {
  ensureSynthesizedTrack(UPLOADS_DIR, spec);
}

function readAudioBytesForParsing(filePath: string, totalSize: number): Buffer {
  if (totalSize <= 48 * 1024 * 1024) {
    return fs.readFileSync(filePath);
  }
  const readBytes = Math.min(totalSize, 16 * 1024 * 1024);
  const fd = fs.openSync(filePath, 'r');
  try {
    const head = Buffer.alloc(readBytes);
    const bytesRead = fs.readSync(fd, head, 0, head.length, 0);
    return head.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
}

function saveExtractedCover(songId: string, cover: ParsedAudioCover): string | undefined {
  const ext =
    cover.mimeType === 'image/png'
      ? '.png'
      : cover.mimeType === 'image/webp'
        ? '.webp'
        : cover.mimeType === 'image/gif'
          ? '.gif'
          : '.jpg';
  const safeId = songId.replace(/[^a-zA-Z0-9_-]/g, '') || `${Date.now()}`;
  const filename = `cover-${safeId}${ext}`;
  const resolvedBase = path.resolve(UPLOADS_DIR);
  const resolvedTarget = path.resolve(resolvedBase, filename);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) return undefined;
  fs.writeFileSync(resolvedTarget, cover.data);
  return `/media/${filename}`;
}

function enrichSongFormatMetadata(song: Song): boolean {
  let changed = false;
  const legacyRecord = song as unknown as Record<string, unknown>;
  if ('bpm' in legacyRecord) {
    delete legacyRecord.bpm;
    changed = true;
  }
  if ('genre' in legacyRecord) {
    delete legacyRecord.genre;
    changed = true;
  }
  if ('moods' in legacyRecord) {
    delete legacyRecord.moods;
    changed = true;
  }
  if (!song.audioFormat) {
    song.audioFormat = detectAudioFormat(song.audioUrl);
    changed = true;
  }
  if (typeof song.lyrics === 'string' && song.lyrics.length > 0) {
    const repairedLyrics = normalizeLyricsText(song.lyrics).trim();
    if (repairedLyrics !== song.lyrics) {
      song.lyrics = repairedLyrics;
      changed = true;
    }
  }
  if (song.audioUrl.startsWith('/media/') && (!song.sampleRateHz || !song.bitDepth || !song.coverUrl || !song.lyrics)) {
    const filePath = path.join(UPLOADS_DIR, path.basename(song.audioUrl));
    if (fs.existsSync(filePath)) {
      try {
        const stat = fs.statSync(filePath);
        const bytes = readAudioBytesForParsing(filePath, stat.size);
        const parsed = parseAudioFileBytes(bytes, song.audioUrl, undefined, stat.size);
        if (song.audioFormat !== parsed.format) {
          song.audioFormat = parsed.format;
          changed = true;
        }
        if (parsed.sampleRateHz && !song.sampleRateHz) {
          song.sampleRateHz = parsed.sampleRateHz;
          changed = true;
        }
        if (parsed.bitDepth && !song.bitDepth) {
          song.bitDepth = parsed.bitDepth;
          changed = true;
        }
        if (parsed.durationSec && song.durationSec <= 0) {
          song.durationSec = parsed.durationSec;
          changed = true;
        }
        if (!song.lyrics && parsed.tags.lyrics) {
          song.lyrics = normalizeLyricsText(parsed.tags.lyrics).trim();
          changed = true;
        }
        if (!song.coverUrl && parsed.cover) {
          song.coverUrl = saveExtractedCover(song.id, parsed.cover);
          if (song.coverUrl) changed = true;
        }
      } catch {
        // Ignore read error for non-standard files
      }
    }
  }
  return changed;
}

function reconcileAdminFromEnv(state: DatabaseState): boolean {
  const envConfig = resolveAdminEnvConfig();
  let changed = false;

  // Remove legacy unhashed demo accounts and orphaned demo artifacts
  const legacyDemoIds = new Set(['u-lina', 'u-timo']);
  const beforeUsers = state.users.length;
  state.users = state.users.filter((u) => !legacyDemoIds.has(u.id) && (Boolean(u.passwordHash) || u.role === 'admin'));
  if (state.users.length !== beforeUsers) changed = true;

  // Purge legacy demo albums, demo songs, and demo collections if migrated from an older db.json
  const beforeAlbums = state.albums.length;
  state.albums = state.albums.filter((a) => !LEGACY_DEMO_ALBUM_IDS.has(a.id));
  if (state.albums.length !== beforeAlbums) changed = true;

  const beforeSongs = state.songs.length;
  const removedSeedSongIds = new Set<string>();
  state.songs = state.songs.filter((s) => {
    const isLegacySeed = LEGACY_DEMO_SONG_IDS.has(s.id) || s.audioUrl.startsWith('/media/seed-');
    if (isLegacySeed) {
      removedSeedSongIds.add(s.id);
      return false;
    }
    return true;
  });
  if (state.songs.length !== beforeSongs) changed = true;

  if (!Array.isArray(state.musicLibraries)) {
    state.musicLibraries = [];
    changed = true;
  }

  const validUserIds = new Set(state.users.map((u) => u.id));
  const validSongIds = new Set(state.songs.map((s) => s.id));
  const validLibIds = new Set(state.musicLibraries.map((l) => l.id));

  for (const lib of state.musicLibraries) {
    const cleanedAllowed = lib.allowedUserIds.filter((id) => validUserIds.has(id));
    if (cleanedAllowed.length !== lib.allowedUserIds.length) {
      lib.allowedUserIds = cleanedAllowed;
      changed = true;
    }
  }

  for (const song of state.songs) {
    if (Array.isArray(song.libraryIds)) {
      const cleaned = Array.from(new Set(song.libraryIds.filter((id) => validLibIds.has(id))));
      if (cleaned.length !== song.libraryIds.length) {
        song.libraryIds = cleaned;
        changed = true;
      }
    }
  }

  for (const alb of state.albums) {
    const rec = alb as unknown as Record<string, unknown>;
    if ('genre' in rec) {
      delete rec.genre;
      changed = true;
    }
  }

  for (const req of state.songRequests) {
    const rec = req as unknown as Record<string, unknown>;
    if ('genre' in rec) {
      delete rec.genre;
      changed = true;
    }
  }

  for (const u of state.users) {
    const rec = u as unknown as Record<string, unknown>;
    if ('preferredGenres' in rec) {
      delete rec.preferredGenres;
      changed = true;
    }
    const normalizedSettings = normalizeUserSettings(u.settings);
    if (!u.settings || JSON.stringify(u.settings) !== JSON.stringify(normalizedSettings)) {
      u.settings = normalizedSettings;
      changed = true;
    }
  }

  const beforeCols = state.collections.length;
  state.collections = state.collections.filter(
    (c) => validUserIds.has(c.ownerId) && !LEGACY_DEMO_COLLECTION_IDS.has(c.id)
  );
  if (state.collections.length !== beforeCols) changed = true;

  if (removedSeedSongIds.size > 0) {
    for (const album of state.albums) {
      album.trackOrder = album.trackOrder.filter((id) => validSongIds.has(id));
    }
    for (const col of state.collections) {
      col.songIds = col.songIds.filter((id) => validSongIds.has(id));
    }
    for (const u of state.users) {
      u.favoriteSongIds = u.favoriteSongIds.filter((id) => validSongIds.has(id));
      u.playHistory = u.playHistory.filter((p) => validSongIds.has(p.songId));
    }
  }

  const beforeReqs = state.songRequests.length;
  state.songRequests = state.songRequests.filter((r) => validUserIds.has(r.requestedById));
  if (state.songRequests.length !== beforeReqs) changed = true;

  let admin = state.users.find((u) => u.id === 'u-admin') ?? state.users.find((u) => u.role === 'admin');
  if (!admin) {
    admin = {
      id: 'u-admin',
      name: envConfig.name,
      email: envConfig.email,
      role: 'admin',
      status: 'active',
      settings: { ...DEFAULT_USER_SETTINGS },
      favoriteSongIds: [],
      playHistory: [],
      createdAt: new Date().toISOString(),
    };
    state.users.unshift(admin);
    changed = true;
  }

  if (admin.role !== 'admin') {
    admin.role = 'admin';
    changed = true;
  }
  if (admin.status !== 'active') {
    admin.status = 'active';
    changed = true;
  }

  // Sync admin identity from explicit env vars or replace legacy demo admin name
  if (process.env.ADMIN_USER?.trim() && admin.name !== envConfig.name) {
    admin.name = envConfig.name;
    changed = true;
  } else if (admin.name === 'Jonas Lindner') {
    admin.name = envConfig.name;
    changed = true;
  }

  if ((process.env.ADMIN_EMAIL?.trim() || process.env.ADMIN_USER?.trim()) && admin.email !== envConfig.email) {
    admin.email = envConfig.email;
    changed = true;
  } else if (admin.name === 'admin' && admin.email === 'admin@pizzaschleppa.de' && envConfig.email) {
    admin.email = envConfig.email;
    changed = true;
  }

  // When ADMIN_PASSWORD env var is provided, it always overrides stored admin password hash
  if (envConfig.password.length > 0 && !verifyPassword(envConfig.password, admin.passwordHash)) {
    admin.passwordHash = hashPassword(envConfig.password);
    changed = true;
  }

  return changed;
}

function loadDatabase(): DatabaseState {
  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as DatabaseState;
      if (Array.isArray(parsed.users) && Array.isArray(parsed.albums) && Array.isArray(parsed.songs)) {
        if (!Array.isArray(parsed.collections)) {
          parsed.collections = [];
        }
        if (!Array.isArray(parsed.songRequests)) {
          parsed.songRequests = [];
        }
        if (!Array.isArray(parsed.musicLibraries)) {
          parsed.musicLibraries = [];
        }
        let dbChanged = false;
        for (const s of parsed.songs) {
          if (enrichSongFormatMetadata(s)) {
            dbChanged = true;
          }
        }
        if (reconcileAdminFromEnv(parsed)) {
          dbChanged = true;
        }
        if (dbChanged) {
          saveDatabase(parsed);
        }
        return parsed;
      }
    } catch {
      // Fall back to fresh seed if file is corrupted
    }
  }
  const envConfig = resolveAdminEnvConfig();
  const initial = createInitialDatabaseState({
    name: envConfig.name,
    email: envConfig.email,
    passwordHash: envConfig.password.length > 0 ? hashPassword(envConfig.password) : undefined,
  });
  for (const s of initial.songs) {
    enrichSongFormatMetadata(s);
  }
  saveDatabase(initial);
  return initial;
}

function saveDatabase(state: DatabaseState): void {
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DB_PATH);
}

let db: DatabaseState = loadDatabase();

function isAdminSetupRequired(): boolean {
  if (resolveAdminEnvConfig().password.length > 0) return false;
  return !db.users.some((u) => u.role === 'admin' && u.status === 'active' && Boolean(u.passwordHash));
}

function resolveValidLibraryIds(raw: unknown): string[] {
  const validIds = new Set(db.musicLibraries.map((l) => l.id));
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .filter((item): item is string => typeof item === 'string')
          .map((s) => s.trim())
          .filter((id) => validIds.has(id))
      )
    );
  }
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        return resolveValidLibraryIds(JSON.parse(trimmed));
      } catch {
        return [];
      }
    }
    return Array.from(
      new Set(
        trimmed
          .split(',')
          .map((s) => s.trim())
          .filter((id) => validIds.has(id))
      )
    );
  }
  return [];
}

function buildBootstrapPayload(userId?: string | null): BootstrapPayload {
  const activeUser = userId
    ? db.users.find((u) => u.id === userId && u.status === 'active') ?? null
    : null;

  if (!activeUser) {
    return {
      currentUser: null,
      requiresAdminSetup: isAdminSetupRequired(),
      users: [],
      albums: [],
      songs: [],
      collections: [],
      songRequests: [],
    };
  }

  const isAdmin = activeUser.role === 'admin';
  const visibleSongs = filterSongsForUser(activeUser, db.songs, db.musicLibraries, isAdmin);
  const visibleSongIds = new Set(visibleSongs.map((s) => s.id));
  const visibleAlbums = filterAlbumsForUser(activeUser, db.albums, db.songs, db.musicLibraries);

  const rawSanitized = sanitizeUser(activeUser);
  const sanitizedUser = {
    ...rawSanitized,
    settings: normalizeUserSettings(rawSanitized.settings),
    favoriteSongIds: rawSanitized.favoriteSongIds.filter((id) => visibleSongIds.has(id)),
    playHistory: rawSanitized.playHistory.filter((p) => visibleSongIds.has(p.songId)),
  };

  const userCollections = db.collections
    .filter((c) => c.ownerId === activeUser.id)
    .map((c) => ({
      ...c,
      songIds: c.songIds.filter((id) => visibleSongIds.has(id)),
    }));

  const visibleRequests = isAdmin
    ? sortSongRequests(db.songRequests)
    : sortSongRequests(db.songRequests.filter((r) => r.requestedById === activeUser.id));

  return {
    currentUser: sanitizedUser,
    requiresAdminSetup: isAdminSetupRequired(),
    mediaToken: signMediaToken(activeUser.id),
    users: isAdmin
      ? db.users.map((u) => ({
          ...sanitizeUser(u),
          settings: normalizeUserSettings(u.settings),
        }))
      : [],
    albums: visibleAlbums,
    songs: visibleSongs,
    collections: userCollections,
    songRequests: visibleRequests,
    ...(isAdmin ? { musicLibraries: db.musicLibraries } : {}),
  };
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
    const base = path
      .basename(file.originalname, path.extname(file.originalname))
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-')
      .slice(0, 40);
    cb(null, `${Date.now()}-${randomUUID().slice(0, 8)}-${base || 'media'}${ext}`);
  },
});

const ALLOWED_AUDIO_EXTS = new Set(['.flac', '.mp3', '.wav', '.ogg', '.opus', '.m4a', '.aac']);
const ALLOWED_COVER_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_LYRICS_EXTS = new Set(['.lrc', '.txt']);

const upload = multer({
  storage,
  limits: { fileSize: 150 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (file.fieldname === 'audioFile') {
      const mimeOk =
        file.mimetype.startsWith('audio/') ||
        file.mimetype === 'application/x-flac' ||
        file.mimetype === 'application/octet-stream';
      if (ALLOWED_AUDIO_EXTS.has(ext) || mimeOk) {
        cb(null, true);
      } else {
        cb(new Error('Nicht unterstütztes Audioformat. Erlaubt sind FLAC, MP3, WAV, OGG und AAC.'));
      }
      return;
    }
    if (file.fieldname === 'lrcFile') {
      const mimeOk =
        file.mimetype.startsWith('text/') ||
        file.mimetype === 'application/octet-stream' ||
        file.mimetype === 'application/x-subrip';
      if (ALLOWED_LYRICS_EXTS.has(ext) || mimeOk) {
        cb(null, true);
      } else {
        cb(new Error('Für Songtexte sind nur .lrc oder .txt Dateien erlaubt.'));
      }
      return;
    }
    if (file.fieldname === 'coverFile') {
      if (ALLOWED_COVER_EXTS.has(ext) || file.mimetype.startsWith('image/')) {
        cb(null, true);
      } else {
        cb(new Error('Nicht unterstütztes Bildformat für das Cover.'));
      }
      return;
    }
    cb(null, true);
  },
});

function resolveTrustProxy(rawValue: string | undefined): boolean | number | string {
  if (!rawValue || rawValue.trim() === '') return 1;
  const trimmed = rawValue.trim().toLowerCase();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  const asNum = Number.parseInt(trimmed, 10);
  if (!Number.isNaN(asNum) && String(asNum) === trimmed) return asNum;
  return rawValue.trim();
}

interface AuthedRequest extends express.Request {
  authUser?: StoredUser;
}

function resolveRequestUser(req: express.Request): StoredUser | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) return null;
  const user = db.users.find((u) => u.id === payload.sub && u.status === 'active');
  return user ?? null;
}

function requireAuth(req: AuthedRequest, res: express.Response, next: express.NextFunction): void {
  const user = resolveRequestUser(req);
  if (!user) {
    res.status(401).json({ error: 'Anmeldung erforderlich.' });
    return;
  }
  req.authUser = user;
  next();
}

function requireAdmin(req: AuthedRequest, res: express.Response, next: express.NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Administrator-Rechte erforderlich.' });
    return;
  }
  next();
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', resolveTrustProxy(process.env.TRUST_PROXY));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    const corsOrigin = process.env.CORS_ORIGIN?.trim();
    if (corsOrigin && req.headers.origin === corsOrigin) {
      res.setHeader('Access-Control-Allow-Origin', corsOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  app.use(express.json({ limit: '5mb' }));

  function requireMediaAuth(req: express.Request, res: express.Response, next: express.NextFunction): void {
    let mediaUser = resolveRequestUser(req);
    if (!mediaUser) {
      const rawMt = typeof req.query.mt === 'string' ? req.query.mt.trim() : '';
      const mediaPayload = verifyMediaToken(rawMt);
      if (mediaPayload) {
        mediaUser = db.users.find((u) => u.id === mediaPayload.sub && u.status === 'active') ?? null;
      }
    }
    if (!mediaUser) {
      res.status(401).json({ error: 'Anmeldung erforderlich.' });
      return;
    }
    if (!canUserAccessMediaFilename(mediaUser, req.path, db)) {
      res.status(403).json({ error: 'Kein Zugriff auf diese Mediendatei.' });
      return;
    }
    next();
  }

  // Serve uploaded & synthesized audio/cover assets with canonical MIME type, auth gate & byte-range streaming
  app.use(
    '/media',
    requireMediaAuth,
    express.static(UPLOADS_DIR, {
      acceptRanges: true,
      etag: true,
      lastModified: true,
      maxAge: '1d',
      setHeaders: (res, filePath) => {
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        const lower = filePath.toLowerCase();
        if (lower.endsWith('.flac')) {
          res.setHeader('Content-Type', 'audio/flac');
        } else if (lower.endsWith('.wav')) {
          res.setHeader('Content-Type', 'audio/wav');
        } else if (lower.endsWith('.mp3')) {
          res.setHeader('Content-Type', 'audio/mpeg');
        } else if (lower.endsWith('.ogg') || lower.endsWith('.opus')) {
          res.setHeader('Content-Type', 'audio/ogg');
        } else if (lower.endsWith('.m4a')) {
          res.setHeader('Content-Type', 'audio/mp4');
        } else if (lower.endsWith('.aac')) {
          res.setHeader('Content-Type', 'audio/aac');
        } else if (lower.endsWith('.webp')) {
          res.setHeader('Content-Type', 'image/webp');
        }
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      service: 'pizzaschleppa-music',
      version: APP_VERSION,
      commit: GIT_SHA,
      uptimeSec: Math.round(process.uptime()),
      songs: db.songs.length,
      albums: db.albums.length,
      requiresAdminSetup: isAdminSetupRequired(),
    });
  });

  app.get('/api/bootstrap', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const authUser = resolveRequestUser(req);
    res.json(buildBootstrapPayload(authUser?.id ?? null));
  });

  app.post('/api/auth/setup-admin', (req, res) => {
    if (!isAdminSetupRequired()) {
      res.status(409).json({ error: 'Administrator-Konto ist bereits eingerichtet.' });
      return;
    }

    const { username, email, password } = req.body as {
      username?: string;
      email?: string;
      password?: string;
    };

    const trimmedName = (username ?? '').trim();
    const trimmedEmail = (email ?? '').trim().toLowerCase();
    const rawPassword = typeof password === 'string' ? password : '';

    if (trimmedName.length < 2) {
      res.status(400).json({ error: 'Benutzername muss mindestens 2 Zeichen lang sein.' });
      return;
    }
    if (rawPassword.length < 8) {
      res.status(400).json({ error: 'Passwort muss mindestens 8 Zeichen lang sein.' });
      return;
    }

    let admin = db.users.find((u) => u.id === 'u-admin') ?? db.users.find((u) => u.role === 'admin');
    if (!admin) {
      admin = {
        id: 'u-admin',
        name: trimmedName,
        email: trimmedEmail || `${trimmedName.toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'admin'}@pizzaschleppa.local`,
        role: 'admin',
        status: 'active',
        settings: { ...DEFAULT_USER_SETTINGS },
        favoriteSongIds: [],
        playHistory: [],
        createdAt: new Date().toISOString(),
      };
      db.users.unshift(admin);
    } else {
      admin.name = trimmedName;
      admin.email =
        trimmedEmail ||
        (trimmedName.includes('@')
          ? trimmedName.toLowerCase()
          : `${trimmedName.toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'admin'}@pizzaschleppa.local`);
      admin.role = 'admin';
      admin.status = 'active';
    }

    admin.passwordHash = hashPassword(rawPassword);
    saveDatabase(db);

    const token = signSessionToken(admin);
    res.status(201).json({ token, bootstrap: buildBootstrapPayload(admin.id) });
  });

  app.post('/api/auth/login', (req, res) => {
    const { identifier, password } = req.body as { identifier?: string; password?: string };
    const normalized = (identifier ?? '').trim().toLowerCase();
    const rawPassword = typeof password === 'string' ? password : '';

    if (!normalized || !rawPassword) {
      res.status(400).json({ error: 'Benutzername/E-Mail und Passwort eingeben.' });
      return;
    }

    const found = db.users.find(
      (u) => u.email.toLowerCase() === normalized || u.name.toLowerCase() === normalized
    );
    if (!found || !verifyPassword(rawPassword, found.passwordHash)) {
      res.status(401).json({ error: 'Ungültige Anmeldedaten.' });
      return;
    }
    if (found.status === 'suspended') {
      res.status(403).json({ error: 'Dieses Konto ist derzeit deaktiviert.' });
      return;
    }

    const token = signSessionToken(found);
    res.json({ token, bootstrap: buildBootstrapPayload(found.id) });
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.status(204).end();
  });

  // Toggle favorite song for authenticated user
  app.post('/api/users/:id/favorites/toggle', requireAuth, (req: AuthedRequest, res) => {
    if (req.authUser!.id !== req.params.id && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Keine Berechtigung für dieses Nutzerkonto.' });
      return;
    }
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'Nutzer nicht gefunden.' });
      return;
    }
    const { songId } = req.body as { songId?: string };
    const song = db.songs.find((s) => s.id === songId);
    if (!songId || !song) {
      res.status(400).json({ error: 'Ungültige Titel-ID.' });
      return;
    }
    if (!canUserAccessSong(req.authUser!, song, db.musicLibraries)) {
      res.status(403).json({ error: 'Kein Zugriff auf diesen Titel.' });
      return;
    }

    const exists = user.favoriteSongIds.includes(songId);
    if (exists) {
      user.favoriteSongIds = user.favoriteSongIds.filter((id) => id !== songId);
    } else {
      user.favoriteSongIds = [songId, ...user.favoriteSongIds];
    }
    saveDatabase(db);
    res.json(buildBootstrapPayload(req.authUser!.id));
  });

  // Record a play event for authenticated user
  app.post('/api/users/:id/play', requireAuth, (req: AuthedRequest, res) => {
    if (req.authUser!.id !== req.params.id && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Keine Berechtigung für dieses Nutzerkonto.' });
      return;
    }
    const user = db.users.find((u) => u.id === req.params.id);
    const { songId } = req.body as { songId?: string };
    const song = db.songs.find((s) => s.id === songId);
    if (!user || !song) {
      res.status(404).json({ error: 'Nutzer oder Titel nicht gefunden.' });
      return;
    }
    if (!canUserAccessSong(req.authUser!, song, db.musicLibraries)) {
      res.status(403).json({ error: 'Kein Zugriff auf diesen Titel.' });
      return;
    }

    song.playCount += 1;
    const now = new Date().toISOString();
    const existing = user.playHistory.find((p) => p.songId === song.id);
    if (existing) {
      existing.count += 1;
      existing.playedAt = now;
    } else {
      user.playHistory.unshift({ songId: song.id, playedAt: now, count: 1 });
    }
    saveDatabase(db);
    res.json(buildBootstrapPayload(req.authUser!.id));
  });

  // Update user settings & profile (display name, playback/UI settings, optional password change)
  app.patch('/api/users/:id/settings', requireAuth, (req: AuthedRequest, res) => {
    if (req.authUser!.id !== req.params.id && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Keine Berechtigung für dieses Nutzerkonto.' });
      return;
    }
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'Nutzer nicht gefunden.' });
      return;
    }

    const { name, currentPassword, newPassword, settings } = req.body as {
      name?: string;
      currentPassword?: string;
      newPassword?: string;
      settings?: Partial<UserSettings>;
    };

    if (typeof name === 'string') {
      const trimmedName = name.trim();
      if (trimmedName.length < 2) {
        res.status(400).json({ error: 'Der Anzeigename muss mindestens 2 Zeichen lang sein.' });
        return;
      }
      const duplicate = db.users.some(
        (u) => u.id !== user.id && u.name.toLowerCase() === trimmedName.toLowerCase()
      );
      if (duplicate) {
        res.status(409).json({ error: 'Dieser Benutzername wird bereits verwendet.' });
        return;
      }
      user.name = trimmedName;
    }

    if (typeof newPassword === 'string' && newPassword.length > 0) {
      if (user.id === 'u-admin' && resolveAdminEnvConfig().password.length > 0) {
        res.status(409).json({
          error: 'Das Admin-Passwort wird über die Umgebungsvariable ADMIN_PASSWORD gesteuert.',
        });
        return;
      }
      if (newPassword.length < 8) {
        res.status(400).json({ error: 'Das neue Passwort muss mindestens 8 Zeichen lang sein.' });
        return;
      }
      if (req.authUser!.role !== 'admin' || req.authUser!.id === user.id) {
        if (!currentPassword || !verifyPassword(currentPassword, user.passwordHash)) {
          res.status(403).json({ error: 'Das aktuelle Passwort ist nicht korrekt.' });
          return;
        }
      }
      user.passwordHash = hashPassword(newPassword);
    }

    if (settings && typeof settings === 'object') {
      user.settings = normalizeUserSettings(settings, normalizeUserSettings(user.settings));
    }

    saveDatabase(db);
    res.json(buildBootstrapPayload(req.authUser!.id));
  });

  // Private collections (Playlists) CRUD
  app.post('/api/collections', requireAuth, (req: AuthedRequest, res) => {
    const owner = req.authUser!;
    const { name, description, songIds } = req.body as {
      name?: string;
      description?: string;
      songIds?: string[];
    };
    if (!name || !name.trim()) {
      res.status(400).json({ error: 'Bitte einen Playlist-Namen eingeben.' });
      return;
    }
    const now = new Date().toISOString();
    const newCol: Collection = {
      id: `col-${Date.now()}`,
      ownerId: owner.id,
      name: name.trim(),
      description: (description ?? '').trim(),
      isPrivate: true,
      songIds: Array.isArray(songIds)
        ? songIds.filter((id) => {
            const s = db.songs.find((item) => item.id === id);
            return Boolean(s && canUserAccessSong(owner, s, db.musicLibraries));
          })
        : [],
      createdAt: now,
      updatedAt: now,
    };
    db.collections.unshift(newCol);
    saveDatabase(db);
    res.status(201).json({ collection: newCol, bootstrap: buildBootstrapPayload(owner.id) });
  });

  app.patch('/api/collections/:id', requireAuth, (req: AuthedRequest, res) => {
    const col = db.collections.find((c) => c.id === req.params.id);
    if (!col) {
      res.status(404).json({ error: 'Playlist nicht gefunden.' });
      return;
    }
    if (col.ownerId !== req.authUser!.id) {
      res.status(403).json({ error: 'Keine Berechtigung für diese Playlist.' });
      return;
    }
    const { name, description, addSongId, removeSongId, songIds } = req.body as {
      name?: string;
      description?: string;
      addSongId?: string;
      removeSongId?: string;
      songIds?: string[];
    };

    if (typeof name === 'string' && name.trim()) {
      col.name = name.trim();
    }
    if (typeof description === 'string') {
      col.description = description.trim();
    }
    if (addSongId) {
      const song = db.songs.find((s) => s.id === addSongId);
      if (song && canUserAccessSong(req.authUser!, song, db.musicLibraries) && !col.songIds.includes(addSongId)) {
        col.songIds.push(addSongId);
      }
    }
    if (removeSongId) {
      col.songIds = col.songIds.filter((id) => id !== removeSongId);
    }
    if (Array.isArray(songIds)) {
      col.songIds = songIds.filter((id) => {
        const s = db.songs.find((item) => item.id === id);
        return Boolean(s && canUserAccessSong(req.authUser!, s, db.musicLibraries));
      });
    }
    col.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ collection: col, bootstrap: buildBootstrapPayload(req.authUser!.id) });
  });

  app.delete('/api/collections/:id', requireAuth, (req: AuthedRequest, res) => {
    const col = db.collections.find((c) => c.id === req.params.id);
    if (!col) {
      res.status(404).json({ error: 'Playlist nicht gefunden.' });
      return;
    }
    if (col.ownerId !== req.authUser!.id) {
      res.status(403).json({ error: 'Keine Berechtigung für diese Playlist.' });
      return;
    }
    db.collections = db.collections.filter((c) => c.id !== req.params.id);
    saveDatabase(db);
    res.json(buildBootstrapPayload(req.authUser!.id));
  });

  // ADMIN ENDPOINTS: Songs Upload, Edit, Delete, Lyrics
  app.post(
    '/api/songs/upload',
    requireAuth,
    requireAdmin,
    upload.fields([
      { name: 'audioFile', maxCount: 1 },
      { name: 'lrcFile', maxCount: 1 },
      { name: 'coverFile', maxCount: 1 },
    ]),
    (req: AuthedRequest, res) => {
      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const audioFile = files?.audioFile?.[0];
      const lrcFile = files?.lrcFile?.[0];
      const coverFile = files?.coverFile?.[0];

      const {
        title,
        artist,
        albumId,
        albumTitle,
        trackNumber,
        musicalKey,
        durationSec,
        lyrics,
        explicit,
        synthStyle,
        requestId,
        libraryIds,
      } = req.body as Record<string, string | undefined>;

      let lrcFileText = '';
      if (lrcFile) {
        const lrcPath = path.join(UPLOADS_DIR, lrcFile.filename);
        try {
          lrcFileText = normalizeLyricsText(decodeLyricsBytes(fs.readFileSync(lrcPath))).trim();
        } finally {
          fs.rmSync(lrcPath, { force: true });
        }
      }

      if (!audioFile && (!title?.trim() || !artist?.trim())) {
        res.status(400).json({
          error: 'Bitte eine Audiodatei auswählen oder Titel und Interpret manuell angeben.',
        });
        return;
      }

      const songId = `s-${Date.now()}-${randomUUID().slice(0, 6)}`;
      let audioUrl = '';
      let audioFormat = 'WAV';
      let sampleRateHz: number | undefined;
      let bitDepth: number | undefined;
      let extractedTags: ParsedAudioTags = {};
      let extractedCover: ParsedAudioCover | undefined;
      let parsedDuration = Math.max(0, Number.parseInt(durationSec || '0', 10) || 0);

      if (audioFile) {
        audioUrl = `/media/${audioFile.filename}`;
        audioFormat = detectAudioFormat(audioFile.originalname, audioFile.mimetype);
        try {
          const uploadedPath = path.join(UPLOADS_DIR, audioFile.filename);
          const stat = fs.statSync(uploadedPath);
          const fileBytes = readAudioBytesForParsing(uploadedPath, stat.size);
          const parsedMeta = parseAudioFileBytes(
            fileBytes,
            audioFile.originalname,
            audioFile.mimetype,
            stat.size
          );
          audioFormat = parsedMeta.format;
          sampleRateHz = parsedMeta.sampleRateHz;
          bitDepth = parsedMeta.bitDepth;
          extractedTags = parsedMeta.tags;
          extractedCover = parsedMeta.cover;
          if (parsedMeta.durationSec && parsedMeta.durationSec > 0) {
            parsedDuration = parsedMeta.durationSec;
          }
        } catch {
          // Fallback to provided durationSec & filename-based format
        }
      }

      const filenameFallback = audioFile
        ? deriveFallbackTagsFromFilename(audioFile.originalname)
        : { title: 'Unbenannter Titel', artist: 'Unbekannter Interpret' };

      const finalLyrics =
        lrcFileText ||
        (lyrics ? normalizeLyricsText(lyrics).trim() : '') ||
        (extractedTags.lyrics ? normalizeLyricsText(extractedTags.lyrics).trim() : '');
      const lrcMeta = finalLyrics ? extractLrcMetadata(finalLyrics) : {};

      const finalTitle =
        title?.trim() || extractedTags.title || lrcMeta.title || filenameFallback.title;
      const finalArtist =
        artist?.trim() ||
        extractedTags.artist ||
        (filenameFallback.artist !== 'Unbekannter Interpret'
          ? filenameFallback.artist
          : lrcMeta.artist || filenameFallback.artist);

      const finalMusicalKey = musicalKey?.trim() || extractedTags.musicalKey || '';

      let coverUrl = coverFile ? `/media/${coverFile.filename}` : undefined;
      if (!coverUrl && extractedCover) {
        try {
          coverUrl = saveExtractedCover(songId, extractedCover);
        } catch {
          // Ignore write errors for cover extraction
        }
      }

      // Resolve target album (explicit albumId, matched/auto-created album from tag or manual albumTitle, or standalone Single)
      let targetAlbum: Album | null = null;
      if (albumId && albumId !== '__none__') {
        targetAlbum = db.albums.find((a) => a.id === albumId) ?? null;
      }
      if (!targetAlbum && albumId !== '__none__') {
        const candidateAlbumName = (
          albumTitle?.trim() ||
          extractedTags.album ||
          lrcMeta.album ||
          ''
        ).trim();
        if (candidateAlbumName) {
          const normalizedAlb = candidateAlbumName.toLowerCase();
          targetAlbum =
            db.albums.find((a) => a.title.trim().toLowerCase() === normalizedAlb) ?? null;
          if (!targetAlbum) {
            targetAlbum = {
              id: `alb-${Date.now()}-${randomUUID().slice(0, 6)}`,
              title: candidateAlbumName,
              artist: finalArtist,
              releaseYear: extractedTags.year ?? new Date().getFullYear(),
              coverUrl: coverUrl || '',
              accentHue: '#2563EB',
              description: '',
              trackOrder: [],
            };
            db.albums.unshift(targetAlbum);
          } else if (coverUrl && !targetAlbum.coverUrl) {
            targetAlbum.coverUrl = coverUrl;
          }
        }
      }

      if (!audioFile) {
        // Generate a real playable studio track when admin submits manual track metadata without audio file
        const validStyle =
          synthStyle === 'ambient' ||
          synthStyle === 'electronic' ||
          synthStyle === 'acoustic' ||
          synthStyle === 'indie'
            ? synthStyle
            : 'indie';
        audioUrl = ensureSynthesizedTrack(UPLOADS_DIR, {
          filename: `upload-${songId}.wav`,
          tempo: 108,
          baseFreq: 146.83,
          chordIntervals: [1, 1.25, 1.5, 1.875],
          style: validStyle,
          durationSec: 24,
        });
        audioFormat = 'WAV';
        sampleRateHz = 22050;
        bitDepth = 16;
        if (parsedDuration <= 0) parsedDuration = 24;
      }

      const manualTrackNum = trackNumber?.trim() ? Number.parseInt(trackNumber, 10) : NaN;
      const finalTrackNumber =
        Number.isFinite(manualTrackNum) && manualTrackNum > 0
          ? manualTrackNum
          : extractedTags.trackNumber ?? (targetAlbum ? targetAlbum.trackOrder.length + 1 : 1);

      const resolvedLibraryIds = resolveValidLibraryIds(libraryIds);

      const newSong: Song = {
        id: songId,
        title: finalTitle,
        artist: finalArtist,
        albumId: targetAlbum ? targetAlbum.id : '',
        trackNumber: finalTrackNumber,
        musicalKey: finalMusicalKey,
        durationSec: parsedDuration,
        audioUrl,
        audioFormat,
        sampleRateHz,
        bitDepth,
        coverUrl,
        lyrics: finalLyrics,
        explicit: explicit === 'true',
        playCount: 0,
        uploadedBy: req.authUser!.id,
        createdAt: new Date().toISOString(),
        libraryIds: resolvedLibraryIds,
      };

      db.songs.unshift(newSong);
      if (targetAlbum && !targetAlbum.trackOrder.includes(newSong.id)) {
        targetAlbum.trackOrder.push(newSong.id);
      }
      if (requestId) {
        const linkedRequest = db.songRequests.find((r) => r.id === requestId);
        if (linkedRequest) {
          linkedRequest.status = 'uploaded';
          linkedRequest.adminNote = `Hochgeladen als „${newSong.title}“.`;
          linkedRequest.updatedAt = new Date().toISOString();
        }
      }
      saveDatabase(db);
      res.status(201).json({ song: newSong, bootstrap: buildBootstrapPayload(req.authUser!.id) });
    }
  );

  app.patch('/api/songs/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const song = db.songs.find((s) => s.id === req.params.id);
    if (!song) {
      res.status(404).json({ error: 'Titel nicht gefunden.' });
      return;
    }
    const { title, artist, albumId, musicalKey, lyrics, explicit, trackNumber, libraryIds } =
      req.body as Partial<Song>;

    if (typeof title === 'string' && title.trim()) song.title = title.trim();
    if (typeof artist === 'string' && artist.trim()) song.artist = artist.trim();
    if (typeof musicalKey === 'string') song.musicalKey = musicalKey.trim();
    if (typeof lyrics === 'string') song.lyrics = normalizeLyricsText(lyrics);
    if (typeof explicit === 'boolean') song.explicit = explicit;
    if (typeof trackNumber === 'number' && Number.isFinite(trackNumber)) {
      song.trackNumber = Math.max(1, Math.round(trackNumber));
    }
    if ('libraryIds' in (req.body as Record<string, unknown>)) {
      song.libraryIds = resolveValidLibraryIds(libraryIds);
    }

    if (typeof albumId === 'string' && albumId !== song.albumId) {
      const oldAlbum = db.albums.find((a) => a.id === song.albumId);
      if (oldAlbum) {
        oldAlbum.trackOrder = oldAlbum.trackOrder.filter((id) => id !== song.id);
      }
      if (albumId === '') {
        song.albumId = '';
      } else {
        const newAlbum = db.albums.find((a) => a.id === albumId);
        if (newAlbum) {
          song.albumId = newAlbum.id;
          if (!newAlbum.trackOrder.includes(song.id)) {
            newAlbum.trackOrder.push(song.id);
          }
        }
      }
    }

    saveDatabase(db);
    res.json({ song, bootstrap: buildBootstrapPayload(req.authUser!.id) });
  });

  app.put(
    '/api/songs/:id/lyrics',
    requireAuth,
    requireAdmin,
    upload.single('lrcFile'),
    (req: AuthedRequest, res) => {
      const song = db.songs.find((s) => s.id === req.params.id);
      if (!song) {
        if (req.file) {
          fs.rmSync(path.join(UPLOADS_DIR, req.file.filename), { force: true });
        }
        res.status(404).json({ error: 'Titel nicht gefunden.' });
        return;
      }

      if (req.file) {
        const lrcPath = path.join(UPLOADS_DIR, req.file.filename);
        try {
          song.lyrics = normalizeLyricsText(decodeLyricsBytes(fs.readFileSync(lrcPath))).trim();
        } finally {
          fs.rmSync(lrcPath, { force: true });
        }
      } else {
        const { lyrics } = (req.body ?? {}) as { lyrics?: string };
        song.lyrics = typeof lyrics === 'string' ? normalizeLyricsText(lyrics) : '';
      }
      saveDatabase(db);
      res.json({ song, bootstrap: buildBootstrapPayload(req.authUser!.id) });
    }
  );

  app.delete('/api/songs/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const song = db.songs.find((s) => s.id === req.params.id);
    if (!song) {
      res.status(404).json({ error: 'Titel nicht gefunden.' });
      return;
    }
    db.songs = db.songs.filter((s) => s.id !== req.params.id);
    for (const album of db.albums) {
      album.trackOrder = album.trackOrder.filter((id) => id !== req.params.id);
    }
    for (const col of db.collections) {
      col.songIds = col.songIds.filter((id) => id !== req.params.id);
    }
    for (const user of db.users) {
      user.favoriteSongIds = user.favoriteSongIds.filter((id) => id !== req.params.id);
      user.playHistory = user.playHistory.filter((p) => p.songId !== req.params.id);
    }
    saveDatabase(db);
    res.json(buildBootstrapPayload(req.authUser!.id));
  });

  // ADMIN ENDPOINTS: Albums CRUD
  app.post('/api/albums', requireAuth, requireAdmin, upload.single('coverFile'), (req: AuthedRequest, res) => {
    const { title, artist, releaseYear, description, coverUrl, accentHue } = req.body as Record<string, string>;
    if (!title?.trim() || !artist?.trim()) {
      res.status(400).json({ error: 'Albumtitel und Interpret sind erforderlich.' });
      return;
    }
    const fileCover = req.file ? `/media/${req.file.filename}` : '';
    const newAlbum: Album = {
      id: `alb-${Date.now()}`,
      title: title.trim(),
      artist: artist.trim(),
      releaseYear: Number.parseInt(releaseYear || '2026', 10) || 2026,
      coverUrl: fileCover || (coverUrl || '').trim() || '/src/assets/images/album_nachtschicht_1796664410826.jpg',
      accentHue: (accentHue || '#C83E2B').trim(),
      description: (description || '').trim(),
      trackOrder: [],
    };
    db.albums.unshift(newAlbum);
    saveDatabase(db);
    res.status(201).json({ album: newAlbum, bootstrap: buildBootstrapPayload(req.authUser!.id) });
  });

  app.patch('/api/albums/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const album = db.albums.find((a) => a.id === req.params.id);
    if (!album) {
      res.status(404).json({ error: 'Album nicht gefunden.' });
      return;
    }
    const { title, artist, releaseYear, description, accentHue, trackOrder } = req.body as Partial<Album>;
    if (typeof title === 'string' && title.trim()) album.title = title.trim();
    if (typeof artist === 'string' && artist.trim()) album.artist = artist.trim();
    if (typeof description === 'string') album.description = description.trim();
    if (typeof accentHue === 'string' && accentHue.trim()) album.accentHue = accentHue.trim();
    if (typeof releaseYear === 'number' && Number.isFinite(releaseYear)) album.releaseYear = releaseYear;
    if (Array.isArray(trackOrder)) {
      album.trackOrder = trackOrder.filter((id) => db.songs.some((s) => s.id === id));
      album.trackOrder.forEach((songId, idx) => {
        const s = db.songs.find((item) => item.id === songId);
        if (s) s.trackNumber = idx + 1;
      });
    }
    saveDatabase(db);
    res.json({ album, bootstrap: buildBootstrapPayload(req.authUser!.id) });
  });

  app.delete('/api/albums/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const album = db.albums.find((a) => a.id === req.params.id);
    if (!album) {
      res.status(404).json({ error: 'Album nicht gefunden.' });
      return;
    }
    for (const song of db.songs) {
      if (song.albumId === album.id) {
        song.albumId = '';
      }
    }
    db.albums = db.albums.filter((a) => a.id !== req.params.id);
    saveDatabase(db);
    res.json(buildBootstrapPayload(req.authUser!.id));
  });

  // ADMIN ENDPOINTS: Musiksammlungen (Logical storage partitions, invisible to regular listeners)
  app.post('/api/libraries', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { name, description, visibility, allowedUserIds, songIds } = req.body as {
      name?: string;
      description?: string;
      visibility?: 'all' | 'restricted';
      allowedUserIds?: string[];
      songIds?: string[];
    };

    const trimmedName = (name ?? '').trim();
    if (!trimmedName) {
      res.status(400).json({ error: 'Bitte einen Namen für die Musiksammlung eingeben.' });
      return;
    }
    if (db.musicLibraries.some((l) => l.name.toLowerCase() === trimmedName.toLowerCase())) {
      res.status(409).json({ error: 'Eine Musiksammlung mit diesem Namen existiert bereits.' });
      return;
    }

    const validUserIds = new Set(db.users.map((u) => u.id));
    const cleanedAllowed = Array.isArray(allowedUserIds)
      ? Array.from(new Set(allowedUserIds.filter((id) => validUserIds.has(id))))
      : [];
    const now = new Date().toISOString();

    const newLib: MusicLibrary = {
      id: `lib-${Date.now()}`,
      name: trimmedName,
      description: (description ?? '').trim(),
      visibility: visibility === 'restricted' ? 'restricted' : 'all',
      allowedUserIds: cleanedAllowed,
      createdAt: now,
      updatedAt: now,
    };

    db.musicLibraries.unshift(newLib);

    if (Array.isArray(songIds) && songIds.length > 0) {
      const targetIds = new Set(songIds);
      for (const song of db.songs) {
        if (targetIds.has(song.id)) {
          const existing = Array.isArray(song.libraryIds) ? song.libraryIds : [];
          if (!existing.includes(newLib.id)) {
            song.libraryIds = [...existing, newLib.id];
          }
        }
      }
    }

    saveDatabase(db);
    res.status(201).json({ library: newLib, bootstrap: buildBootstrapPayload(req.authUser!.id) });
  });

  app.patch('/api/libraries/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const lib = db.musicLibraries.find((l) => l.id === req.params.id);
    if (!lib) {
      res.status(404).json({ error: 'Musiksammlung nicht gefunden.' });
      return;
    }

    const { name, description, visibility, allowedUserIds, addSongId, removeSongId, songIds } =
      req.body as {
        name?: string;
        description?: string;
        visibility?: 'all' | 'restricted';
        allowedUserIds?: string[];
        addSongId?: string;
        removeSongId?: string;
        songIds?: string[];
      };

    if (typeof name === 'string') {
      const trimmedName = name.trim();
      if (!trimmedName) {
        res.status(400).json({ error: 'Der Name der Musiksammlung darf nicht leer sein.' });
        return;
      }
      if (
        db.musicLibraries.some(
          (l) => l.id !== lib.id && l.name.toLowerCase() === trimmedName.toLowerCase()
        )
      ) {
        res.status(409).json({ error: 'Eine andere Musiksammlung trägt bereits diesen Namen.' });
        return;
      }
      lib.name = trimmedName;
    }

    if (typeof description === 'string') {
      lib.description = description.trim();
    }
    if (visibility === 'all' || visibility === 'restricted') {
      lib.visibility = visibility;
    }
    if (Array.isArray(allowedUserIds)) {
      const validUserIds = new Set(db.users.map((u) => u.id));
      lib.allowedUserIds = Array.from(
        new Set(allowedUserIds.filter((id) => validUserIds.has(id)))
      );
    }

    if (addSongId) {
      const targetSong = db.songs.find((s) => s.id === addSongId);
      if (targetSong) {
        const existing = Array.isArray(targetSong.libraryIds) ? targetSong.libraryIds : [];
        if (!existing.includes(lib.id)) {
          targetSong.libraryIds = [...existing, lib.id];
        }
      }
    }

    if (removeSongId) {
      const targetSong = db.songs.find((s) => s.id === removeSongId);
      if (targetSong && Array.isArray(targetSong.libraryIds)) {
        targetSong.libraryIds = targetSong.libraryIds.filter((id) => id !== lib.id);
      }
    }

    if (Array.isArray(songIds)) {
      const desiredIds = new Set(songIds);
      for (const song of db.songs) {
        const existing = Array.isArray(song.libraryIds) ? song.libraryIds : [];
        if (desiredIds.has(song.id)) {
          if (!existing.includes(lib.id)) {
            song.libraryIds = [...existing, lib.id];
          }
        } else if (existing.includes(lib.id)) {
          song.libraryIds = existing.filter((id) => id !== lib.id);
        }
      }
    }

    lib.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ library: lib, bootstrap: buildBootstrapPayload(req.authUser!.id) });
  });

  app.delete('/api/libraries/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const lib = db.musicLibraries.find((l) => l.id === req.params.id);
    if (!lib) {
      res.status(404).json({ error: 'Musiksammlung nicht gefunden.' });
      return;
    }
    for (const song of db.songs) {
      if (Array.isArray(song.libraryIds)) {
        song.libraryIds = song.libraryIds.filter((id) => id !== lib.id);
      }
    }
    db.musicLibraries = db.musicLibraries.filter((l) => l.id !== lib.id);
    saveDatabase(db);
    res.json(buildBootstrapPayload(req.authUser!.id));
  });

  // ADMIN ENDPOINTS: User Management
  app.post('/api/users', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { name, email, password, role } = req.body as {
      name?: string;
      email?: string;
      password?: string;
      role?: UserRole;
    };
    if (!name?.trim() || !email?.trim()) {
      res.status(400).json({ error: 'Name und E-Mail-Adresse sind erforderlich.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Ein Initialpasswort mit mindestens 8 Zeichen ist erforderlich.' });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedName = name.trim().toLowerCase();
    if (db.users.some((u) => u.email.toLowerCase() === normalizedEmail || u.name.toLowerCase() === normalizedName)) {
      res.status(409).json({ error: 'Ein Konto mit diesem Namen oder dieser E-Mail existiert bereits.' });
      return;
    }
    const newUser: StoredUser = {
      id: `u-${Date.now()}`,
      name: name.trim(),
      email: normalizedEmail,
      role: role === 'admin' ? 'admin' : 'listener',
      status: 'active',
      settings: { ...DEFAULT_USER_SETTINGS },
      favoriteSongIds: [],
      playHistory: [],
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(password),
    };
    db.users.push(newUser);
    saveDatabase(db);
    res.status(201).json({ user: sanitizeUser(newUser), bootstrap: buildBootstrapPayload(req.authUser!.id) });
  });

  app.patch('/api/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'Nutzerkonto nicht gefunden.' });
      return;
    }
    const { name, email, password, role, status } = req.body as {
      name?: string;
      email?: string;
      password?: string;
      role?: UserRole;
      status?: UserStatus;
    };

    if (typeof name === 'string' && name.trim()) user.name = name.trim();
    if (typeof email === 'string' && email.trim()) user.email = email.trim().toLowerCase();
    if (typeof password === 'string' && password.length > 0) {
      if (password.length < 8) {
        res.status(400).json({ error: 'Neues Passwort muss mindestens 8 Zeichen lang sein.' });
        return;
      }
      user.passwordHash = hashPassword(password);
    }
    if (role === 'admin' || role === 'listener') {
      // Prevent locking out the last active admin
      if (user.role === 'admin' && role === 'listener') {
        const otherActiveAdmins = db.users.filter((u) => u.id !== user.id && u.role === 'admin' && u.status === 'active');
        if (otherActiveAdmins.length === 0) {
          res.status(400).json({ error: 'Mindestens ein aktiver Administrator muss erhalten bleiben.' });
          return;
        }
      }
      user.role = role;
    }
    if (status === 'active' || status === 'suspended') {
      if (user.role === 'admin' && status === 'suspended') {
        const otherActiveAdmins = db.users.filter((u) => u.id !== user.id && u.role === 'admin' && u.status === 'active');
        if (otherActiveAdmins.length === 0) {
          res.status(400).json({ error: 'Der letzte aktive Administrator kann nicht deaktiviert werden.' });
          return;
        }
      }
      user.status = status;
    }

    saveDatabase(db);
    res.json({ user: sanitizeUser(user), bootstrap: buildBootstrapPayload(req.authUser!.id) });
  });

  app.delete('/api/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Nutzer nicht gefunden.' });
      return;
    }
    if (target.role === 'admin') {
      const otherAdmins = db.users.filter((u) => u.id !== target.id && u.role === 'admin' && u.status === 'active');
      if (otherAdmins.length === 0) {
        res.status(400).json({ error: 'Der letzte Administrator kann nicht gelöscht werden.' });
        return;
      }
    }
    db.users = db.users.filter((u) => u.id !== target.id);
    db.collections = db.collections.filter((c) => c.ownerId !== target.id);
    for (const lib of db.musicLibraries) {
      lib.allowedUserIds = lib.allowedUserIds.filter((id) => id !== target.id);
    }
    saveDatabase(db);
    res.json(buildBootstrapPayload(req.authUser!.id));
  });

  // SONG UPLOAD REQUESTS (Users request songs, Admins review & fulfill)
  app.post('/api/song-requests', requireAuth, (req: AuthedRequest, res) => {
    const requester = req.authUser!;
    const { title, artist, albumHint, referenceUrl, note } = req.body as {
      title?: string;
      artist?: string;
      albumHint?: string;
      referenceUrl?: string;
      note?: string;
    };

    if (!title?.trim() || !artist?.trim()) {
      res.status(400).json({ error: 'Titel und Interpret sind Pflichtfelder.' });
      return;
    }

    const now = new Date().toISOString();
    const newReq: SongRequest = {
      id: `req-${Date.now()}`,
      requestedById: requester.id,
      requestedByName: requester.name,
      title: title.trim(),
      artist: artist.trim(),
      albumHint: (albumHint ?? '').trim(),
      referenceUrl: (referenceUrl ?? '').trim(),
      note: (note ?? '').trim(),
      status: 'pending',
      adminNote: '',
      createdAt: now,
      updatedAt: now,
    };

    db.songRequests.unshift(newReq);
    saveDatabase(db);
    res.status(201).json({ songRequest: newReq, bootstrap: buildBootstrapPayload(requester.id) });
  });

  app.patch('/api/song-requests/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const item = db.songRequests.find((r) => r.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Song-Anfrage nicht gefunden.' });
      return;
    }
    const { status, adminNote } = req.body as {
      status?: SongRequestStatus;
      adminNote?: string;
    };
    if (status === 'pending' || status === 'approved' || status === 'uploaded' || status === 'rejected') {
      item.status = status;
    }
    if (typeof adminNote === 'string') {
      item.adminNote = adminNote.trim();
    }
    item.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ songRequest: item, bootstrap: buildBootstrapPayload(req.authUser!.id) });
  });

  app.delete('/api/song-requests/:id', requireAuth, (req: AuthedRequest, res) => {
    const item = db.songRequests.find((r) => r.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Song-Anfrage nicht gefunden.' });
      return;
    }
    if (req.authUser!.role !== 'admin' && item.requestedById !== req.authUser!.id) {
      res.status(403).json({ error: 'Keine Berechtigung für diese Song-Anfrage.' });
      return;
    }
    db.songRequests = db.songRequests.filter((r) => r.id !== req.params.id);
    saveDatabase(db);
    res.json(buildBootstrapPayload(req.authUser!.id));
  });

  // --- SYSTEM STATUS & IN-CONTAINER SELF-UPDATE ROUTES (ADMIN ONLY) ---
  const resolveConfiguredGithubRepo = (): string => {
    if (ENV_GITHUB_REPO) return ENV_GITHUB_REPO;
    const stored = normalizeGithubRepo(db.systemSettings?.githubRepo);
    if (stored) return stored;
    return DEFAULT_GITHUB_REPO || '';
  };

  const buildSystemStatusPayload = () => {
    const backupAvailable = fs.existsSync(path.join(APP_DIR, 'dist.backup', 'server.mjs'));
    return {
      version: APP_VERSION,
      commit: GIT_SHA,
      isHotUpdated: RUNTIME_BUILD.isHotUpdated,
      installedAt: RUNTIME_BUILD.installedAt,
      updateSource: RUNTIME_BUILD.updateSource,
      uptimeSec: Math.round(process.uptime()),
      nodeVersion: process.version,
      managedRestart: process.env.PIZZASCHLEPPA_MANAGED === '1',
      backupAvailable,
      githubRepo: resolveConfiguredGithubRepo(),
      githubRepoLocked: Boolean(ENV_GITHUB_REPO),
      hasGithubToken: Boolean(process.env.GITHUB_TOKEN?.trim()),
      updateState: readUpdateState(DATA_DIR),
    };
  };

  const updateBundleUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 30 * 1024 * 1024 },
  });

  let activeServerInstance: import('node:http').Server | null = null;
  const triggerProcessRestart = (): boolean => {
    const managed = process.env.PIZZASCHLEPPA_MANAGED === '1';
    const canExitProd = process.env.NODE_ENV === 'production' || process.env.ALLOW_UNMANAGED_EXIT === '1';
    if (!managed && !canExitProd) {
      return false;
    }
    const exitCode = managed ? RESTART_EXIT_CODE : 0;
    setTimeout(() => {
      console.log(`Triggering service restart (exit code ${exitCode})...`);
      if (activeServerInstance) {
        activeServerInstance.close(() => {
          process.exit(exitCode);
        });
        activeServerInstance.closeAllConnections?.();
        setTimeout(() => process.exit(exitCode), 2000).unref();
      } else {
        process.exit(exitCode);
      }
    }, 350).unref();
    return true;
  };

  app.get('/api/system/status', requireAuth, requireAdmin, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildSystemStatusPayload());
  });

  app.patch('/api/system/settings', requireAuth, requireAdmin, (req, res) => {
    if (ENV_GITHUB_REPO) {
      res.status(409).json({
        error: 'UPDATE_GITHUB_REPO ist über Umgebungsvariablen fest konfiguriert und kann hier nicht überschrieben werden.',
      });
      return;
    }
    const { githubRepo } = req.body as { githubRepo?: string };
    const raw = typeof githubRepo === 'string' ? githubRepo.trim() : '';
    if (!raw) {
      db.systemSettings = { ...(db.systemSettings ?? {}), githubRepo: undefined };
      saveDatabase(db);
      res.json(buildSystemStatusPayload());
      return;
    }
    const normalized = normalizeGithubRepo(raw);
    if (!normalized) {
      res.status(400).json({
        error: 'Bitte ein gültiges GitHub-Repository im Format „besitzer/repository“ angeben.',
      });
      return;
    }
    db.systemSettings = { ...(db.systemSettings ?? {}), githubRepo: normalized };
    saveDatabase(db);
    res.json(buildSystemStatusPayload());
  });

  app.get('/api/system/updates/check', requireAuth, requireAdmin, async (_req, res) => {
    const repo = resolveConfiguredGithubRepo();
    if (!repo) {
      res.status(400).json({
        error: 'Kein GitHub-Repository hinterlegt. Bitte oben „besitzer/repository“ eintragen oder ein Update-Paket manuell hochladen.',
      });
      return;
    }

    try {
      const ghToken = process.env.GITHUB_TOKEN?.trim() || undefined;
      const rawReleases = await fetchGithubReleases(repo, ghToken);
      const now = new Date().toISOString();
      const prevState = readUpdateState(DATA_DIR);
      writeUpdateState(DATA_DIR, { ...prevState, lastCheckedAt: now });

      const normalizedCurrent = APP_VERSION.trim().replace(/^v/i, '');
      const mapped = rawReleases.map((rel) => {
        const normalizedRelVer = rel.version.trim().replace(/^v/i, '');
        const isCurrent =
          normalizedRelVer === normalizedCurrent ||
          (rel.tagName !== 'edge' && rel.tagName === `v${normalizedCurrent}`);
        return {
          tagName: rel.tagName,
          version: rel.version,
          name: rel.name,
          publishedAt: rel.publishedAt,
          prerelease: rel.prerelease,
          body: rel.body,
          htmlUrl: rel.htmlUrl,
          hasBundleAsset: Boolean(rel.bundleAsset),
          bundleName: rel.bundleAsset?.name,
          bundleSizeBytes: rel.bundleAsset?.size,
          hasChecksumAsset: Boolean(rel.checksumAsset),
          isNewer: !isCurrent && isReleaseNewerThanCurrent(rel.version, APP_VERSION),
          isCurrent,
        };
      });

      const latestInstallable =
        mapped.find((r) => !r.prerelease && r.hasBundleAsset && r.isNewer) ??
        mapped.find((r) => r.hasBundleAsset && r.isNewer) ??
        null;

      res.json({
        repo,
        currentVersion: APP_VERSION,
        hasUpdate: Boolean(latestInstallable),
        latestInstallable,
        releases: mapped,
        checkedAt: now,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'GitHub Releases konnten nicht abgerufen werden.',
      });
    }
  });

  app.post('/api/system/updates/install-release', requireAuth, requireAdmin, async (req, res) => {
    const repo = resolveConfiguredGithubRepo();
    if (!repo) {
      res.status(400).json({ error: 'Kein GitHub-Repository konfiguriert.' });
      return;
    }

    const { tagName } = req.body as { tagName?: string };
    const cleanTag = typeof tagName === 'string' ? tagName.trim() : '';
    if (!cleanTag || cleanTag.length > 100) {
      res.status(400).json({ error: 'Bitte ein gültiges Release-Tag auswählen.' });
      return;
    }

    try {
      const ghToken = process.env.GITHUB_TOKEN?.trim() || undefined;
      const releases = await fetchGithubReleases(repo, ghToken);
      const chosen = releases.find((r) => r.tagName === cleanTag);
      if (!chosen) {
        res.status(404).json({ error: `Release „${cleanTag}“ wurde im Repository nicht gefunden.` });
        return;
      }
      if (!chosen.bundleAsset) {
        res.status(400).json({
          error: `Release „${cleanTag}“ enthält kein direkt installierbares Update-Paket (.tar.gz).`,
        });
        return;
      }

      const bundleBytes = await downloadGithubBinaryAsset(chosen.bundleAsset.downloadUrl, ghToken);
      let expectedSha256: string | undefined;
      if (chosen.checksumAsset) {
        const sumBuf = await downloadGithubBinaryAsset(chosen.checksumAsset.downloadUrl, ghToken, 4096);
        expectedSha256 = sumBuf.toString('utf-8').trim();
      }

      const applied = applyUpdateBundleBytes(bundleBytes, {
        appDir: APP_DIR,
        dataDir: DATA_DIR,
        currentVersion: APP_VERSION,
        sourceLabel: `GitHub ${repo}@${chosen.tagName}`,
        expectedSha256,
      });

      const restarting = triggerProcessRestart();
      res.status(202).json({
        ok: true,
        targetVersion: applied.manifest.version,
        restarting,
        managedRestart: process.env.PIZZASCHLEPPA_MANAGED === '1',
        backupAvailable: applied.backupAvailable,
        message: restarting
          ? `Update auf Version ${applied.manifest.version} installiert. Dienst startet jetzt neu...`
          : `Update auf Version ${applied.manifest.version} vorbereitet. Bitte Serverprozess neu starten.`,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Installation des Releases fehlgeschlagen.',
      });
    }
  });

  app.post(
    '/api/system/updates/upload',
    requireAuth,
    requireAdmin,
    updateBundleUpload.single('updateFile'),
    (req, res) => {
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({ error: 'Bitte ein gültiges Update-Paket (.tar.gz) auswählen.' });
        return;
      }

      try {
        const applied = applyUpdateBundleBytes(file.buffer, {
          appDir: APP_DIR,
          dataDir: DATA_DIR,
          currentVersion: APP_VERSION,
          sourceLabel: `Manueller Upload (${path.basename(file.originalname || 'update.tar.gz')})`,
        });

        const restarting = triggerProcessRestart();
        res.status(202).json({
          ok: true,
          targetVersion: applied.manifest.version,
          restarting,
          managedRestart: process.env.PIZZASCHLEPPA_MANAGED === '1',
          backupAvailable: applied.backupAvailable,
          message: restarting
            ? `Update-Paket (${applied.manifest.version}) installiert. Dienst startet jetzt neu...`
            : `Update-Paket (${applied.manifest.version}) entpackt. Bitte Serverprozess neu starten.`,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Update-Paket konnte nicht installiert werden.',
        });
      }
    }
  );

  app.post('/api/system/updates/rollback', requireAuth, requireAdmin, (_req, res) => {
    try {
      const restored = rollbackDistBackup(APP_DIR, DATA_DIR);
      const restarting = triggerProcessRestart();
      res.status(202).json({
        ok: true,
        targetVersion: restored.version,
        restarting,
        managedRestart: process.env.PIZZASCHLEPPA_MANAGED === '1',
        backupAvailable: true,
        message: restarting
          ? `Rollback auf Version ${restored.version} durchgeführt. Dienst startet jetzt neu...`
          : `Rollback auf Version ${restored.version} wiederhergestellt.`,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Rollback fehlgeschlagen.',
      });
    }
  });

  app.post('/api/system/restart', requireAuth, requireAdmin, (_req, res) => {
    const restarting = triggerProcessRestart();
    res.status(202).json({
      ok: true,
      targetVersion: APP_VERSION,
      restarting,
      managedRestart: process.env.PIZZASCHLEPPA_MANAGED === '1',
      backupAvailable: fs.existsSync(path.join(APP_DIR, 'dist.backup', 'server.mjs')),
      message: restarting
        ? 'Dienst wird neu gestartet...'
        : 'Neustart im Entwicklungsmodus wird extern verwaltet.',
    });
  });

  app.use(
    (
      err: Error,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api/')) {
        const msg =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? 'Die ausgewählte Datei überschreitet das Limit von 150 MB.'
            : err.message || 'Serverfehler beim Verarbeiten der Anfrage.';
        res.status(400).json({ error: msg });
        return;
      }
      next(err);
    }
  );

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API-Endpunkt nicht gefunden.' });
  });

  // Vite dev middleware or production static assets
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(
      express.static(distPath, {
        maxAge: '1d',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`pizzaschleppa Music server listening on http://0.0.0.0:${PORT}`);
  });
  activeServerInstance = server;

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer();

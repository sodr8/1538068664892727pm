import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import type { Album, BootstrapPayload, Collection, Song, SongRequest, SongRequestStatus, User, UserRole, UserStatus } from './src/types';
import { computeTasteProfile, generatePersonalizedPlaylists } from './src/utils/recommendations';
import { detectAudioFormat, parseAudioFileBytes } from './src/utils/audioMetadata';
import { sortSongRequests } from './src/utils/songRequests';
import { ensureSynthesizedTrack } from './src/server/audioSynth';
import { createInitialDatabaseState, SEED_AUDIO_SPECS, type DatabaseState } from './src/server/seedData';

const PORT = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'db.json');

function resolveAppVersion(): string {
  if (process.env.APP_VERSION?.trim()) return process.env.APP_VERSION.trim();
  try {
    const pkgRaw = fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8');
    const pkg = JSON.parse(pkgRaw) as { version?: string };
    if (pkg.version?.trim()) return pkg.version.trim();
  } catch {
    // Ignore missing package.json
  }
  return '0.0.0';
}

const APP_VERSION = resolveAppVersion();
const GIT_SHA = process.env.GIT_SHA?.trim() || 'local';

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Ensure all seed WAV tracks exist so every song in the catalog plays real audio
for (const spec of SEED_AUDIO_SPECS) {
  ensureSynthesizedTrack(UPLOADS_DIR, spec);
}

function enrichSongFormatMetadata(song: Song): void {
  if (!song.audioFormat) {
    song.audioFormat = detectAudioFormat(song.audioUrl);
  }
  if (song.audioUrl.startsWith('/media/') && (!song.sampleRateHz || !song.bitDepth)) {
    const filePath = path.join(UPLOADS_DIR, path.basename(song.audioUrl));
    if (fs.existsSync(filePath)) {
      try {
        const fd = fs.openSync(filePath, 'r');
        const head = Buffer.alloc(65536);
        const bytesRead = fs.readSync(fd, head, 0, head.length, 0);
        fs.closeSync(fd);
        const parsed = parseAudioFileBytes(head.subarray(0, bytesRead), song.audioUrl);
        song.audioFormat = parsed.format;
        if (parsed.sampleRateHz && !song.sampleRateHz) song.sampleRateHz = parsed.sampleRateHz;
        if (parsed.bitDepth && !song.bitDepth) song.bitDepth = parsed.bitDepth;
        if (parsed.durationSec && song.durationSec <= 0) song.durationSec = parsed.durationSec;
      } catch {
        // Ignore read error for non-standard files
      }
    }
  }
}

function loadDatabase(): DatabaseState {
  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as DatabaseState;
      if (Array.isArray(parsed.users) && Array.isArray(parsed.albums) && Array.isArray(parsed.songs)) {
        if (!Array.isArray(parsed.songRequests)) {
          parsed.songRequests = createInitialDatabaseState().songRequests;
        }
        for (const s of parsed.songs) {
          enrichSongFormatMetadata(s);
        }
        let migrated = false;
        for (const u of parsed.users) {
          if (u.id === 'u-lina' && u.name === 'Lina Weber') {
            u.name = 'Ryan Luntzen';
            u.email = 'ryan@pizzaschleppa.de';
            migrated = true;
          }
        }
        for (const r of parsed.songRequests) {
          if (r.requestedById === 'u-lina' && r.requestedByName === 'Lina Weber') {
            r.requestedByName = 'Ryan Luntzen';
            migrated = true;
          }
        }
        if (migrated) {
          saveDatabase(parsed);
        }
        return parsed;
      }
    } catch {
      // Fall back to fresh seed if file is corrupted
    }
  }
  const initial = createInitialDatabaseState();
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

function buildBootstrapPayload(userId?: string): BootstrapPayload {
  const currentUser =
    db.users.find((u) => u.id === userId && u.status === 'active') ??
    db.users.find((u) => u.status === 'active') ??
    db.users[0];

  const userCollections = db.collections.filter((c) => c.ownerId === currentUser.id);
  const tasteProfile = computeTasteProfile(currentUser, db.songs, db.collections);
  const personalizedPlaylists = generatePersonalizedPlaylists(
    currentUser,
    db.songs,
    db.albums,
    db.collections
  );

  const visibleRequests =
    currentUser.role === 'admin'
      ? sortSongRequests(db.songRequests)
      : sortSongRequests(db.songRequests.filter((r) => r.requestedById === currentUser.id));

  return {
    currentUser,
    users: db.users,
    albums: db.albums,
    songs: db.songs,
    collections: userCollections,
    songRequests: visibleRequests,
    personalizedPlaylists,
    tasteProfile,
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
    cb(null, `${Date.now()}-${base || 'media'}${ext}`);
  },
});

const ALLOWED_AUDIO_EXTS = new Set(['.flac', '.mp3', '.wav', '.ogg', '.opus', '.m4a', '.aac']);
const ALLOWED_COVER_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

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
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  app.use(express.json({ limit: '5mb' }));

  // Serve uploaded & synthesized audio/cover assets with canonical FLAC MIME type & byte-range streaming
  app.use(
    '/media',
    express.static(UPLOADS_DIR, {
      acceptRanges: true,
      maxAge: '1d',
      setHeaders: (res, filePath) => {
        const lower = filePath.toLowerCase();
        if (lower.endsWith('.flac')) {
          res.setHeader('Content-Type', 'audio/flac');
        } else if (lower.endsWith('.wav')) {
          res.setHeader('Content-Type', 'audio/wav');
        } else if (lower.endsWith('.mp3')) {
          res.setHeader('Content-Type', 'audio/mpeg');
        } else if (lower.endsWith('.ogg')) {
          res.setHeader('Content-Type', 'audio/ogg');
        } else if (lower.endsWith('.m4a')) {
          res.setHeader('Content-Type', 'audio/mp4');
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
    });
  });

  app.get('/api/bootstrap', (req, res) => {
    const userId = typeof req.query.userId === 'string' ? req.query.userId : undefined;
    res.json(buildBootstrapPayload(userId));
  });

  app.post('/api/auth/switch', (req, res) => {
    const { userId } = req.body as { userId?: string };
    const found = db.users.find((u) => u.id === userId);
    if (!found) {
      res.status(404).json({ error: 'Nutzerkonto nicht gefunden.' });
      return;
    }
    if (found.status === 'suspended') {
      res.status(403).json({ error: 'Dieses Konto ist derzeit deaktiviert.' });
      return;
    }
    res.json(buildBootstrapPayload(found.id));
  });

  // Toggle favorite song for a user
  app.post('/api/users/:id/favorites/toggle', (req, res) => {
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'Nutzer nicht gefunden.' });
      return;
    }
    const { songId } = req.body as { songId?: string };
    if (!songId || !db.songs.some((s) => s.id === songId)) {
      res.status(400).json({ error: 'Ungültige Titel-ID.' });
      return;
    }

    const exists = user.favoriteSongIds.includes(songId);
    if (exists) {
      user.favoriteSongIds = user.favoriteSongIds.filter((id) => id !== songId);
    } else {
      user.favoriteSongIds = [songId, ...user.favoriteSongIds];
    }
    saveDatabase(db);
    res.json(buildBootstrapPayload(user.id));
  });

  // Record a play event
  app.post('/api/users/:id/play', (req, res) => {
    const user = db.users.find((u) => u.id === req.params.id);
    const { songId } = req.body as { songId?: string };
    const song = db.songs.find((s) => s.id === songId);
    if (!user || !song) {
      res.status(404).json({ error: 'Nutzer oder Titel nicht gefunden.' });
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
    res.json(buildBootstrapPayload(user.id));
  });

  // Update user taste preferences
  app.patch('/api/users/:id/preferences', (req, res) => {
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'Nutzer nicht gefunden.' });
      return;
    }
    const { preferredGenres } = req.body as { preferredGenres?: string[] };
    if (Array.isArray(preferredGenres)) {
      user.preferredGenres = preferredGenres.filter((g) => typeof g === 'string' && g.trim().length > 0).slice(0, 6);
    }
    saveDatabase(db);
    res.json(buildBootstrapPayload(user.id));
  });

  // Private collections CRUD
  app.post('/api/collections', (req, res) => {
    const { ownerId, name, description, songIds } = req.body as {
      ownerId?: string;
      name?: string;
      description?: string;
      songIds?: string[];
    };
    const owner = db.users.find((u) => u.id === ownerId);
    if (!owner) {
      res.status(404).json({ error: 'Eigentümer nicht gefunden.' });
      return;
    }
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
      songIds: Array.isArray(songIds) ? songIds.filter((id) => db.songs.some((s) => s.id === id)) : [],
      createdAt: now,
      updatedAt: now,
    };
    db.collections.unshift(newCol);
    saveDatabase(db);
    res.status(201).json({ collection: newCol, bootstrap: buildBootstrapPayload(owner.id) });
  });

  app.patch('/api/collections/:id', (req, res) => {
    const col = db.collections.find((c) => c.id === req.params.id);
    if (!col) {
      res.status(404).json({ error: 'Playlist nicht gefunden.' });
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
    if (addSongId && db.songs.some((s) => s.id === addSongId) && !col.songIds.includes(addSongId)) {
      col.songIds.push(addSongId);
    }
    if (removeSongId) {
      col.songIds = col.songIds.filter((id) => id !== removeSongId);
    }
    if (Array.isArray(songIds)) {
      col.songIds = songIds.filter((id) => db.songs.some((s) => s.id === id));
    }
    col.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ collection: col, bootstrap: buildBootstrapPayload(col.ownerId) });
  });

  app.delete('/api/collections/:id', (req, res) => {
    const col = db.collections.find((c) => c.id === req.params.id);
    if (!col) {
      res.status(404).json({ error: 'Playlist nicht gefunden.' });
      return;
    }
    const ownerId = col.ownerId;
    db.collections = db.collections.filter((c) => c.id !== req.params.id);
    saveDatabase(db);
    res.json(buildBootstrapPayload(ownerId));
  });

  // ADMIN ENDPOINTS: Songs Upload, Edit, Delete, Lyrics
  app.post(
    '/api/songs/upload',
    upload.fields([
      { name: 'audioFile', maxCount: 1 },
      { name: 'coverFile', maxCount: 1 },
    ]),
    (req, res) => {
      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const audioFile = files?.audioFile?.[0];
      const coverFile = files?.coverFile?.[0];

      const {
        title,
        artist,
        albumId,
        trackNumber,
        genre,
        moods,
        bpm,
        musicalKey,
        durationSec,
        lyrics,
        explicit,
        uploadedBy,
        synthStyle,
        requestId,
      } = req.body as Record<string, string>;

      if (!title?.trim() || !artist?.trim() || !genre?.trim()) {
        res.status(400).json({ error: 'Titel, Interpret und Genre sind Pflichtfelder.' });
        return;
      }

      const targetAlbum = db.albums.find((a) => a.id === albumId) ?? db.albums[0];
      if (!targetAlbum) {
        res.status(400).json({ error: 'Bitte zuerst mindestens ein Album anlegen.' });
        return;
      }

      const parsedBpm = Math.max(50, Math.min(220, Number.parseInt(bpm || '110', 10) || 110));
      let parsedDuration = Math.max(1, Number.parseInt(durationSec || '24', 10) || 24);
      const songId = `s-${Date.now()}`;

      let audioUrl = '';
      let audioFormat = 'WAV';
      let sampleRateHz: number | undefined;
      let bitDepth: number | undefined;

      if (audioFile) {
        audioUrl = `/media/${audioFile.filename}`;
        audioFormat = detectAudioFormat(audioFile.originalname, audioFile.mimetype);
        try {
          const uploadedPath = path.join(UPLOADS_DIR, audioFile.filename);
          const fd = fs.openSync(uploadedPath, 'r');
          const head = Buffer.alloc(512 * 1024);
          const bytesRead = fs.readSync(fd, head, 0, head.length, 0);
          fs.closeSync(fd);
          const parsedMeta = parseAudioFileBytes(
            head.subarray(0, bytesRead),
            audioFile.originalname,
            audioFile.mimetype
          );
          audioFormat = parsedMeta.format;
          sampleRateHz = parsedMeta.sampleRateHz;
          bitDepth = parsedMeta.bitDepth;
          if (parsedMeta.durationSec && parsedMeta.durationSec > 0) {
            parsedDuration = parsedMeta.durationSec;
          }
        } catch {
          // Fallback to provided durationSec & filename-based format
        }
      } else {
        // Generate a real playable studio track when admin uploads metadata without external audio
        const validStyle =
          synthStyle === 'ambient' ||
          synthStyle === 'electronic' ||
          synthStyle === 'acoustic' ||
          synthStyle === 'indie'
            ? synthStyle
            : 'indie';
        audioUrl = ensureSynthesizedTrack(UPLOADS_DIR, {
          filename: `upload-${songId}.wav`,
          bpm: parsedBpm,
          baseFreq: 146.83,
          chordIntervals: [1, 1.25, 1.5, 1.875],
          style: validStyle,
          durationSec: 24,
        });
        audioFormat = 'WAV';
        sampleRateHz = 22050;
        bitDepth = 16;
      }

      const parsedMoods = (moods || 'Atmosphärisch')
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean)
        .slice(0, 5);

      const newSong: Song = {
        id: songId,
        title: title.trim(),
        artist: artist.trim(),
        albumId: targetAlbum.id,
        trackNumber: Number.parseInt(trackNumber || '', 10) || targetAlbum.trackOrder.length + 1,
        genre: genre.trim(),
        moods: parsedMoods.length > 0 ? parsedMoods : ['Atmosphärisch'],
        bpm: parsedBpm,
        musicalKey: (musicalKey || 'C Moll').trim(),
        durationSec: parsedDuration,
        audioUrl,
        audioFormat,
        sampleRateHz,
        bitDepth,
        coverUrl: coverFile ? `/media/${coverFile.filename}` : undefined,
        lyrics: (lyrics || '').trim(),
        explicit: explicit === 'true',
        playCount: 0,
        uploadedBy: uploadedBy || 'u-admin',
        createdAt: new Date().toISOString(),
      };

      db.songs.unshift(newSong);
      if (!targetAlbum.trackOrder.includes(newSong.id)) {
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
      res.status(201).json({ song: newSong, bootstrap: buildBootstrapPayload(uploadedBy) });
    }
  );

  app.patch('/api/songs/:id', (req, res) => {
    const song = db.songs.find((s) => s.id === req.params.id);
    if (!song) {
      res.status(404).json({ error: 'Titel nicht gefunden.' });
      return;
    }
    const { title, artist, albumId, genre, moods, bpm, musicalKey, lyrics, explicit, trackNumber } = req.body as Partial<Song>;

    if (typeof title === 'string' && title.trim()) song.title = title.trim();
    if (typeof artist === 'string' && artist.trim()) song.artist = artist.trim();
    if (typeof genre === 'string' && genre.trim()) song.genre = genre.trim();
    if (typeof musicalKey === 'string' && musicalKey.trim()) song.musicalKey = musicalKey.trim();
    if (typeof lyrics === 'string') song.lyrics = lyrics;
    if (typeof explicit === 'boolean') song.explicit = explicit;
    if (typeof bpm === 'number' && Number.isFinite(bpm)) song.bpm = Math.max(40, Math.min(240, Math.round(bpm)));
    if (typeof trackNumber === 'number' && Number.isFinite(trackNumber)) song.trackNumber = Math.max(1, Math.round(trackNumber));
    if (Array.isArray(moods)) song.moods = moods.map((m) => m.trim()).filter(Boolean).slice(0, 5);

    if (typeof albumId === 'string' && albumId !== song.albumId) {
      const oldAlbum = db.albums.find((a) => a.id === song.albumId);
      const newAlbum = db.albums.find((a) => a.id === albumId);
      if (newAlbum) {
        if (oldAlbum) {
          oldAlbum.trackOrder = oldAlbum.trackOrder.filter((id) => id !== song.id);
        }
        song.albumId = newAlbum.id;
        if (!newAlbum.trackOrder.includes(song.id)) {
          newAlbum.trackOrder.push(song.id);
        }
      }
    }

    saveDatabase(db);
    res.json({ song, bootstrap: buildBootstrapPayload(req.body.actorId) });
  });

  app.put('/api/songs/:id/lyrics', (req, res) => {
    const song = db.songs.find((s) => s.id === req.params.id);
    if (!song) {
      res.status(404).json({ error: 'Titel nicht gefunden.' });
      return;
    }
    const { lyrics, actorId } = req.body as { lyrics?: string; actorId?: string };
    song.lyrics = typeof lyrics === 'string' ? lyrics : '';
    saveDatabase(db);
    res.json({ song, bootstrap: buildBootstrapPayload(actorId) });
  });

  app.delete('/api/songs/:id', (req, res) => {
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
    const actorId = typeof req.query.actorId === 'string' ? req.query.actorId : undefined;
    res.json(buildBootstrapPayload(actorId));
  });

  // ADMIN ENDPOINTS: Albums CRUD
  app.post('/api/albums', upload.single('coverFile'), (req, res) => {
    const { title, artist, releaseYear, genre, description, coverUrl, accentHue, actorId } = req.body as Record<string, string>;
    if (!title?.trim() || !artist?.trim() || !genre?.trim()) {
      res.status(400).json({ error: 'Albumtitel, Interpret und Genre sind erforderlich.' });
      return;
    }
    const fileCover = req.file ? `/media/${req.file.filename}` : '';
    const newAlbum: Album = {
      id: `alb-${Date.now()}`,
      title: title.trim(),
      artist: artist.trim(),
      releaseYear: Number.parseInt(releaseYear || '2026', 10) || 2026,
      genre: genre.trim(),
      coverUrl: fileCover || (coverUrl || '').trim() || '/src/assets/images/album_nachtschicht_1796664410826.jpg',
      accentHue: (accentHue || '#C83E2B').trim(),
      description: (description || '').trim(),
      trackOrder: [],
    };
    db.albums.unshift(newAlbum);
    saveDatabase(db);
    res.status(201).json({ album: newAlbum, bootstrap: buildBootstrapPayload(actorId) });
  });

  app.patch('/api/albums/:id', (req, res) => {
    const album = db.albums.find((a) => a.id === req.params.id);
    if (!album) {
      res.status(404).json({ error: 'Album nicht gefunden.' });
      return;
    }
    const { title, artist, releaseYear, genre, description, accentHue, trackOrder, actorId } = req.body as Partial<Album> & {
      actorId?: string;
    };
    if (typeof title === 'string' && title.trim()) album.title = title.trim();
    if (typeof artist === 'string' && artist.trim()) album.artist = artist.trim();
    if (typeof genre === 'string' && genre.trim()) album.genre = genre.trim();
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
    res.json({ album, bootstrap: buildBootstrapPayload(actorId) });
  });

  app.delete('/api/albums/:id', (req, res) => {
    if (db.albums.length <= 1) {
      res.status(400).json({ error: 'Mindestens ein Album muss im Katalog verbleiben.' });
      return;
    }
    const album = db.albums.find((a) => a.id === req.params.id);
    if (!album) {
      res.status(404).json({ error: 'Album nicht gefunden.' });
      return;
    }
    const fallbackAlbum = db.albums.find((a) => a.id !== req.params.id)!;
    for (const song of db.songs) {
      if (song.albumId === album.id) {
        song.albumId = fallbackAlbum.id;
        if (!fallbackAlbum.trackOrder.includes(song.id)) {
          fallbackAlbum.trackOrder.push(song.id);
        }
      }
    }
    db.albums = db.albums.filter((a) => a.id !== req.params.id);
    saveDatabase(db);
    const actorId = typeof req.query.actorId === 'string' ? req.query.actorId : undefined;
    res.json(buildBootstrapPayload(actorId));
  });

  // ADMIN ENDPOINTS: User Management
  app.post('/api/users', (req, res) => {
    const { name, email, role, preferredGenres, actorId } = req.body as {
      name?: string;
      email?: string;
      role?: UserRole;
      preferredGenres?: string[];
      actorId?: string;
    };
    if (!name?.trim() || !email?.trim()) {
      res.status(400).json({ error: 'Name und E-Mail-Adresse sind erforderlich.' });
      return;
    }
    if (db.users.some((u) => u.email.toLowerCase() === email.trim().toLowerCase())) {
      res.status(409).json({ error: 'Ein Konto mit dieser E-Mail existiert bereits.' });
      return;
    }
    const newUser: User = {
      id: `u-${Date.now()}`,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      role: role === 'admin' ? 'admin' : 'listener',
      status: 'active',
      preferredGenres: Array.isArray(preferredGenres) && preferredGenres.length > 0 ? preferredGenres : ['Ambient', 'Indie'],
      favoriteSongIds: [],
      playHistory: [],
      createdAt: new Date().toISOString(),
    };
    db.users.push(newUser);
    saveDatabase(db);
    res.status(201).json({ user: newUser, bootstrap: buildBootstrapPayload(actorId) });
  });

  app.patch('/api/users/:id', (req, res) => {
    const user = db.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'Nutzerkonto nicht gefunden.' });
      return;
    }
    const { name, email, role, status, preferredGenres, actorId } = req.body as {
      name?: string;
      email?: string;
      role?: UserRole;
      status?: UserStatus;
      preferredGenres?: string[];
      actorId?: string;
    };

    if (typeof name === 'string' && name.trim()) user.name = name.trim();
    if (typeof email === 'string' && email.trim()) user.email = email.trim().toLowerCase();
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
    if (Array.isArray(preferredGenres)) {
      user.preferredGenres = preferredGenres.filter(Boolean).slice(0, 6);
    }

    saveDatabase(db);
    res.json({ user, bootstrap: buildBootstrapPayload(actorId) });
  });

  app.delete('/api/users/:id', (req, res) => {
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
    saveDatabase(db);
    const actorId = typeof req.query.actorId === 'string' ? req.query.actorId : undefined;
    res.json(buildBootstrapPayload(actorId));
  });

  // SONG UPLOAD REQUESTS (Users request songs, Admins review & fulfill)
  app.post('/api/song-requests', (req, res) => {
    const { requestedById, title, artist, albumHint, genre, referenceUrl, note } = req.body as {
      requestedById?: string;
      title?: string;
      artist?: string;
      albumHint?: string;
      genre?: string;
      referenceUrl?: string;
      note?: string;
    };

    const requester = db.users.find((u) => u.id === requestedById);
    if (!requester) {
      res.status(404).json({ error: 'Nutzerkonto nicht gefunden.' });
      return;
    }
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
      genre: (genre ?? '').trim() || 'Offen',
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

  app.patch('/api/song-requests/:id', (req, res) => {
    const item = db.songRequests.find((r) => r.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Song-Anfrage nicht gefunden.' });
      return;
    }
    const { status, adminNote, actorId } = req.body as {
      status?: SongRequestStatus;
      adminNote?: string;
      actorId?: string;
    };
    if (status === 'pending' || status === 'approved' || status === 'uploaded' || status === 'rejected') {
      item.status = status;
    }
    if (typeof adminNote === 'string') {
      item.adminNote = adminNote.trim();
    }
    item.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ songRequest: item, bootstrap: buildBootstrapPayload(actorId) });
  });

  app.delete('/api/song-requests/:id', (req, res) => {
    const exists = db.songRequests.some((r) => r.id === req.params.id);
    if (!exists) {
      res.status(404).json({ error: 'Song-Anfrage nicht gefunden.' });
      return;
    }
    db.songRequests = db.songRequests.filter((r) => r.id !== req.params.id);
    saveDatabase(db);
    const actorId = typeof req.query.actorId === 'string' ? req.query.actorId : undefined;
    res.json(buildBootstrapPayload(actorId));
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

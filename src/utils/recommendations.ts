import type { Album, Collection, PersonalizedPlaylist, Song, TasteProfile, User } from '../types';

export function computeTasteProfile(
  user: User,
  songs: Song[],
  collections: Collection[]
): TasteProfile {
  const songById = new Map(songs.map((s) => [s.id, s]));
  const genreWeights = new Map<string, number>();
  const moodWeights = new Map<string, number>();
  let bpmWeightedSum = 0;
  let bpmTotalWeight = 0;

  const addSignal = (song: Song, weight: number) => {
    const genreLabel = song.genre?.trim();
    if (genreLabel && genreLabel !== 'Offen') {
      genreWeights.set(genreLabel, (genreWeights.get(genreLabel) ?? 0) + weight);
    }
    for (const mood of song.moods) {
      moodWeights.set(mood, (moodWeights.get(mood) ?? 0) + weight);
    }
    if (song.bpm > 0) {
      bpmWeightedSum += song.bpm * weight;
      bpmTotalWeight += weight;
    }
  };

  // Explicit genre preferences form a gentle baseline
  for (const genre of user.preferredGenres) {
    genreWeights.set(genre, (genreWeights.get(genre) ?? 0) + 1.5);
  }

  // Favorites carry strong signal
  for (const songId of user.favoriteSongIds) {
    const song = songById.get(songId);
    if (song) addSignal(song, 4);
  }

  // Private collection curation carries medium-strong signal
  const userCollections = collections.filter((c) => c.ownerId === user.id);
  for (const col of userCollections) {
    for (const songId of col.songIds) {
      const song = songById.get(songId);
      if (song) addSignal(song, 2.5);
    }
  }

  // Play history carries frequency-scaled signal
  let totalPlays = 0;
  for (const entry of user.playHistory) {
    totalPlays += entry.count;
    const song = songById.get(entry.songId);
    if (song) addSignal(song, Math.min(entry.count, 8) * 1.2);
  }

  const topGenres = Array.from(genreWeights.entries())
    .map(([genre, weight]) => ({ genre, weight: Number(weight.toFixed(2)) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5);

  const topMoods = Array.from(moodWeights.entries())
    .map(([mood, weight]) => ({ mood, weight: Number(weight.toFixed(2)) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5);

  const averageBpm = bpmTotalWeight > 0 ? Math.round(bpmWeightedSum / bpmTotalWeight) : 0;

  return {
    topGenres,
    topMoods,
    averageBpm,
    favoriteCount: user.favoriteSongIds.length,
    totalPlays,
  };
}

export function scoreSongForUser(
  song: Song,
  user: User,
  profile: TasteProfile,
  favoriteArtists: Set<string>
): number {
  let score = 45; // baseline relevance

  const genreIndex = profile.topGenres.findIndex((g) => g.genre === song.genre);
  if (genreIndex === 0) score += 26;
  else if (genreIndex === 1) score += 18;
  else if (genreIndex >= 2) score += 11;

  for (const mood of song.moods) {
    const moodRank = profile.topMoods.findIndex((m) => m.mood === mood);
    if (moodRank === 0) score += 10;
    else if (moodRank >= 1) score += 6;
  }

  if (favoriteArtists.has(song.artist)) {
    score += 10;
  }

  // BPM proximity bonus when both song and profile carry BPM data
  if (song.bpm > 0 && profile.averageBpm > 0) {
    const bpmDiff = Math.abs(song.bpm - profile.averageBpm);
    if (bpmDiff <= 12) score += 8;
    else if (bpmDiff <= 25) score += 4;
  }

  // Slight boost if already favorited, but keep room for discovery
  if (user.favoriteSongIds.includes(song.id)) {
    score += 5;
  }

  return Math.max(55, Math.min(99, Math.round(score)));
}

export function generatePersonalizedPlaylists(
  user: User,
  songs: Song[],
  albums: Album[],
  collections: Collection[]
): PersonalizedPlaylist[] {
  if (songs.length === 0) return [];

  const profile = computeTasteProfile(user, songs, collections);
  const albumById = new Map(albums.map((a) => [a.id, a]));
  const songById = new Map(songs.map((s) => [s.id, s]));

  const favoriteArtists = new Set<string>();
  for (const favId of user.favoriteSongIds) {
    const favSong = songById.get(favId);
    if (favSong) favoriteArtists.add(favSong.artist);
  }

  const scoredSongs = songs
    .map((song) => ({
      song,
      score: scoreSongForUser(song, user, profile, favoriteArtists),
    }))
    .sort((a, b) => b.score - a.score || b.song.playCount - a.song.playCount);

  const usedCovers = new Set<string>();
  const pickCover = (songList: Song[], fallbackIdx: number): string => {
    for (const s of songList) {
      const cover = s.coverUrl || albumById.get(s.albumId)?.coverUrl;
      if (cover && !usedCovers.has(cover)) {
        usedCovers.add(cover);
        return cover;
      }
    }
    for (const alb of albums) {
      if (alb.coverUrl && !usedCovers.has(alb.coverUrl)) {
        usedCovers.add(alb.coverUrl);
        return alb.coverUrl;
      }
    }
    return songList[0]?.coverUrl || albumById.get(songList[0]?.albumId ?? '')?.coverUrl || albums[fallbackIdx % Math.max(1, albums.length)]?.coverUrl || '';
  };

  const topGenreNames = profile.topGenres.slice(0, 2).map((g) => g.genre);
  const genreLabel = topGenreNames.length > 0 ? topGenreNames.join(' & ') : 'Kuratiert';

  // 1. Tagesmix (Overall highest affinity)
  const dailySongs = scoredSongs.slice(0, Math.min(6, scoredSongs.length));
  const dailyAvgScore =
    dailySongs.length > 0
      ? Math.round(dailySongs.reduce((acc, item) => acc + item.score, 0) / dailySongs.length)
      : 88;

  // 2. Fokus & Spätabend (Calm / Ambient / Lower BPM <= 114)
  const focusPool = scoredSongs
    .filter(
      (item) =>
        (item.song.bpm > 0 && item.song.bpm <= 114) ||
        item.song.moods.some((m) => ['Ruhig', 'Fokus', 'Atmosphärisch', 'Warm', 'Melancholisch'].includes(m))
    )
    .slice(0, 5);
  const focusSongs = focusPool.length >= 2 ? focusPool : scoredSongs.slice(0, Math.min(4, scoredSongs.length));
  const focusBpmSongs = focusSongs.filter((item) => item.song.bpm > 0);
  const focusAvgBpm =
    focusBpmSongs.length > 0
      ? Math.round(focusBpmSongs.reduce((a, b) => a + b.song.bpm, 0) / focusBpmSongs.length)
      : 0;
  const focusScore =
    focusSongs.length > 0
      ? Math.round(focusSongs.reduce((acc, item) => acc + item.score, 0) / focusSongs.length)
      : 84;

  // 3. Entdeckungsreise (Prioritize songs NOT yet in favorites, matching taste genres/moods)
  const unplayedOrNonFav = scoredSongs.filter((item) => !user.favoriteSongIds.includes(item.song.id));
  const discoverySongs = (unplayedOrNonFav.length >= 2 ? unplayedOrNonFav : scoredSongs).slice(0, 5);
  const discoveryScore =
    discoverySongs.length > 0
      ? Math.round(discoverySongs.reduce((acc, item) => acc + item.score, 0) / discoverySongs.length)
      : 81;

  // 4. Puls & Bewegung (Higher BPM >= 108 or energetic moods)
  const pulsePool = scoredSongs
    .filter(
      (item) =>
        item.song.bpm >= 108 ||
        item.song.moods.some((m) => ['Energetisch', 'Treibend', 'Nachtaktiv', 'Groove'].includes(m))
    )
    .slice(0, 5);
  const pulseSongs = pulsePool.length >= 2 ? pulsePool : scoredSongs.slice(-Math.min(4, scoredSongs.length));
  const pulseScore =
    pulseSongs.length > 0
      ? Math.round(pulseSongs.reduce((acc, item) => acc + item.score, 0) / pulseSongs.length)
      : 80;

  return [
    {
      id: `mix-daily-${user.id}`,
      title: 'Dein Tagesmix',
      subtitle: `${genreLabel} · ${dailySongs.length} Titel`,
      reason:
        user.favoriteSongIds.length > 0
          ? `Abgestimmt auf ${user.favoriteSongIds.length} Favoriten und deinen Schwerpunkt ${genreLabel}`
          : `Personalisiert nach deinen bevorzugten Genres (${genreLabel})`,
      matchScore: dailyAvgScore,
      dominantGenres: topGenreNames,
      songIds: dailySongs.map((i) => i.song.id),
      coverUrl: pickCover(dailySongs.map((i) => i.song), 0),
    },
    {
      id: `mix-focus-${user.id}`,
      title: 'Spätabend & Fokus',
      subtitle: focusAvgBpm > 0 ? `Ruhige Texturen · Ø ${focusAvgBpm} BPM` : `Ruhige Texturen · ${focusSongs.length} Titel`,
      reason: 'Sanfte Übergänge und tiefe Klangräume für konzentriertes Arbeiten oder späte Stunden',
      matchScore: focusScore,
      dominantGenres: Array.from(new Set(focusSongs.map((i) => i.song.genre))).slice(0, 2),
      songIds: focusSongs.map((i) => i.song.id),
      coverUrl: pickCover(focusSongs.map((i) => i.song), 1),
    },
    {
      id: `mix-discovery-${user.id}`,
      title: 'Neue Entdeckungen',
      subtitle: `Frische Empfehlungen · ${discoverySongs.length} Titel`,
      reason: 'Titel aus dem Katalog, die klanglich zu deinen Playlists passen, aber noch nicht favorisiert sind',
      matchScore: discoveryScore,
      dominantGenres: Array.from(new Set(discoverySongs.map((i) => i.song.genre))).slice(0, 2),
      songIds: discoverySongs.map((i) => i.song.id),
      coverUrl: pickCover(discoverySongs.map((i) => i.song), 2),
    },
    {
      id: `mix-pulse-${user.id}`,
      title: 'Nachtpuls & Groove',
      subtitle: `Treibende Rhythmen · ${pulseSongs.length} Titel`,
      reason: 'Analoge Synthesizer und präzise Beats für Energie und Bewegung',
      matchScore: pulseScore,
      dominantGenres: Array.from(new Set(pulseSongs.map((i) => i.song.genre))).slice(0, 2),
      songIds: pulseSongs.map((i) => i.song.id),
      coverUrl: pickCover(pulseSongs.map((i) => i.song), 3),
    },
  ];
}

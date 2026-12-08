import type { SongRequest, SongRequestStatus } from '../types';

const STATUS_PRIORITY: Record<SongRequestStatus, number> = {
  pending: 0,
  approved: 1,
  uploaded: 2,
  rejected: 3,
};

const STATUS_LABELS: Record<SongRequestStatus, string> = {
  pending: 'Ausstehend',
  approved: 'Freigegeben',
  uploaded: 'Hochgeladen',
  rejected: 'Abgelehnt',
};

export function getSongRequestStatusLabel(status: SongRequestStatus): string {
  return STATUS_LABELS[status] ?? status;
}

export function sortSongRequests(requests: SongRequest[]): SongRequest[] {
  return [...requests].sort((a, b) => {
    const prioDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
    if (prioDiff !== 0) return prioDiff;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export function validateSongRequestInput(input: { title: string; artist: string }): string | null {
  if (!input.title.trim()) {
    return 'Bitte einen Songtitel angeben.';
  }
  if (!input.artist.trim()) {
    return 'Bitte einen Interpreten angeben.';
  }
  return null;
}

export function countPendingSongRequests(requests: SongRequest[]): number {
  return requests.filter((r) => r.status === 'pending').length;
}

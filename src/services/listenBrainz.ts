import { Track } from '../types/music';

const API_URL = 'https://api.listenbrainz.org/1/submit-listens';

function buildPayload(track: Track, listenType: 'playing_now' | 'single', listenedAt?: number) {
  const durationMs = Math.round((track.duration || 0) * 1000);
  const additionalInfo: Record<string, unknown> = {
    submission_client: 'SRN - Web Audio Player',
    media_player: 'SRN - Web Audio Player DSP',
  };
  if (durationMs > 0) {
    additionalInfo.duration_ms = durationMs;
  }

  const trackMetadata: Record<string, unknown> = {
    artist_name: track.artist,
    track_name: track.title,
    additional_info: additionalInfo,
  };

  if (track.album && !['Single', 'Online Stream'].includes(track.album)) {
    trackMetadata.release_name = track.album;
  }

  const entry: Record<string, unknown> = { track_metadata: trackMetadata };
  if (listenType === 'single' && listenedAt) {
    entry.listened_at = Math.floor(listenedAt / 1000);
  }

  return {
    listen_type: listenType,
    payload: [entry],
  };
}

export async function submitListenBrainz(
  token: string,
  track: Track,
  listenType: 'playing_now' | 'single',
  listenedAt?: number
): Promise<boolean> {
  const cleanToken = token.trim();
  if (!cleanToken) return false;

  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Token ${cleanToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildPayload(track, listenType, listenedAt)),
    });
    return res.ok;
  } catch {
    return false;
  }
}

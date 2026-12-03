import React from 'react';
import {
  Clock3,
  Heart,
  ListMusic,
  Play,
  User,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { FollowedArtist } from '../storage/followedArtists';
import { Playlist, ThemeMode, Track } from '../types/music';
import { UserProfile } from './WelcomeLoginPage';

interface UserProfileDashboardProps {
  profile: UserProfile;
  theme: ThemeMode;
  followedArtists: FollowedArtist[];
  favoriteTracks: Track[];
  favoriteCount: number;
  recentTracks: Track[];
  playlists: Playlist[];
  totalPlays: number;
  totalListeningSeconds: number;
  onClose: () => void;
  onEditProfile: () => void;
  onToggleFollowArtist: (artist: FollowedArtist) => void;
  onOpenLibrary: () => void;
  onOpenExplore: () => void;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
}

function formatListeningTime(seconds: number): string {
  const totalMinutes = Math.floor(seconds / 60);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours} hr ${minutes} min` : `${hours} hr`;
}

const ProfileTrackRows: React.FC<{
  tracks: Track[];
  contextTracks: Track[];
  muted: string;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
}> = ({ tracks, contextTracks, muted, onPlayTrack }) => (
  <div className="space-y-1.5">
    {tracks.slice(0, 6).map((track) => (
      <button
        key={track.id}
        type="button"
        onClick={() => onPlayTrack(track, contextTracks)}
        className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-white/[0.07]"
      >
        <img src={track.coverUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-bold">{track.title}</span>
          <span className={`block truncate text-[11px] ${muted}`}>{track.artist}</span>
        </span>
        <Play className="h-4 w-4 shrink-0 opacity-65" />
      </button>
    ))}
  </div>
);

export const UserProfileDashboard: React.FC<UserProfileDashboardProps> = ({
  profile,
  theme,
  followedArtists,
  favoriteTracks,
  favoriteCount,
  recentTracks,
  playlists,
  totalPlays,
  totalListeningSeconds,
  onClose,
  onEditProfile,
  onToggleFollowArtist,
  onOpenLibrary,
  onOpenExplore,
  onPlayTrack,
}) => {
  const isLight = theme === 'light';
  const panel = isLight
    ? 'border-black/10 bg-white text-zinc-900'
    : 'border-white/10 bg-zinc-950 text-white';
  const muted = isLight ? 'text-zinc-500' : 'text-white/55';
  const card = isLight ? 'border-black/10 bg-black/[0.025]' : 'border-white/10 bg-white/[0.035]';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-profile-title"
        className={`flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border shadow-2xl ${panel}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-white/10 p-4 sm:p-5">
          <div
            className="grid h-12 w-12 shrink-0 place-items-center rounded-full text-lg font-black text-white"
            style={{ background: profile.accentColor || 'var(--ink-primary)' }}
            aria-hidden="true"
          >
            {profile.name.trim().charAt(0).toUpperCase() || <User className="h-5 w-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="user-profile-title" className="truncate text-lg font-black">
              {profile.name}
            </h2>
            <p className={`truncate text-xs ${muted}`}>{profile.handle || 'Your local profile'}</p>
          </div>
          <button
            type="button"
            onClick={onEditProfile}
            className="rounded-full border border-white/15 px-3 py-2 text-xs font-bold transition hover:bg-white/10"
          >
            Edit profile
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full transition hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: 'Following', value: followedArtists.length, icon: Users },
              { label: 'Likes', value: favoriteCount, icon: Heart },
              { label: 'Playlists', value: playlists.length, icon: ListMusic },
              { label: 'Plays', value: totalPlays.toLocaleString(), icon: Play },
            ].map(({ label, value, icon: Icon }) => (
              <div key={label} className={`rounded-2xl border p-3 ${card}`}>
                <Icon className="h-4 w-4 text-[var(--ink-primary)]" />
                <div className="mt-2 text-lg font-black">{value}</div>
                <div className={`text-[10px] font-bold uppercase tracking-wider ${muted}`}>{label}</div>
              </div>
            ))}
          </div>

          <div className={`mt-2 flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-xs ${card} ${muted}`}>
            <Clock3 className="h-4 w-4 shrink-0 text-[var(--ink-primary)]" />
            {formatListeningTime(totalListeningSeconds)} listened on this device
          </div>

          <section className="mt-5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-extrabold">Following</h3>
              <button type="button" onClick={onOpenExplore} className="text-[11px] font-bold text-[var(--ink-primary)]">
                Find artists
              </button>
            </div>
            {followedArtists.length > 0 ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {followedArtists.map((artist) => (
                  <div key={artist.id || artist.name} className={`flex min-w-0 items-center gap-2.5 rounded-2xl border p-2 ${card}`}>
                    {artist.imageUrl ? (
                      <img src={artist.imageUrl} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                    ) : (
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-black">
                        {artist.name.charAt(0).toUpperCase()}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate text-xs font-bold">{artist.name}</span>
                    <button
                      type="button"
                      onClick={() => onToggleFollowArtist(artist)}
                      title={`Unfollow ${artist.name}`}
                      aria-label={`Unfollow ${artist.name}`}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-full transition hover:bg-rose-400/15"
                    >
                      <UserMinus className="h-4 w-4 opacity-70" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className={`rounded-2xl border border-dashed p-4 text-center text-xs ${muted}`}>
                Artists you follow will appear here.
              </p>
            )}
          </section>

          <section className="mt-5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="flex items-center gap-2 text-sm font-extrabold">
                <Heart className="h-4 w-4 text-[var(--ink-primary)]" /> Liked songs
              </h3>
              <button type="button" onClick={onOpenLibrary} className="text-[11px] font-bold text-[var(--ink-primary)]">
                Open library
              </button>
            </div>
            {favoriteTracks.length > 0 ? (
              <ProfileTrackRows
                tracks={favoriteTracks}
                contextTracks={favoriteTracks}
                muted={muted}
                onPlayTrack={onPlayTrack}
              />
            ) : (
              <p className={`rounded-2xl border border-dashed p-4 text-center text-xs ${muted}`}>
                Songs you like will show up here.
              </p>
            )}
          </section>

          <section className="mt-5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="flex items-center gap-2 text-sm font-extrabold">
                <ListMusic className="h-4 w-4 text-[var(--ink-primary)]" /> Playlists
              </h3>
              <button type="button" onClick={onOpenLibrary} className="text-[11px] font-bold text-[var(--ink-primary)]">
                Manage in library
              </button>
            </div>
            {playlists.length > 0 ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {playlists.map((playlist) => (
                  <button
                    key={playlist.id}
                    type="button"
                    onClick={onOpenLibrary}
                    className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition hover:bg-white/[0.07] ${card}`}
                  >
                    <ListMusic className="h-5 w-5 shrink-0 text-[var(--ink-primary)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-bold">{playlist.name}</span>
                      <span className={`block text-[10px] ${muted}`}>{playlist.trackIds.length} songs</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className={`rounded-2xl border border-dashed p-4 text-center text-xs ${muted}`}>
                Your playlists will appear here.
              </p>
            )}
          </section>

          <section className="mt-5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="flex items-center gap-2 text-sm font-extrabold">
                <Clock3 className="h-4 w-4 text-[var(--ink-primary)]" /> Recently played
              </h3>
              <button type="button" onClick={onOpenLibrary} className="text-[11px] font-bold text-[var(--ink-primary)]">
                Open library
              </button>
            </div>
            {recentTracks.length > 0 ? (
              <ProfileTrackRows
                tracks={recentTracks}
                contextTracks={recentTracks}
                muted={muted}
                onPlayTrack={onPlayTrack}
              />
            ) : (
              <p className={`rounded-2xl border border-dashed p-4 text-center text-xs ${muted}`}>
                Your listening history will appear here.
              </p>
            )}
          </section>

          <p className={`mt-5 text-center text-[10px] ${muted}`}>
            Your profile and listening activity are stored on this device.
          </p>
        </div>
      </section>
    </div>
  );
};

import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Clock3,
  Copy,
  Disc3,
  Download,
  Heart,
  KeyRound,
  ListMusic,
  Lock,
  Music,
  Play,
  Radio,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  User,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { FollowedArtist } from '../storage/followedArtists';
import { ProfileFollower, UserProfile } from '../storage/profileRegistry';
import { Playlist, ThemeMode, Track } from '../types/music';
import { getBackupStatusLine } from '../services/cloudVault';

interface UserProfileDashboardProps {
  profile: UserProfile;
  theme: ThemeMode;
  followedArtists: FollowedArtist[];
  favoriteTracks: Track[];
  favoriteCount: number;
  recentTracks: Track[];
  playlists: Playlist[];
  tracksById: Record<string, Track>;
  totalPlays: number;
  totalListeningSeconds: number;
  onClose: () => void;
  onEditPassStudio: () => void;
  onOpenSettings: () => void;
  onUpdateProfile: (next: UserProfile) => void;
  onToggleFollowArtist: (artist: FollowedArtist) => void;
  onPlayFollowedArtist: (artistName: string) => void;
  onOpenLibrary: () => void;
  onOpenExplore: () => void;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
  onOpenSecuritySetup?: () => void;
  onExportBackup?: () => void;
  onLockSession?: () => void;
  onNotify?: (msg: string) => void;
}

type ProfileTab = 'overview' | 'following' | 'followers';

const ACCENT_PRESETS = ['#fa2d48', '#8b5cf6', '#06b6d4', '#10b981', '#f59e0b', '#ec4899'];

function formatListeningTime(seconds: number): string {
  const totalMinutes = Math.floor(seconds / 60);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

async function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(typeof reader.result === 'string' ? reader.result : '');
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

const ProfileTrackRows: React.FC<{
  tracks: Track[];
  contextTracks: Track[];
  muted: string;
  isLight: boolean;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
}> = ({ tracks, contextTracks, muted, isLight, onPlayTrack }) => (
  <div className="divide-y divide-white/[0.06]">
    {tracks.slice(0, 6).map((track) => (
      <button
        key={track.id}
        type="button"
        onClick={() => onPlayTrack(track, contextTracks)}
        className={`flex w-full items-center gap-3 px-2 py-2.5 text-left transition rounded-xl ${
          isLight ? 'hover:bg-black/[0.04]' : 'hover:bg-white/[0.06]'
        }`}
      >
        <img
          src={track.coverUrl}
          alt={track.title}
          referrerPolicy="no-referrer"
          className="h-11 w-11 shrink-0 rounded-lg object-cover bg-white/5"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{track.title}</span>
          <span className={`block truncate text-xs ${muted}`}>{track.artist}</span>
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
  tracksById,
  totalPlays,
  totalListeningSeconds,
  onClose,
  onEditPassStudio,
  onOpenSettings,
  onUpdateProfile,
  onToggleFollowArtist,
  onPlayFollowedArtist,
  onOpenLibrary,
  onOpenExplore,
  onPlayTrack,
  onOpenSecuritySetup,
  onExportBackup,
  onLockSession,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<ProfileTab>('overview');
  const [artistFilter, setArtistFilter] = useState('');
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [connectModalOpen, setConnectModalOpen] = useState(false);

  // Edit profile draft state
  const [draftName, setDraftName] = useState(profile.name);
  const [draftHandle, setDraftHandle] = useState(profile.handle || '');
  const [draftBio, setDraftBio] = useState(profile.bio || '');
  const [draftAccent, setDraftAccent] = useState(profile.accentColor || '#fa2d48');
  const [draftAvatar, setDraftAvatar] = useState(profile.avatarUrl || '');
  const [draftSharing, setDraftSharing] = useState(profile.shareActivityOnProfile ?? true);

  // Connect listener code state
  const [friendName, setFriendName] = useState('');
  const [friendHandle, setFriendHandle] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isLight = theme === 'light';
  const followers = useMemo<ProfileFollower[]>(
    () => (Array.isArray(profile.followers) ? profile.followers : []),
    [profile.followers]
  );
  const sharingEnabled = profile.shareActivityOnProfile ?? true;
  const accent = profile.accentColor || '#fa2d48';

  const bgMain = isLight ? 'bg-zinc-50 text-zinc-900' : 'bg-[#07070b] text-white';
  const muted = isLight ? 'text-zinc-500' : 'text-white/60';
  const surface = isLight
    ? 'bg-white border-black/10'
    : 'bg-white/[0.04] border-white/10';

  const filteredFollowing = useMemo(() => {
    const q = artistFilter.trim().toLowerCase();
    if (!q) return followedArtists;
    return followedArtists.filter((a) => a.name.toLowerCase().includes(q));
  }, [artistFilter, followedArtists]);

  const openEdit = () => {
    setDraftName(profile.name);
    setDraftHandle(profile.handle || '');
    setDraftBio(profile.bio || '');
    setDraftAccent(profile.accentColor || '#fa2d48');
    setDraftAvatar(profile.avatarUrl || '');
    setDraftSharing(profile.shareActivityOnProfile ?? true);
    setEditModalOpen(true);
  };

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressAvatarFile(file);
      if (dataUrl) setDraftAvatar(dataUrl);
    } catch {
      onNotify?.('Could not load that photo');
    }
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = draftName.trim() || profile.name;
    const rawHandle = draftHandle.trim().replace(/^@+/, '');
    const cleanHandle = `@${
      (rawHandle || cleanName.toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9_]/g, '') || 'listener')
    }`;
    onUpdateProfile({
      ...profile,
      name: cleanName.slice(0, 28),
      handle: cleanHandle.slice(0, 28),
      bio: draftBio.trim().slice(0, 140),
      accentColor: draftAccent,
      avatarUrl: draftAvatar || undefined,
      shareActivityOnProfile: draftSharing,
    });
    setEditModalOpen(false);
    onNotify?.('Profile updated');
  };

  const handleShareProfile = async () => {
    const shareText = `${profile.name} (${profile.handle || '@listener'}) on SRN Audio · ${followers.length} followers · ${followedArtists.length} following · ${playlists.length} playlists`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${profile.name} · SRN Profile`,
          text: shareText,
        });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
        onNotify?.('Copied SRN profile card to clipboard');
        return;
      }
    } catch {
      // User dismissed share or clipboard unavailable
    }
    onNotify?.(shareText);
  };

  const handleAddFollowerConnection = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = friendName.trim();
    if (!clean) return;
    const handle =
      friendHandle.trim().startsWith('@')
        ? friendHandle.trim()
        : `@${(friendHandle.trim() || clean).toLowerCase().replace(/[^a-z0-9_]/g, '') || 'listener'}`;
    const newEntry: ProfileFollower = {
      id: `flw-${Date.now().toString(36)}`,
      name: clean.slice(0, 28),
      handle: handle.slice(0, 28),
      addedAt: Date.now(),
    };
    const nextFollowers = [
      newEntry,
      ...followers.filter((f) => f.handle.toLowerCase() !== newEntry.handle.toLowerCase()),
    ];
    onUpdateProfile({ ...profile, followers: nextFollowers });
    setFriendName('');
    setFriendHandle('');
    setConnectModalOpen(false);
    onNotify?.(`Added ${clean} to followers`);
  };

  const handleRemoveFollower = (id: string) => {
    const nextFollowers = followers.filter((f) => f.id !== id);
    onUpdateProfile({ ...profile, followers: nextFollowers });
    onNotify?.('Removed follower');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-profile-title"
      className={`fixed inset-0 z-[70] overflow-y-auto srn-fade-in ${bgMain}`}
    >
      {/* Atmospheric Hero Header matching reference layout, elevated with subtle glass & accent glow */}
      <div
        className="relative overflow-hidden border-b border-white/[0.08]"
        style={{
          background: isLight
            ? `linear-gradient(180deg, ${accent}24 0%, #f4f4f5 100%)`
            : `linear-gradient(180deg, ${accent}52 0%, rgba(16,18,28,0.88) 62%, #07070b 100%)`,
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/4 h-72 w-72 rounded-full blur-3xl opacity-35"
          style={{ background: accent }}
        />

        <div className="relative mx-auto max-w-3xl px-4 sm:px-6 pt-[max(0.85rem,env(safe-area-inset-top))] pb-5 space-y-5">
          {/* Top Navigation Bar */}
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back from profile"
              className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center transition active:scale-90 ${
                isLight ? 'bg-black/5 hover:bg-black/10' : 'bg-black/35 hover:bg-white/15'
              }`}
            >
              <ArrowLeft className="h-5 w-5" />
            </button>

            <span className={`text-xs font-semibold truncate ${muted}`}>
              {profile.handle || '@listener'}
            </span>

            <button
              type="button"
              onClick={handleShareProfile}
              aria-label="Share profile"
              className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center transition active:scale-90 ${
                isLight ? 'bg-black/5 hover:bg-black/10' : 'bg-black/35 hover:bg-white/15'
              }`}
            >
              <Share2 className="h-4 w-4" />
            </button>
          </div>

          {/* Avatar + Display Name + Clickable Followers/Following Counter */}
          <div className="flex items-center gap-4 sm:gap-5">
            <button
              type="button"
              onClick={openEdit}
              className="group relative h-20 w-20 sm:h-24 sm:w-24 shrink-0 overflow-hidden rounded-full border-2 border-white/25 shadow-2xl transition active:scale-95"
              style={{ background: accent }}
              aria-label="Change profile photo"
            >
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={profile.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="grid h-full w-full place-items-center text-3xl sm:text-4xl font-black text-white">
                  {profile.name.trim().charAt(0).toUpperCase() || <User className="h-8 w-8" />}
                </span>
              )}
              <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                <Camera className="h-5 w-5 text-white" />
              </span>
            </button>

            <div className="min-w-0 flex-1 space-y-1.5">
              <h1
                id="user-profile-title"
                className="truncate text-2xl sm:text-3xl font-black tracking-tight"
              >
                {profile.name}
              </h1>
              {profile.email && (
                <p className={`truncate text-xs font-medium ${muted}`}>{profile.email}</p>
              )}

              {/* Interactive Followers · Following Row (exact visual anchor from reference photo) */}
              <div className="flex flex-wrap items-center gap-1.5 text-sm">
                <button
                  type="button"
                  onClick={() => setActiveTab('followers')}
                  className={`rounded-md py-0.5 transition hover:underline ${
                    activeTab === 'followers' ? 'font-extrabold' : 'font-semibold'
                  }`}
                >
                  <span className="tabular-nums font-extrabold">{followers.length}</span>{' '}
                  <span className={activeTab === 'followers' ? '' : muted}>followers</span>
                </button>
                <span aria-hidden="true" className={muted}>·</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('following')}
                  className={`rounded-md py-0.5 transition hover:underline ${
                    activeTab === 'following' ? 'font-extrabold' : 'font-semibold'
                  }`}
                >
                  <span className="tabular-nums font-extrabold">{followedArtists.length}</span>{' '}
                  <span className={activeTab === 'following' ? '' : muted}>following</span>
                </button>
              </div>

              {profile.bio && (
                <p className={`text-xs leading-relaxed line-clamp-2 ${muted}`}>
                  {profile.bio}
                </p>
              )}
            </div>
          </div>

          {/* Action Bar: Edit · Settings · Pass Studio */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={openEdit}
              className={`min-h-[40px] rounded-full border px-5 py-2 text-xs font-bold whitespace-nowrap transition active:scale-95 ${
                isLight
                  ? 'border-black/20 bg-white hover:bg-zinc-100 text-zinc-900'
                  : 'border-white/25 bg-white/[0.06] hover:bg-white/[0.14] text-white'
              }`}
            >
              Edit
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              aria-label="Open Settings"
              title="Settings"
              className={`min-h-[40px] min-w-[40px] rounded-full border flex items-center justify-center transition active:scale-95 ${
                isLight
                  ? 'border-black/15 bg-white hover:bg-zinc-100 text-zinc-700'
                  : 'border-white/15 bg-white/[0.05] hover:bg-white/[0.12] text-white/85'
              }`}
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onEditPassStudio}
              className={`min-h-[40px] rounded-full border px-4 py-2 text-xs font-semibold whitespace-nowrap transition active:scale-95 ${
                isLight
                  ? 'border-black/15 bg-white hover:bg-zinc-100 text-zinc-700'
                  : 'border-white/15 bg-white/[0.05] hover:bg-white/[0.12] text-white/85'
              }`}
            >
              Pass Studio
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <div className="mx-auto max-w-3xl px-4 sm:px-6 pt-4 pb-28 space-y-5">
        {/* Segmented Control: Overview | Following | Followers */}
        <div
          className={`grid grid-cols-3 gap-1 rounded-2xl p-1 border ${
            isLight ? 'bg-zinc-200/75 border-black/5' : 'bg-white/[0.05] border-white/10'
          }`}
          role="tablist"
          aria-label="Profile sections"
        >
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'following', label: `Following (${followedArtists.length})` },
              { id: 'followers', label: `Followers (${followers.length})` },
            ] as { id: ProfileTab; label: string }[]
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[40px] rounded-xl px-2 py-2 text-xs font-bold whitespace-nowrap truncate transition ${
                  active
                    ? isLight
                      ? 'bg-white text-zinc-900 shadow-sm'
                      : 'bg-white text-black shadow'
                    : isLight
                    ? 'text-zinc-600 hover:text-zinc-900'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-6 srn-fade-in">
            {/* Compact Tabular Activity Strip */}
            <div className={`grid grid-cols-4 gap-2 rounded-2xl border p-3 ${surface}`}>
              {[
                { label: 'Plays', value: totalPlays.toLocaleString() },
                { label: 'Time', value: formatListeningTime(totalListeningSeconds) },
                { label: 'Likes', value: String(favoriteCount) },
                { label: 'Playlists', value: String(playlists.length) },
              ].map((stat) => (
                <div key={stat.label} className="text-center">
                  <div className="text-base sm:text-lg font-black tabular-nums">{stat.value}</div>
                  <div className={`text-[11px] ${muted}`}>{stat.label}</div>
                </div>
              ))}
            </div>

            {/* Security & Encrypted Data Vault Card */}
            {(onOpenSecuritySetup || onExportBackup || onLockSession) && (
              <div className={`rounded-2xl border p-4 space-y-3 ${surface}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`h-9 w-9 rounded-xl grid place-items-center ${
                        profile.authProtected ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-extrabold">
                        {profile.authProtected ? 'Account Protected (AES-256 Vault)' : 'Unprotected Local Profile'}
                      </div>
                      <div className={`text-[11px] ${muted}`}>
                        {profile.authProtected
                          ? 'Your playlists, favorites, and listening history are password-encrypted.'
                          : 'Set a password to lock your account and encrypt saved data.'}
                      </div>
                      {profile.authProtected && profile.id && (
                        <div className={`text-[11px] font-semibold mt-0.5 ${muted}`}>
                          {getBackupStatusLine(profile.id)}
                        </div>
                      )}
                    </div>
                  </div>
                  {profile.authProtected && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(profile.requireLoginOnLaunch)}
                        onChange={(e) => {
                          onUpdateProfile({ ...profile, requireLoginOnLaunch: e.target.checked });
                          onNotify?.(
                            e.target.checked
                              ? 'Login will be required on every app launch'
                              : 'Account stays unlocked until you sign out'
                          );
                        }}
                        className="rounded accent-emerald-400"
                      />
                      <span>Lock on launch</span>
                    </label>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {onOpenSecuritySetup && (
                    <button
                      type="button"
                      onClick={onOpenSecuritySetup}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border transition ${
                        isLight
                          ? 'border-black/15 hover:bg-black/5'
                          : 'border-white/15 bg-white/[0.05] hover:bg-white/10'
                      }`}
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      {profile.authProtected ? 'Change Password / PIN' : 'Set Password'}
                    </button>
                  )}
                  {onExportBackup && profile.authProtected && (
                    <button
                      type="button"
                      onClick={onExportBackup}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border transition ${
                        isLight
                          ? 'border-black/15 hover:bg-black/5'
                          : 'border-white/15 bg-white/[0.05] hover:bg-white/10'
                      }`}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Encrypted Backup
                    </button>
                  )}
                  {onLockSession && profile.authProtected && (
                    <button
                      type="button"
                      onClick={onLockSession}
                      className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold bg-rose-500/15 text-rose-300 border border-rose-500/25 hover:bg-rose-500/25 transition"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      Lock &amp; Sign Out
                    </button>
                  )}
                </div>
              </div>
            )}

            {!sharingEnabled ? (
              /* Clean Upgraded "Share what you love" Showcase Card matching reference photo */
              <div className={`rounded-3xl border p-7 sm:p-9 text-center space-y-5 ${surface}`}>
                <div className="mx-auto flex items-center justify-center gap-2.5 py-2">
                  <div className="-rotate-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.06] shadow-lg">
                    <Music className="h-6 w-6 opacity-75" />
                  </div>
                  <div className="z-10 flex h-20 w-20 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.09] shadow-2xl">
                    <User className="h-7 w-7" style={{ color: accent }} />
                  </div>
                  <div className="rotate-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.06] shadow-lg">
                    <Disc3 className="h-6 w-6 opacity-75" />
                  </div>
                </div>

                <div className="space-y-1.5 max-w-sm mx-auto">
                  <h2 className="text-xl font-black tracking-tight">Share what you love</h2>
                  <p className={`text-xs leading-relaxed ${muted}`}>
                    Turn on playlist and artist sharing on your profile so your favorite mixes and followed artists showcase cleanly here.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onUpdateProfile({ ...profile, shareActivityOnProfile: true });
                    onNotify?.('Profile activity sharing turned on');
                  }}
                  className={`min-h-[44px] rounded-full px-6 py-2.5 text-xs font-extrabold transition active:scale-95 ${
                    isLight ? 'bg-zinc-900 text-white' : 'bg-white text-black'
                  }`}
                >
                  Show playlists &amp; artists
                </button>
              </div>
            ) : (
              <>
                {/* Following Quick Strip */}
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-sm font-extrabold">Following ({followedArtists.length})</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('following')}
                      className="text-xs font-bold"
                      style={{ color: accent }}
                    >
                      See all
                    </button>
                  </div>
                  {followedArtists.length > 0 ? (
                    <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-1">
                      {followedArtists.slice(0, 10).map((artist) => (
                        <button
                          key={artist.id || artist.name}
                          type="button"
                          onClick={() => onPlayFollowedArtist(artist.name)}
                          className="w-20 shrink-0 text-center group"
                        >
                          <div className="mx-auto h-16 w-16 overflow-hidden rounded-full border border-white/15 bg-white/5 shadow-md">
                            {artist.imageUrl ? (
                              <img
                                src={artist.imageUrl}
                                alt={artist.name}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover transition-transform group-hover:scale-105"
                              />
                            ) : (
                              <span className="grid h-full w-full place-items-center text-sm font-black">
                                {artist.name.charAt(0).toUpperCase()}
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 truncate text-[11px] font-semibold">
                            {artist.name}
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className={`rounded-2xl border p-4 flex items-center justify-between gap-3 ${surface}`}>
                      <span className={`text-xs ${muted}`}>
                        You are not following any artists yet.
                      </span>
                      <button
                        type="button"
                        onClick={onOpenExplore}
                        className="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold bg-white/10 hover:bg-white/20"
                      >
                        Discover
                      </button>
                    </div>
                  )}
                </section>

                {/* Playlists Showcase */}
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="flex items-center gap-2 text-sm font-extrabold">
                      <ListMusic className="h-4 w-4" style={{ color: accent }} />
                      Playlists ({playlists.length})
                    </h2>
                    <button
                      type="button"
                      onClick={onOpenLibrary}
                      className="text-xs font-bold"
                      style={{ color: accent }}
                    >
                      Open library
                    </button>
                  </div>
                  {playlists.length > 0 ? (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {playlists.map((playlist) => {
                        const cover = playlist.trackIds
                          .map((id) => tracksById[id]?.coverUrl)
                          .find((u) => Boolean(u) && !u.startsWith('data:image/svg+xml'));
                        return (
                          <button
                            key={playlist.id}
                            type="button"
                            onClick={onOpenLibrary}
                            className={`flex items-center gap-3 rounded-2xl border p-2.5 text-left transition hover:bg-white/[0.07] ${surface}`}
                          >
                            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-white/10 flex items-center justify-center">
                              {cover ? (
                                <img
                                  src={cover}
                                  alt={playlist.name}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <ListMusic className="h-5 w-5 opacity-60" />
                              )}
                            </div>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-bold">{playlist.name}</span>
                              <span className={`block text-xs ${muted}`}>
                                Playlist · {playlist.trackIds.length} songs
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className={`rounded-2xl border border-dashed p-4 text-center text-xs ${muted}`}>
                      Create a playlist in Library to showcase it here.
                    </p>
                  )}
                </section>

                {/* Liked & Recently Played */}
                {favoriteTracks.length > 0 && (
                  <section className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="flex items-center gap-2 text-sm font-extrabold">
                        <Heart className="h-4 w-4" style={{ color: accent }} />
                        Liked songs
                      </h2>
                      <button
                        type="button"
                        onClick={onOpenLibrary}
                        className="text-xs font-bold"
                        style={{ color: accent }}
                      >
                        View all
                      </button>
                    </div>
                    <div className={`rounded-2xl border p-2 ${surface}`}>
                      <ProfileTrackRows
                        tracks={favoriteTracks}
                        contextTracks={favoriteTracks}
                        muted={muted}
                        isLight={isLight}
                        onPlayTrack={onPlayTrack}
                      />
                    </div>
                  </section>
                )}

                {recentTracks.length > 0 && (
                  <section className="space-y-2">
                    <h2 className="flex items-center gap-2 text-sm font-extrabold">
                      <Clock3 className="h-4 w-4" style={{ color: accent }} />
                      Recently played
                    </h2>
                    <div className={`rounded-2xl border p-2 ${surface}`}>
                      <ProfileTrackRows
                        tracks={recentTracks}
                        contextTracks={recentTracks}
                        muted={muted}
                        isLight={isLight}
                        onPlayTrack={onPlayTrack}
                      />
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 2: FOLLOWING */}
        {activeTab === 'following' && (
          <div className="space-y-4 srn-fade-in">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className={`h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${muted}`} />
                <input
                  type="text"
                  value={artistFilter}
                  onChange={(e) => setArtistFilter(e.target.value)}
                  placeholder="Filter followed artists"
                  className={`w-full rounded-full border pl-10 pr-8 py-2.5 text-xs font-medium outline-none ${
                    isLight
                      ? 'bg-white border-black/10 text-zinc-900'
                      : 'bg-white/[0.06] border-white/10 text-white placeholder:text-white/45'
                  }`}
                />
                {artistFilter && (
                  <button
                    type="button"
                    onClick={() => setArtistFilter('')}
                    aria-label="Clear filter"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-white/10"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={onOpenExplore}
                className="min-h-[40px] rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap text-white shrink-0"
                style={{ background: accent }}
              >
                Find artists
              </button>
            </div>

            {filteredFollowing.length > 0 ? (
              <div className={`rounded-2xl border divide-y divide-white/[0.07] overflow-hidden ${surface}`}>
                {filteredFollowing.map((artist) => (
                  <div
                    key={artist.id || artist.name}
                    className="flex items-center gap-3 px-3.5 py-3"
                  >
                    <button
                      type="button"
                      onClick={() => onPlayFollowedArtist(artist.name)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left group"
                    >
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full border border-white/15 bg-white/10">
                        {artist.imageUrl ? (
                          <img
                            src={artist.imageUrl}
                            alt={artist.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="grid h-full w-full place-items-center text-sm font-black">
                            {artist.name.charAt(0).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold group-hover:underline">
                          {artist.name}
                        </div>
                        <div className={`text-xs ${muted}`}>
                          Artist · Tap to play mix
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onPlayFollowedArtist(artist.name)}
                      aria-label={`Play ${artist.name} radio`}
                      title={`Play ${artist.name} mix`}
                      className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center bg-white/[0.08] hover:bg-white/[0.18] transition"
                    >
                      <Radio className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleFollowArtist(artist)}
                      className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold whitespace-nowrap transition ${
                        isLight
                          ? 'bg-zinc-900 text-white hover:bg-zinc-700'
                          : 'bg-white text-black hover:opacity-90'
                      }`}
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Following
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className={`rounded-3xl border border-dashed p-8 text-center space-y-3 ${surface}`}>
                <Users className={`h-8 w-8 mx-auto ${muted}`} />
                <div className="text-sm font-bold">
                  {artistFilter ? `No followed artist matches "${artistFilter}"` : 'Not following anyone yet'}
                </div>
                <p className={`text-xs max-w-xs mx-auto ${muted}`}>
                  Search any artist or open an artist page and tap Follow to see them here.
                </p>
                <button
                  type="button"
                  onClick={onOpenExplore}
                  className="min-h-[40px] rounded-full px-5 py-2 text-xs font-bold text-white"
                  style={{ background: accent }}
                >
                  Explore artists
                </button>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: FOLLOWERS */}
        {activeTab === 'followers' && (
          <div className="space-y-4 srn-fade-in">
            <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${surface}`}>
              <div>
                <div className="text-sm font-bold">
                  {followers.length} {followers.length === 1 ? 'Follower' : 'Followers'}
                </div>
                <div className={`text-xs ${muted}`}>
                  Share your SRN Pass or connect friends locally on this device
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleShareProfile}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-bold hover:bg-white/15"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Share Card
                </button>
                <button
                  type="button"
                  onClick={() => setConnectModalOpen(true)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold text-white"
                  style={{ background: accent }}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Add Friend
                </button>
              </div>
            </div>

            {followers.length > 0 ? (
              <div className={`rounded-2xl border divide-y divide-white/[0.07] overflow-hidden ${surface}`}>
                {followers.map((f) => (
                  <div key={f.id} className="flex items-center gap-3 px-3.5 py-3">
                    <div
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-sm font-black text-white"
                      style={{ background: accent }}
                    >
                      {f.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold">{f.name}</div>
                      <div className={`truncate text-xs ${muted}`}>{f.handle}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveFollower(f.id)}
                      aria-label={`Remove ${f.name}`}
                      className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center hover:bg-rose-500/20 text-rose-400"
                    >
                      <UserMinus className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className={`rounded-3xl border border-dashed p-8 text-center space-y-3 ${surface}`}>
                <Users className={`h-8 w-8 mx-auto ${muted}`} />
                <div className="text-sm font-bold">0 followers yet</div>
                <p className={`text-xs max-w-xs mx-auto ${muted}`}>
                  Your SRN profile is private to this device. Share your profile card with friends or add a listener handle above.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quick Profile Editor Modal (Photo, Name, Handle, Bio, Accent, Sharing) */}
      {editModalOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setEditModalOpen(false)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border p-5 space-y-4 shadow-2xl srn-modal-scale ${
              isLight ? 'bg-white text-zinc-900 border-black/10' : 'liquid-glass-sheet text-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black">Edit profile</h2>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                aria-label="Close edit profile"
                className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Avatar Picker */}
            <div className="flex items-center gap-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleAvatarSelected}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="relative h-16 w-16 shrink-0 overflow-hidden rounded-full border-2 border-white/25"
                style={{ background: draftAccent }}
              >
                {draftAvatar ? (
                  <img src={draftAvatar} alt="Avatar preview" className="h-full w-full object-cover" />
                ) : (
                  <span className="grid h-full w-full place-items-center text-xl font-black text-white">
                    {(draftName.trim() || 'S').charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="absolute inset-0 bg-black/40 flex items-center justify-center">
                  <Camera className="h-4 w-4 text-white" />
                </span>
              </button>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-full bg-white/15 hover:bg-white/25 px-3.5 py-2 text-xs font-bold"
                >
                  Choose photo
                </button>
                {draftAvatar && (
                  <button
                    type="button"
                    onClick={() => setDraftAvatar('')}
                    className="rounded-full bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 px-3 py-2 text-xs font-bold"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Display name</label>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  maxLength={28}
                  required
                  className={`w-full rounded-xl border px-3 py-2.5 text-sm font-semibold outline-none ${
                    isLight
                      ? 'bg-zinc-100 border-black/10 text-zinc-900'
                      : 'bg-white/[0.06] border-white/15 text-white'
                  }`}
                />
              </div>

              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Handle</label>
                <input
                  type="text"
                  value={draftHandle}
                  onChange={(e) => setDraftHandle(e.target.value)}
                  maxLength={28}
                  placeholder="@listener"
                  className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none ${
                    isLight
                      ? 'bg-zinc-100 border-black/10 text-zinc-900'
                      : 'bg-white/[0.06] border-white/15 text-white'
                  }`}
                />
              </div>

              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Bio</label>
                <input
                  type="text"
                  value={draftBio}
                  onChange={(e) => setDraftBio(e.target.value)}
                  maxLength={140}
                  placeholder="Share your vibe or favorite genres..."
                  className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none ${
                    isLight
                      ? 'bg-zinc-100 border-black/10 text-zinc-900'
                      : 'bg-white/[0.06] border-white/15 text-white'
                  }`}
                />
              </div>

              <div>
                <div className={`text-[11px] font-bold mb-1.5 ${muted}`}>Theme accent</div>
                <div className="flex items-center gap-2">
                  {ACCENT_PRESETS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setDraftAccent(hex)}
                      className="h-8 w-8 rounded-full flex items-center justify-center transition hover:scale-110"
                      style={{ background: hex }}
                      aria-label={`Accent color ${hex}`}
                    >
                      {draftAccent.toLowerCase() === hex.toLowerCase() && (
                        <Check className="h-4 w-4 text-white" />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setDraftSharing((v) => !v)}
                className={`w-full flex items-center justify-between rounded-2xl border px-3.5 py-3 text-left ${surface}`}
              >
                <div>
                  <div className="text-xs font-bold">Show playlists &amp; artists on profile</div>
                  <div className={`text-[11px] ${muted}`}>Display what you love on your profile</div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
                    draftSharing ? 'bg-emerald-500 text-black' : 'bg-white/10 text-white/60'
                  }`}
                >
                  {draftSharing ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="min-h-[40px] rounded-full px-4 py-2 text-xs font-bold hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-full px-5 py-2 text-xs font-extrabold text-white"
                style={{ background: draftAccent }}
              >
                Save profile
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Local Friend / Follower Connection Modal */}
      {connectModalOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setConnectModalOpen(false)}
        >
          <form
            onSubmit={handleAddFollowerConnection}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl border p-5 space-y-4 shadow-2xl srn-modal-scale ${
              isLight ? 'bg-white text-zinc-900 border-black/10' : 'liquid-glass-sheet text-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black">Add listener friend</h2>
              <button
                type="button"
                onClick={() => setConnectModalOpen(false)}
                className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Friend name</label>
                <input
                  type="text"
                  value={friendName}
                  onChange={(e) => setFriendName(e.target.value)}
                  placeholder="e.g. Aarav"
                  required
                  maxLength={28}
                  className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none ${
                    isLight
                      ? 'bg-zinc-100 border-black/10 text-zinc-900'
                      : 'bg-white/[0.06] border-white/15 text-white'
                  }`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>SRN handle</label>
                <input
                  type="text"
                  value={friendHandle}
                  onChange={(e) => setFriendHandle(e.target.value)}
                  placeholder="@aarav"
                  maxLength={28}
                  className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none ${
                    isLight
                      ? 'bg-zinc-100 border-black/10 text-zinc-900'
                      : 'bg-white/[0.06] border-white/15 text-white'
                  }`}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConnectModalOpen(false)}
                className="min-h-[40px] rounded-full px-4 py-2 text-xs font-bold hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-full px-5 py-2 text-xs font-extrabold text-white"
                style={{ background: accent }}
              >
                Add
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

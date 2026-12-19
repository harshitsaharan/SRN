import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Upload,
  User,
  X,
} from 'lucide-react';
import {
  deriveVaultKey,
  hashSecret,
  validatePasswordStrength,
  verifySecret,
  verifySecretDetailed,
} from '../services/accountAuth';
import {
  createLocalProfileId,
  findProfileByIdentifier,
  isValidEmail,
  normalizeEmail,
  type UserProfile,
} from '../storage/profileRegistry';
import {
  decryptProfileVaultWithPassword,
  hasEncryptedProfileVault,
  parseAndDecryptBackupFile,
  type UserDataSnapshot,
} from '../storage/profileVault';
import { SrnLogo } from './SrnLogo';
import { cloudLocatorFor, fetchCloudRecord, setCloudLocator } from '../services/cloudVault';
import { decryptWithKey, deriveVaultKey as deriveKeyForCloud } from '../services/accountAuth';


export type AuthModalMode = 'signin' | 'signup' | 'unlock-switch' | 'set-password' | 'export-backup';

export interface AuthSuccessResult {
  profile: UserProfile;
  snapshot: UserDataSnapshot | null;
  key: CryptoKey;
  saltHex: string;
}

export interface PasswordConfiguredResult {
  updatedProfile: UserProfile;
  rawPassword: string;
  key: CryptoKey;
  saltHex: string;
}

export interface SignUpSuccessResult {
  profile: UserProfile;
  rawPassword: string;
  key: CryptoKey;
  saltHex: string;
}

interface AuthLockScreenProps {
  mode: AuthModalMode;
  savedProfiles: UserProfile[];
  activeProfile?: UserProfile | null;
  targetProfile?: UserProfile | null;
  dismissible?: boolean;
  onCancel?: () => void;
  onAuthenticated: (result: AuthSuccessResult) => void | Promise<void>;
  onSignedUp?: (result: SignUpSuccessResult) => void | Promise<void>;
  onPasswordConfigured?: (result: PasswordConfiguredResult) => void | Promise<void>;
  onExportWithPassword?: (password: string) => void | Promise<void>;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;

const ACCENT_CHOICES = ['#1ed760', '#fa2d48', '#8b5cf6', '#06b6d4', '#f59e0b'];

export const AuthLockScreen: React.FC<AuthLockScreenProps> = ({
  mode: initialMode,
  savedProfiles,
  activeProfile = null,
  targetProfile = null,
  dismissible = false,
  onCancel,
  onAuthenticated,
  onSignedUp,
  onPasswordConfigured,
  onExportWithPassword,
}) => {
  const [viewMode, setViewMode] = useState<AuthModalMode>(initialMode);

  useEffect(() => {
    setViewMode(initialMode);
  }, [initialMode]);

  const initialSelected = useMemo(() => {
    if (targetProfile) return targetProfile;
    if (activeProfile && savedProfiles.some((p) => p.id === activeProfile.id)) return activeProfile;
    return savedProfiles[0] ?? null;
  }, [activeProfile, savedProfiles, targetProfile]);

  const [selectedProfileId, setSelectedProfileId] = useState<string>(initialSelected?.id ?? '');
  const [identifier, setIdentifier] = useState(
    initialMode === 'signup' ? '' : initialSelected?.email || initialSelected?.name || ''
  );
  const [signupName, setSignupName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupAccent, setSignupAccent] = useState('#1ed760');

  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [quickPin, setQuickPin] = useState('');
  const [usePinMode, setUsePinMode] = useState(false);
  const [requireLoginOnLaunch, setRequireLoginOnLaunch] = useState(
    Boolean(targetProfile?.requireLoginOnLaunch ?? false)
  );
  const [showPassword, setShowPassword] = useState(false);
  const [backupFileContent, setBackupFileContent] = useState<string | null>(null);
  const [backupFileName, setBackupFileName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  // The cool-down survives a reload, so refreshing the page does not give unlimited password guesses.
  const [lockoutUntil, setLockoutUntilState] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('srn_auth_lockout_until_v1') || 0);
      return saved > Date.now() ? saved : 0;
    } catch {
      return 0;
    }
  });
  const setLockoutUntil = (value: number) => {
    setLockoutUntilState(value);
    try {
      if (value) localStorage.setItem('srn_auth_lockout_until_v1', String(value));
      else localStorage.removeItem('srn_auth_lockout_until_v1');
    } catch {
      /* storage unavailable */
    }
  };
  const [cooldownRemainingSec, setCooldownRemainingSec] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resolvedTarget = useMemo(() => {
    if (viewMode === 'unlock-switch' || viewMode === 'set-password' || viewMode === 'export-backup') {
      return targetProfile ?? activeProfile ?? null;
    }
    const q = identifier.trim().toLowerCase();
    const byId = savedProfiles.find((p) => p.id === selectedProfileId);
    if (byId && (!q || byId.name.toLowerCase() === q || normalizeEmail(byId.email) === q)) {
      return byId;
    }
    if (!q) return byId ?? null;
    const exact = findProfileByIdentifier(q);
    if (exact) return exact;
    // The profile being unlocked is the one whose name or e-mail is pre-filled, even if the saved list has no
    // exact copy (for example an older profile that was saved without an id).
    const preset = targetProfile ?? activeProfile;
    if (preset && (preset.name.trim().toLowerCase() === q || normalizeEmail(preset.email) === q)) {
      return savedProfiles.find((p) => p.name.trim().toLowerCase() === preset.name.trim().toLowerCase()) ?? preset;
    }
    // A single saved account that loosely matches what was typed (e.g. "saharan" for "Harshit Saharan").
    const loose = savedProfiles.filter((p) => {
      const name = p.name.trim().toLowerCase();
      return name.includes(q) || q.includes(name);
    });
    return loose.length === 1 ? loose[0] : null;
  }, [activeProfile, identifier, savedProfiles, selectedProfileId, targetProfile, viewMode]);

  useEffect(() => {
    if (!lockoutUntil) {
      setCooldownRemainingSec(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((lockoutUntil - Date.now()) / 1000));
      setCooldownRemainingSec(rem);
      if (rem === 0) {
        setLockoutUntil(0);
        setFailedAttempts(0);
      }
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [lockoutUntil]);

  const registerFailure = (message: string) => {
    const nextCount = failedAttempts + 1;
    setFailedAttempts(nextCount);
    if (nextCount >= MAX_FAILED_ATTEMPTS) {
      setLockoutUntil(Date.now() + LOCKOUT_MS);
      setError('Too many incorrect attempts. Try again in 30 seconds.');
    } else {
      setError(message);
    }
  };

  const switchAuthTab = (next: 'signin' | 'signup') => {
    setViewMode(next);
    setPassword('');
    setConfirmPassword('');
    setBackupFileContent(null);
    setBackupFileName('');
    setError('');
    setUsePinMode(false);
  };

  const handleSelectProfile = (p: UserProfile) => {
    setSelectedProfileId(p.id ?? '');
    setIdentifier(p.email || p.name);
    setUsePinMode(false);
    setPassword('');
    setError('');
  };

  const handlePickBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setBackupFileContent(text);
      setBackupFileName(file.name);
      setViewMode('signin');
      setError('');
    } catch {
      setError('Could not read the selected backup file.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || cooldownRemainingSec > 0) return;
    setError('');

    // 1. Restore from .srn encrypted backup
    if (backupFileContent && viewMode === 'signin') {
      if (!password) {
        setError('Enter your backup password to decrypt your account.');
        return;
      }
      setBusy(true);
      try {
        const restored = await parseAndDecryptBackupFile(backupFileContent, password);
        await onAuthenticated(restored);
      } catch {
        registerFailure('Incorrect backup password or invalid .srn backup file.');
      } finally {
        setBusy(false);
      }
      return;
    }

    // 2. Spotify-style Email Sign Up
    if (viewMode === 'signup') {
      const cleanEmail = normalizeEmail(signupEmail);
      const cleanName = signupName.trim().slice(0, 28);

      if (!isValidEmail(cleanEmail)) {
        setError('Enter a valid email address (for example, name@gmail.com).');
        return;
      }
      if (!cleanName) {
        setError('Enter your display name.');
        return;
      }
      const duplicateEmail = savedProfiles.some((p) => normalizeEmail(p.email) === cleanEmail);
      if (duplicateEmail) {
        setError('An account with this email already exists on this device. Switch to Log In instead.');
        return;
      }
      const pwError = validatePasswordStrength(password);
      if (pwError) {
        setError(pwError);
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }

      setBusy(true);
      try {
        const { hashHex, saltHex } = await hashSecret(password);
        const key = await deriveVaultKey(password, saltHex);
        const handleSlug =
          cleanName.toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9_]/g, '') ||
          cleanEmail.split('@')[0].replace(/[^a-z0-9_]/gi, '').toLowerCase() ||
          'listener';
        const profile: UserProfile = {
          id: createLocalProfileId(),
          name: cleanName,
          email: cleanEmail,
          handle: `@${handleSlug}`,
          accentColor: signupAccent,
          glassStyle: 'liquid',
          audioQuality: 'studio',
          dataNetworkMode: 'wifi',
          inkMode: 'auto',
          favoriteArtists: [],
          shareActivityOnProfile: true,
          followers: [],
          authProtected: true,
          passwordHash: hashHex,
          passwordSalt: saltHex,
          vaultSaltHex: saltHex,
          requireLoginOnLaunch,
          createdAt: Date.now(),
          lastLoginAt: Date.now(),
        };
        try {
          setCloudLocator(profile.id!, await cloudLocatorFor(cleanEmail, password));
        } catch {
          /* cloud copy is optional */
        }
        await onSignedUp?.({ profile, rawPassword: password, key, saltHex });
      } catch {
        setError('Could not create your encrypted account. Check device storage and try again.');
      } finally {
        setBusy(false);
      }
      return;
    }

    // 3. Export encrypted backup
    if (viewMode === 'export-backup') {
      if (!resolvedTarget?.authProtected || !resolvedTarget.passwordHash) {
        setError('Set an account password first before exporting an encrypted backup.');
        return;
      }
      const ok = await verifySecret(password, resolvedTarget.passwordHash, resolvedTarget.passwordSalt);
      if (!ok) {
        registerFailure('Incorrect password.');
        return;
      }
      setBusy(true);
      try {
        await onExportWithPassword?.(password);
      } catch {
        setError('Failed to create encrypted backup.');
      } finally {
        setBusy(false);
      }
      return;
    }

    // 4. Set / Change password & PIN
    if (viewMode === 'set-password') {
      if (!resolvedTarget) {
        setError('No active account selected.');
        return;
      }
      setBusy(true);
      try {
        if (resolvedTarget.authProtected && resolvedTarget.passwordHash) {
          const validOld = await verifySecret(
            currentPassword,
            resolvedTarget.passwordHash,
            resolvedTarget.passwordSalt
          );
          if (!validOld) {
            registerFailure('Current password is incorrect.');
            setBusy(false);
            return;
          }
        }

        const strengthError = validatePasswordStrength(password);
        if (strengthError) {
          setError(strengthError);
          setBusy(false);
          return;
        }
        if (password !== confirmPassword) {
          setError('Passwords do not match.');
          setBusy(false);
          return;
        }
        const cleanPin = quickPin.trim();
        if (cleanPin && !/^\d{4,6}$/.test(cleanPin)) {
          setError('Quick PIN must be 4 to 6 digits (or leave it empty).');
          setBusy(false);
          return;
        }

        const { hashHex, saltHex } = await hashSecret(password);
        const pinHashed = cleanPin ? await hashSecret(cleanPin) : null;
        const vaultSalt = resolvedTarget.vaultSaltHex || saltHex;

        const key = await deriveVaultKey(password, vaultSalt);
        const updatedProfile: UserProfile = {
          ...resolvedTarget,
          authProtected: true,
          passwordHash: hashHex,
          passwordSalt: saltHex,
          pinHash: pinHashed ? pinHashed.hashHex : undefined,
          pinSalt: pinHashed ? pinHashed.saltHex : undefined,
          vaultSaltHex: vaultSalt,
          requireLoginOnLaunch,
        };
        await onPasswordConfigured?.({
          updatedProfile,
          rawPassword: password,
          key,
          saltHex: vaultSalt,
        });
      } catch {
        setError('Could not update account password.');
      } finally {
        setBusy(false);
      }
      return;
    }

    // 5. Email / Username Log In or Switch Unlock
    if (!identifier.trim() && viewMode === 'signin') {
      setError('Enter your email address or username.');
      return;
    }

    if (!resolvedTarget) {
      const cloudEmail = normalizeEmail(identifier);
      if (isValidEmail(cloudEmail) && password && !usePinMode && viewMode === 'signin') {
        setBusy(true);
        let record: Awaited<ReturnType<typeof fetchCloudRecord>> = null;
        let reachable = true;
        let locator = '';
        try {
          locator = await cloudLocatorFor(cloudEmail, password);
          record = await fetchCloudRecord(locator);
        } catch {
          reachable = false;
        }
        if (record) {
          try {
            const cloudProfile = record.profile as unknown as UserProfile;
            const vault = record.vault as import('../services/accountAuth').EncryptedPayload;
            const scheme = await verifySecretDetailed(
              password,
              cloudProfile.passwordHash,
              cloudProfile.passwordSalt
            );
            if (scheme === null) throw new Error('bad password');
            const key = await deriveKeyForCloud(password, vault.saltHex, vault.iterations);
            const snapshot = await decryptWithKey<UserDataSnapshot>(vault, key);
            if (cloudProfile.id) setCloudLocator(cloudProfile.id, locator);
            await onAuthenticated({
              profile: cloudProfile,
              snapshot,
              key,
              saltHex: vault.saltHex,
            });
          } catch {
            registerFailure('Incorrect email or password.');
          } finally {
            setBusy(false);
          }
          return;
        }
        setBusy(false);
        setError(
          reachable
            ? 'No account found for that email and password. Check both, or Sign Up.'
            : 'Could not reach the cloud backup. Check your internet and try again.'
        );
        return;
      }
      setError('No account matches that email on this device. Switch to Sign Up or restore a backup.');
      return;
    }

    if (!resolvedTarget.authProtected || !resolvedTarget.passwordHash) {
      setError('This legacy profile has no password yet.');
      return;
    }

    if (!password) {
      setError(usePinMode ? 'Enter your 4-6 digit PIN.' : 'Enter your password.');
      return;
    }

    setBusy(true);
    try {
      const scheme =
        usePinMode && resolvedTarget.pinHash && resolvedTarget.pinSalt
          ? await verifySecretDetailed(password, resolvedTarget.pinHash, resolvedTarget.pinSalt)
          : await verifySecretDetailed(password, resolvedTarget.passwordHash, resolvedTarget.passwordSalt);
      const verified = scheme !== null;

      if (!verified) {
        registerFailure(usePinMode ? 'Incorrect PIN.' : 'Incorrect email or password.');
        setBusy(false);
        return;
      }

      if (usePinMode && resolvedTarget.id && hasEncryptedProfileVault(resolvedTarget.id)) {
        setUsePinMode(false);
        setPassword('');
        setError('Enter your full password to decrypt your saved library and playlists.');
        setBusy(false);
        return;
      }

      const decrypted = resolvedTarget.id
        ? await decryptProfileVaultWithPassword(resolvedTarget.id, password)
        : null;
      if (!decrypted) {
        setError('Invalid account identifier.');
        setBusy(false);
        return;
      }
      // Accounts made before the verifier was separated from the vault key get a fresh, independent check value.
      let signedInProfile = resolvedTarget;
      if (scheme === 'legacy' && !usePinMode) {
        const upgraded = await hashSecret(password);
        signedInProfile = { ...resolvedTarget, passwordHash: upgraded.hashHex, passwordSalt: upgraded.saltHex };
      }
      if (signedInProfile.id && signedInProfile.email && !usePinMode) {
        try {
          setCloudLocator(signedInProfile.id, await cloudLocatorFor(signedInProfile.email, password));
        } catch {
          /* cloud copy is optional */
        }
      }
      await onAuthenticated({
        profile: signedInProfile,
        snapshot: decrypted.snapshot,
        key: decrypted.key,
        saltHex: decrypted.saltHex,
      });
    } catch {
      registerFailure('Incorrect password or unable to decrypt account vault.');
    } finally {
      setBusy(false);
    }
  };

  const accent =
    viewMode === 'signup'
      ? signupAccent
      : resolvedTarget?.accentColor || '#1ed760';

  const isAuthScreen = viewMode === 'signin' || viewMode === 'signup';

  const heading =
    viewMode === 'signup'
      ? 'Sign up to start listening'
      : viewMode === 'set-password'
      ? targetProfile?.authProtected
        ? 'Update account security'
        : 'Protect your account'
      : viewMode === 'export-backup'
      ? 'Export encrypted backup'
      : viewMode === 'unlock-switch'
      ? `Log in to ${resolvedTarget?.name || 'account'}`
      : backupFileContent
      ? 'Restore encrypted backup'
      : 'Log in to SRN';

  const subtitle =
    viewMode === 'signup'
      ? 'Create an email account to protect your playlists, liked songs, and preferences.'
      : viewMode === 'set-password'
      ? 'Encrypt your playlists, favorites, and listening history with AES-256.'
      : viewMode === 'export-backup'
      ? 'Verify your password to download a portable .srn encrypted backup.'
      : viewMode === 'unlock-switch'
      ? resolvedTarget?.email || 'Enter your password to decrypt and switch into this account.'
      : backupFileContent
      ? `Backup file: ${backupFileName}`
      : 'Sign in with your email and password to unlock your library.';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gradient-to-b from-[#1f1f26] via-[#121212] to-[#08080a] text-white overflow-y-auto">
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div
          className="absolute -top-28 left-1/2 -translate-x-1/2 w-[28rem] h-[28rem] rounded-full blur-3xl opacity-20"
          style={{ background: `radial-gradient(circle, ${accent} 0%, transparent 70%)` }}
        />
      </div>

      <div className="relative z-10 w-full max-w-[420px] rounded-3xl border border-white/10 bg-[#121216]/90 backdrop-blur-2xl p-6 sm:p-8 shadow-2xl space-y-5">
        {dismissible && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 grid place-items-center text-white/75 transition"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {/* Spotify-style centered Logo & Headline */}
        <div className="flex flex-col items-center text-center space-y-2.5 pt-1">
          <div className="h-12 w-12 rounded-2xl bg-white/[0.08] border border-white/15 grid place-items-center shadow-lg">
            {viewMode === 'set-password' ? (
              <ShieldCheck className="h-6 w-6 text-emerald-400" />
            ) : viewMode === 'export-backup' ? (
              <Download className="h-6 w-6 text-sky-400" />
            ) : (
              <SrnLogo size={30} animated />
            )}
          </div>
          <h1 className="text-2xl sm:text-[26px] font-black tracking-tight leading-tight">
            {heading}
          </h1>
          <p className="text-xs text-white/60 max-w-xs leading-relaxed">{subtitle}</p>
        </div>

        {/* Log In / Sign Up Switcher Pill */}
        {isAuthScreen && !backupFileContent && (
          <div className="grid grid-cols-2 gap-1 rounded-full bg-white/[0.07] p-1 border border-white/10">
            <button
              type="button"
              onClick={() => switchAuthTab('signin')}
              className={`rounded-full py-2 text-xs font-extrabold transition ${
                viewMode === 'signin'
                  ? 'bg-white text-black shadow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => switchAuthTab('signup')}
              className={`rounded-full py-2 text-xs font-extrabold transition ${
                viewMode === 'signup'
                  ? 'bg-white text-black shadow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              Sign Up
            </button>
          </div>
        )}

        {/* Quick account pills when logging in */}
        {viewMode === 'signin' && !backupFileContent && savedProfiles.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-white/45 text-center">
              Saved on this device
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {savedProfiles.map((p) => {
                const active = resolvedTarget?.id === p.id;
                return (
                  <button
                    key={p.id ?? p.name}
                    type="button"
                    onClick={() => handleSelectProfile(p)}
                    className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'border-white/55 bg-white/15 text-white'
                        : 'border-white/15 bg-white/[0.04] text-white/70 hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-full grid place-items-center text-[10px] font-black text-white"
                      style={{ background: p.accentColor || '#1ed760' }}
                    >
                      {p.name[0]?.toUpperCase() || 'S'}
                    </span>
                    <span className="truncate max-w-[140px]">{p.email || p.name}</span>
                    {p.authProtected && <Lock className="w-3 h-3 text-emerald-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {viewMode === 'signin' && !backupFileContent && (
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-white/85">
                Email or username
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoComplete="email"
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="name@domain.com"
                  className="w-full rounded-xl bg-white/[0.07] border border-white/20 pl-10 pr-3.5 py-3 text-sm font-medium text-white placeholder:text-white/35 outline-none focus:border-white transition"
                />
              </div>
            </div>
          )}

          {viewMode === 'signup' && (
            <>
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-white/85">
                  Email address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    autoFocus
                    autoComplete="email"
                    maxLength={64}
                    value={signupEmail}
                    onChange={(e) => {
                      setSignupEmail(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="name@domain.com"
                    className="w-full rounded-xl bg-white/[0.07] border border-white/20 pl-10 pr-3.5 py-3 text-sm font-medium text-white placeholder:text-white/35 outline-none focus:border-white transition"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-white/85">
                  Profile name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    maxLength={28}
                    value={signupName}
                    onChange={(e) => {
                      setSignupName(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="What should we call you?"
                    className="w-full rounded-xl bg-white/[0.07] border border-white/20 pl-10 pr-3.5 py-3 text-sm font-medium text-white placeholder:text-white/35 outline-none focus:border-white transition"
                  />
                </div>
              </div>
            </>
          )}

          {viewMode === 'set-password' && targetProfile?.authProtected && (
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-white/85">Current password</label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Enter current password"
                className="w-full rounded-xl bg-white/[0.07] border border-white/20 px-3.5 py-3 text-sm font-medium text-white placeholder:text-white/35 outline-none focus:border-white transition"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-white/85">
                {viewMode === 'set-password'
                  ? 'New password (min 6 chars)'
                  : viewMode === 'signup'
                  ? 'Create a password'
                  : usePinMode
                  ? 'Quick PIN (4-6 digits)'
                  : 'Password'}
              </label>
              {(viewMode === 'signin' || viewMode === 'unlock-switch') &&
                !backupFileContent &&
                resolvedTarget?.pinHash && (
                  <button
                    type="button"
                    onClick={() => {
                      setUsePinMode((v) => !v);
                      setPassword('');
                      setError('');
                    }}
                    className="text-[11px] font-bold text-emerald-400 hover:underline"
                  >
                    {usePinMode ? 'Use Password' : 'Use Quick PIN'}
                  </button>
                )}
            </div>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete={viewMode === 'signup' ? 'new-password' : 'current-password'}
                inputMode={usePinMode ? 'numeric' : 'text'}
                autoFocus={viewMode === 'unlock-switch' || viewMode === 'export-backup'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder={
                  viewMode === 'signup' || viewMode === 'set-password'
                    ? 'At least 6 characters'
                    : usePinMode
                    ? 'Enter 4-6 digit PIN'
                    : 'Password'
                }
                className="w-full rounded-xl bg-white/[0.07] border border-white/20 pl-10 pr-10 py-3 text-sm font-medium text-white placeholder:text-white/35 outline-none focus:border-white transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/45 hover:text-white"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {(viewMode === 'signup' || viewMode === 'set-password') && (
            <>
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-white/85">
                  Confirm password
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Re-enter password"
                  className="w-full rounded-xl bg-white/[0.07] border border-white/20 px-3.5 py-3 text-sm font-medium text-white placeholder:text-white/35 outline-none focus:border-white transition"
                />
              </div>

              {viewMode === 'set-password' && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-white/85">
                    Optional Quick PIN (4-6 digits)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={quickPin}
                    onChange={(e) => setQuickPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Optional numeric PIN"
                    className="w-full rounded-xl bg-white/[0.07] border border-white/20 px-3.5 py-3 text-sm font-medium text-white placeholder:text-white/35 outline-none focus:border-white transition"
                  />
                </div>
              )}

              {viewMode === 'signup' && (
                <div className="flex items-center justify-between px-1 pt-0.5">
                  <span className="text-[11px] font-bold text-white/60">Accent color</span>
                  <div className="flex items-center gap-2">
                    {ACCENT_CHOICES.map((c) => {
                      const picked = signupAccent.toLowerCase() === c.toLowerCase();
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setSignupAccent(c)}
                          aria-label={`Select accent ${c}`}
                          className={`w-6 h-6 rounded-full grid place-items-center transition-transform ${
                            picked ? 'scale-115 ring-2 ring-white' : 'opacity-70 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: c }}
                        >
                          {picked && <Check className="w-3 h-3 text-black stroke-[3]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs text-white/75 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireLoginOnLaunch}
                  onChange={(e) => setRequireLoginOnLaunch(e.target.checked)}
                  className="rounded accent-emerald-400"
                />
                <span>Ask for password every time I open the app</span>
              </label>
            </>
          )}

          {error && (
            <p
              role="alert"
              className="text-xs font-semibold text-rose-200 bg-rose-500/20 border border-rose-500/35 rounded-xl px-3.5 py-2.5"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || cooldownRemainingSec > 0}
            className="w-full rounded-full py-3.5 text-sm font-black tracking-wide text-black shadow-lg transition hover:scale-[1.01] hover:brightness-105 active:scale-[0.99] disabled:opacity-50"
            style={{ backgroundColor: accent === '#fa2d48' ? '#1ed760' : accent }}
          >
            {cooldownRemainingSec > 0
              ? `Try again in ${cooldownRemainingSec}s`
              : busy
              ? 'Securing...'
              : viewMode === 'signup'
              ? 'Create Account'
              : viewMode === 'set-password'
              ? 'Save & Encrypt Data'
              : viewMode === 'export-backup'
              ? 'Download Encrypted Backup'
              : backupFileContent
              ? 'Decrypt & Restore'
              : 'Log In'}
          </button>
        </form>

        {isAuthScreen && (
          <div className="space-y-3 pt-1">
            <div className="flex items-center gap-3 text-[11px] text-white/35">
              <span className="h-px flex-1 bg-white/10" />
              <span>OR</span>
              <span className="h-px flex-1 bg-white/10" />
            </div>

            <div className="flex flex-col items-center gap-2 text-xs">
              <input
                ref={fileInputRef}
                type="file"
                accept=".srn,.json"
                onChange={handlePickBackupFile}
                className="hidden"
              />
              {backupFileContent ? (
                <button
                  type="button"
                  onClick={() => {
                    setBackupFileContent(null);
                    setBackupFileName('');
                    setError('');
                  }}
                  className="text-white/70 hover:text-white font-semibold"
                >
                  Back to Email Log In
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-white/25 py-2.5 px-4 text-xs font-bold text-white/90 hover:border-white hover:bg-white/[0.06] transition"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Restore account from .srn backup
                </button>
              )}

              <p className="text-[11px] text-white/55 pt-1">
                {viewMode === 'signin' ? (
                  <>
                    Don&apos;t have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchAuthTab('signup')}
                      className="font-bold text-white underline hover:text-emerald-400"
                    >
                      Sign up for SRN
                    </button>
                  </>
                ) : (
                  <>
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchAuthTab('signin')}
                      className="font-bold text-white underline hover:text-emerald-400"
                    >
                      Log in here
                    </button>
                  </>
                )}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

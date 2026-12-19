import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  hashSecret,
  validatePasswordStrength,
  verifySecret,
} from '../services/accountAuth';
import type { UserProfile } from '../storage/profileRegistry';
import {
  decryptProfileVaultWithPassword,
  parseAndDecryptBackupFile,
  type UserDataSnapshot,
} from '../storage/profileVault';
import { SrnLogo } from './SrnLogo';

export type AuthModalMode = 'signin' | 'unlock-switch' | 'set-password' | 'export-backup';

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

interface AuthLockScreenProps {
  mode: AuthModalMode;
  savedProfiles: UserProfile[];
  activeProfile?: UserProfile | null;
  targetProfile?: UserProfile | null;
  dismissible?: boolean;
  onCancel?: () => void;
  onAuthenticated: (result: AuthSuccessResult) => void | Promise<void>;
  onPasswordConfigured?: (result: PasswordConfiguredResult) => void | Promise<void>;
  onExportWithPassword?: (password: string) => void | Promise<void>;
  onCreateAccount?: () => void;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;

export const AuthLockScreen: React.FC<AuthLockScreenProps> = ({
  mode,
  savedProfiles,
  activeProfile = null,
  targetProfile = null,
  dismissible = false,
  onCancel,
  onAuthenticated,
  onPasswordConfigured,
  onExportWithPassword,
  onCreateAccount,
}) => {
  const initialSelected = useMemo(() => {
    if (targetProfile) return targetProfile;
    if (activeProfile && savedProfiles.some((p) => p.id === activeProfile.id)) return activeProfile;
    return savedProfiles[0] ?? null;
  }, [activeProfile, savedProfiles, targetProfile]);

  const [selectedProfileId, setSelectedProfileId] = useState<string>(initialSelected?.id ?? '');
  const [identifier, setIdentifier] = useState(
    initialSelected?.email || initialSelected?.name || ''
  );
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [quickPin, setQuickPin] = useState('');
  const [usePinMode, setUsePinMode] = useState(false);
  const [requireLoginOnLaunch, setRequireLoginOnLaunch] = useState(
    Boolean(targetProfile?.requireLoginOnLaunch ?? true)
  );
  const [showPassword, setShowPassword] = useState(false);
  const [backupFileContent, setBackupFileContent] = useState<string | null>(null);
  const [backupFileName, setBackupFileName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState(0);
  const [cooldownRemainingSec, setCooldownRemainingSec] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resolvedTarget = useMemo(() => {
    if (mode === 'unlock-switch' || mode === 'set-password' || mode === 'export-backup') {
      return targetProfile ?? activeProfile ?? null;
    }
    const q = identifier.trim().toLowerCase();
    const byId = savedProfiles.find((p) => p.id === selectedProfileId);
    if (byId && (!q || byId.name.toLowerCase() === q || (byId.email ?? '').toLowerCase() === q)) {
      return byId;
    }
    if (!q) return byId ?? null;
    const bare = q.startsWith('@') ? q.slice(1) : q;
    return (
      savedProfiles.find(
        (p) =>
          p.name.trim().toLowerCase() === q ||
          (p.email ?? '').trim().toLowerCase() === q ||
          (p.handle ?? '').trim().toLowerCase().replace(/^@/, '') === bare
      ) ?? null
    );
  }, [activeProfile, identifier, mode, savedProfiles, selectedProfileId, targetProfile]);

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
      setError(`Too many incorrect attempts. Try again in 30 seconds.`);
    } else {
      setError(message);
    }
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
      setError('');
    } catch {
      setError('Could not read the selected backup file.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || cooldownRemainingSec > 0) return;
    setError('');

    if (backupFileContent && mode === 'signin') {
      if (!password) {
        setError('Enter the backup password to decrypt your data.');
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

    if (mode === 'export-backup') {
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

    if (mode === 'set-password') {
      if (!resolvedTarget) {
        setError('No active profile selected.');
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

        const { deriveVaultKey } = await import('../services/accountAuth');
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

    // signin or unlock-switch
    if (!resolvedTarget) {
      setError('No matching account found on this device. Check your name/email or restore a backup.');
      return;
    }

    if (!resolvedTarget.authProtected || !resolvedTarget.passwordHash) {
      setError('This profile does not have a password configured yet.');
      return;
    }

    if (!password) {
      setError(usePinMode ? 'Enter your 4-6 digit PIN.' : 'Enter your password.');
      return;
    }

    setBusy(true);
    try {
      let verified = false;
      if (usePinMode && resolvedTarget.pinHash && resolvedTarget.pinSalt) {
        verified = await verifySecret(password, resolvedTarget.pinHash, resolvedTarget.pinSalt);
      } else {
        verified = await verifySecret(password, resolvedTarget.passwordHash, resolvedTarget.passwordSalt);
      }
      if (!verified) {
        registerFailure(usePinMode ? 'Incorrect PIN.' : 'Incorrect password.');
        setBusy(false);
        return;
      }

      if (usePinMode) {
        // When unlocking with Quick PIN, we still use stored session/vault metadata if vault exists,
        // or prompt password if vault was wiped cleanly on logout.
        const { hasEncryptedProfileVault } = await import('../storage/profileVault');
        if (resolvedTarget.id && hasEncryptedProfileVault(resolvedTarget.id)) {
          setUsePinMode(false);
          setPassword('');
          setError('Vault is encrypted — enter your full password to decrypt saved playlists and favorites.');
          setBusy(false);
          return;
        }
      }

      const decrypted = resolvedTarget.id
        ? await decryptProfileVaultWithPassword(resolvedTarget.id, password)
        : null;
      if (!decrypted) {
        setError('Invalid profile ID.');
        setBusy(false);
        return;
      }
      await onAuthenticated({
        profile: resolvedTarget,
        snapshot: decrypted.snapshot,
        key: decrypted.key,
        saltHex: decrypted.saltHex,
      });
    } catch {
      registerFailure('Could not verify credentials or decrypt account vault.');
    } finally {
      setBusy(false);
    }
  };

  const accent = resolvedTarget?.accentColor || '#fa2d48';

  const heading =
    mode === 'set-password'
      ? targetProfile?.authProtected
        ? 'Update Account Security'
        : 'Protect Your Account'
      : mode === 'export-backup'
      ? 'Export Encrypted Backup'
      : mode === 'unlock-switch'
      ? `Unlock ${resolvedTarget?.name || 'Profile'}`
      : backupFileContent
      ? 'Restore Encrypted Backup'
      : 'Sign In to SRN';

  const subtitle =
    mode === 'set-password'
      ? 'Set a password to encrypt your playlists, favorites, and listening history with AES-256.'
      : mode === 'export-backup'
      ? 'Verify your password to download a portable AES-256 encrypted .srn backup file.'
      : mode === 'unlock-switch'
      ? 'Enter your password to decrypt and switch into this account.'
      : backupFileContent
      ? `Selected file: ${backupFileName}`
      : 'Unlock your encrypted library, playlists, and personal listening data.';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#04050b]/95 backdrop-blur-2xl text-white overflow-y-auto">
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div
          className="absolute -top-24 -left-20 w-80 h-80 rounded-full blur-3xl opacity-35"
          style={{ background: `radial-gradient(circle, ${accent}cc 0%, transparent 72%)` }}
        />
        <div
          className="absolute -bottom-24 right-0 w-80 h-80 rounded-full blur-3xl opacity-25"
          style={{ background: 'radial-gradient(circle, rgba(139,92,246,0.8) 0%, transparent 72%)' }}
        />
      </div>

      <div className="relative z-10 w-full max-w-md rounded-3xl border border-white/15 bg-white/[0.06] backdrop-blur-2xl p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-white/10 border border-white/15 grid place-items-center shrink-0">
              {mode === 'set-password' ? (
                <ShieldCheck className="h-5 w-5 text-emerald-300" />
              ) : mode === 'export-backup' ? (
                <Download className="h-5 w-5 text-sky-300" />
              ) : (
                <SrnLogo size={26} animated />
              )}
            </div>
            <div>
              <h2 className="text-xl font-black tracking-tight">{heading}</h2>
              <p className="text-xs text-white/60 leading-relaxed mt-0.5">{subtitle}</p>
            </div>
          </div>
          {dismissible && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 grid place-items-center text-white/75 transition shrink-0"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {mode === 'signin' && !backupFileContent && savedProfiles.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-white/50">
              Saved accounts on this device
            </div>
            <div className="flex flex-wrap gap-2">
              {savedProfiles.map((p) => {
                const active = resolvedTarget?.id === p.id;
                return (
                  <button
                    key={p.id ?? p.name}
                    type="button"
                    onClick={() => handleSelectProfile(p)}
                    className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'border-white/50 bg-white/15 text-white'
                        : 'border-white/15 bg-white/[0.04] text-white/70 hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-full grid place-items-center text-[10px] font-black text-white"
                      style={{ background: p.accentColor || '#fa2d48' }}
                    >
                      {p.name[0]?.toUpperCase() || 'S'}
                    </span>
                    <span className="truncate max-w-[120px]">{p.name}</span>
                    {p.authProtected && <Lock className="w-3 h-3 text-emerald-300 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'signin' && !backupFileContent && (
            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-white/65">
                Username or Email
              </label>
              <input
                type="text"
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Enter name, @handle, or email"
                className="w-full rounded-2xl bg-white/[0.08] border border-white/15 px-3.5 py-2.5 text-sm font-semibold text-white placeholder:text-white/35 outline-none focus:border-white/45"
              />
            </div>
          )}

          {mode === 'set-password' && targetProfile?.authProtected && (
            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-white/65">
                Current Password
              </label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Enter current password"
                className="w-full rounded-2xl bg-white/[0.08] border border-white/15 px-3.5 py-2.5 text-sm font-semibold text-white placeholder:text-white/35 outline-none focus:border-white/45"
              />
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="block text-[11px] font-bold text-white/65">
                {mode === 'set-password'
                  ? 'New Password (min 6 chars)'
                  : usePinMode
                  ? 'Quick PIN (4-6 digits)'
                  : 'Password'}
              </label>
              {(mode === 'signin' || mode === 'unlock-switch') &&
                !backupFileContent &&
                resolvedTarget?.pinHash && (
                  <button
                    type="button"
                    onClick={() => {
                      setUsePinMode((v) => !v);
                      setPassword('');
                      setError('');
                    }}
                    className="text-[10px] font-bold text-sky-300 hover:underline"
                  >
                    {usePinMode ? 'Use Password' : 'Use Quick PIN'}
                  </button>
                )}
            </div>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                inputMode={usePinMode ? 'numeric' : 'text'}
                autoFocus
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder={
                  mode === 'set-password'
                    ? 'Create a strong password'
                    : usePinMode
                    ? 'Enter 4-6 digit PIN'
                    : 'Enter your password'
                }
                className="w-full rounded-2xl bg-white/[0.08] border border-white/15 pl-10 pr-10 py-2.5 text-sm font-semibold text-white placeholder:text-white/35 outline-none focus:border-white/45"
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

          {mode === 'set-password' && (
            <>
              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-white/65">
                  Confirm New Password
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Re-enter password"
                  className="w-full rounded-2xl bg-white/[0.08] border border-white/15 px-3.5 py-2.5 text-sm font-semibold text-white placeholder:text-white/35 outline-none focus:border-white/45"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-white/65">
                  Optional Quick PIN (4-6 digits)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={quickPin}
                  onChange={(e) => setQuickPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Optional numeric PIN"
                  className="w-full rounded-2xl bg-white/[0.08] border border-white/15 px-3.5 py-2.5 text-sm font-semibold text-white placeholder:text-white/35 outline-none focus:border-white/45"
                />
              </div>

              <label className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs text-white/80 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireLoginOnLaunch}
                  onChange={(e) => setRequireLoginOnLaunch(e.target.checked)}
                  className="rounded accent-emerald-400"
                />
                <span>Require login every time the app opens</span>
              </label>
            </>
          )}

          {error && (
            <p role="alert" className="text-xs font-semibold text-rose-300 bg-rose-500/15 border border-rose-500/25 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || cooldownRemainingSec > 0}
            className="w-full flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-extrabold text-white shadow-lg transition hover:brightness-110 active:scale-[0.99] disabled:opacity-50"
            style={{ background: accent }}
          >
            {cooldownRemainingSec > 0 ? (
              <span>Wait {cooldownRemainingSec}s</span>
            ) : busy ? (
              <span>Encrypting / Verifying...</span>
            ) : (
              <>
                <span>
                  {mode === 'set-password'
                    ? 'Save & Encrypt Data'
                    : mode === 'export-backup'
                    ? 'Download Encrypted Backup'
                    : backupFileContent
                    ? 'Decrypt & Restore Account'
                    : 'Unlock & Continue'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        {mode === 'signin' && (
          <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
            {onCreateAccount && (
              <button
                type="button"
                onClick={onCreateAccount}
                className="inline-flex items-center gap-1.5 font-bold text-white/80 hover:text-white transition"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Create New Account
              </button>
            )}
            <div className="flex items-center gap-2">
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
                  className="text-white/60 hover:text-white font-semibold"
                >
                  Back to account login
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 font-semibold text-sky-300 hover:text-sky-200 transition"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Restore Backup
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

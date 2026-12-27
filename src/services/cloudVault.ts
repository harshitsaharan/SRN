// Optional cloud copy of the encrypted account vault, so an account and its library survive an
// uninstall. Only ciphertext plus the (salted) password verifier leaves the device. The row is found
// through a locator derived from email + password, so rows cannot be looked up or overwritten
// without knowing both.

const SUPABASE_URL = 'https://dfujcgsryjjqdpibymkc.supabase.co';
// Publishable (public) key. Row access is controlled by the table policy.
const SUPABASE_KEY = 'sb_publishable_RBle6v8130DGChcJnvDkFA_O8nLhyE5';
const TABLE = 'srn_cloud_vault';
const LOCATOR_STORE = 'srn_cloud_locator_v1';

export interface CloudRecord {
  v: 1;
  profile: Record<string, unknown>;
  vault: unknown;
}

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export async function cloudLocatorFor(email: string, password: string): Promise<string> {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(`srn-cloud-locator-v1|${email.trim().toLowerCase()}`),
      iterations: 100_000,
      hash: 'SHA-256',
    },
    material,
    256
  );
  return toHex(new Uint8Array(bits));
}

export function setCloudLocator(profileId: string, locator: string): void {
  try {
    localStorage.setItem(LOCATOR_STORE, JSON.stringify({ profileId, locator }));
  } catch {
    /* ignore */
  }
}

export function clearCloudLocator(): void {
  try {
    localStorage.removeItem(LOCATOR_STORE);
  } catch {
    /* ignore */
  }
}

export function getCloudLocator(profileId: string): string | null {
  try {
    const raw = localStorage.getItem(LOCATOR_STORE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { profileId?: string; locator?: string };
    return parsed.profileId === profileId && parsed.locator ? parsed.locator : null;
  } catch {
    return null;
  }
}

function headers(extra?: Record<string, string>): Record<string, string> {
  return { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...extra };
}

export async function fetchCloudRecord(locator: string): Promise<CloudRecord | null> {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/${TABLE}?email_hash=eq.${encodeURIComponent(locator)}&select=payload`,
    { headers: headers() }
  );
  if (!res.ok) throw new Error(`cloud fetch ${res.status}`);
  const rows = (await res.json()) as Array<{ payload: string }>;
  if (!rows.length) return null;
  const parsed = JSON.parse(rows[0].payload) as CloudRecord;
  return parsed?.v === 1 && parsed.profile && parsed.vault ? parsed : null;
}

async function putCloudRecord(locator: string, record: CloudRecord): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${TABLE}?on_conflict=email_hash`, {
    method: 'POST',
    headers: headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify({
      email_hash: locator,
      payload: JSON.stringify(record),
      updated_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) throw new Error(`cloud save ${res.status}`);
}

const STATUS_KEY = 'srn_cloud_status_v1';

function setBackupStatus(ok: boolean): void {
  try {
    const prev = JSON.parse(localStorage.getItem(STATUS_KEY) || '{}') as { lastOkAt?: number };
    localStorage.setItem(STATUS_KEY, JSON.stringify({ lastOkAt: ok ? Date.now() : prev.lastOkAt, lastTryOk: ok, lastTryAt: Date.now() }));
  } catch {
    // storage unavailable
  }
}

/** For the settings line: "Backed up 2 min ago", "Waiting to back up", or "Cloud backup not set up". */
export function getBackupStatusLine(profileId: string): string {
  if (!getCloudLocator(profileId)) return 'Cloud backup not set up: lock & sign in once to start it';
  try {
    const s = JSON.parse(localStorage.getItem(STATUS_KEY) || '{}') as { lastOkAt?: number; lastTryOk?: boolean };
    if (!s.lastOkAt) return s.lastTryOk === false ? 'Backup failed, will retry on the next change' : 'Waiting for the first backup';
    const mins = Math.max(0, Math.round((Date.now() - s.lastOkAt) / 60000));
    const when = mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : mins < 1440 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} d ago`;
    return `Backed up ${when}${s.lastTryOk === false ? ' (last try failed)' : ''}`;
  } catch {
    return 'Cloud backup status unavailable';
  }
}

let pending: { locator: string; record: CloudRecord } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

async function runPending(): Promise<void> {
  const job = pending;
  pending = null;
  if (!job) return;
  try {
    await putCloudRecord(job.locator, job.record);
    setBackupStatus(true);
  } catch {
    // Offline or server trouble: the next vault save tries again.
    setBackupStatus(false);
  }
}

export function queueCloudPush(profileId: string, profile: Record<string, unknown>, vault: unknown): void {
  const locator = getCloudLocator(profileId);
  if (!locator) return;
  const slim = { ...profile };
  if (typeof slim.avatarUrl === 'string' && slim.avatarUrl.length > 150_000) delete slim.avatarUrl;
  pending = { locator, record: { v: 1, profile: slim, vault } };
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void runPending();
  }, 3000);
}

export async function flushCloudPush(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  await runPending();
}

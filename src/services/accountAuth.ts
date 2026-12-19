export interface HashedSecret {
  hashHex: string;
  saltHex: string;
}

export interface EncryptedPayload {
  version: 1;
  cipher: 'AES-GCM';
  iterations: number;
  saltHex: string;
  ivHex: string;
  ciphertextBase64: string;
}

const PBKDF2_ITERATIONS = 120_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function getCryptoApi(): Crypto {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    return globalThis.crypto;
  }
  throw new Error('Secure Web Crypto API is unavailable in this environment.');
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function generateSaltHex(byteLength = 16): string {
  const cryptoApi = getCryptoApi();
  const bytes = new Uint8Array(byteLength);
  cryptoApi.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function validatePasswordStrength(password: string): string | null {
  if (!password || password.length < 6) {
    return 'Password must be at least 6 characters long.';
  }
  if (!password.trim()) {
    return 'Password cannot be only spaces.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  return null;
}

// The password check value is derived with a domain-separated salt. If it used the plain salt it would be
// identical to the AES vault key (same password, salt, iterations and hash), and anyone who could read the
// stored hash from localStorage could decrypt the vault without knowing the password.
const VERIFIER_DOMAIN = encoder.encode('srn-password-verifier-v2');

async function pbkdf2Bits(secret: string, saltBytes: Uint8Array): Promise<string> {
  const cryptoApi = getCryptoApi();
  const keyMaterial = await cryptoApi.subtle.importKey('raw', encoder.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await cryptoApi.subtle.deriveBits(
    { name: 'PBKDF2', salt: toArrayBuffer(saltBytes), iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

export async function hashSecret(secret: string, existingSaltHex?: string): Promise<HashedSecret> {
  const saltHex = existingSaltHex || generateSaltHex(16);
  const salt = hexToBytes(saltHex);
  const separated = new Uint8Array(salt.length + VERIFIER_DOMAIN.length);
  separated.set(salt, 0);
  separated.set(VERIFIER_DOMAIN, salt.length);
  return { hashHex: await pbkdf2Bits(secret, separated), saltHex };
}

/** 'v2' = current scheme; 'legacy' = old hash that equals the vault key (should be upgraded after login). */
export async function verifySecretDetailed(
  secret: string,
  expectedHashHex?: string,
  saltHex?: string
): Promise<'v2' | 'legacy' | null> {
  if (!secret || !expectedHashHex || !saltHex) return null;
  try {
    const derived = await hashSecret(secret, saltHex);
    if (constantTimeEqualHex(derived.hashHex, expectedHashHex)) return 'v2';
    const legacy = await pbkdf2Bits(secret, hexToBytes(saltHex));
    return constantTimeEqualHex(legacy, expectedHashHex) ? 'legacy' : null;
  } catch {
    return null;
  }
}

export async function verifySecret(secret: string, expectedHashHex?: string, saltHex?: string): Promise<boolean> {
  return (await verifySecretDetailed(secret, expectedHashHex, saltHex)) !== null;
}

export async function deriveVaultKey(
  password: string,
  saltHex: string,
  iterations = PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  // Extractable so an unlocked session can survive a page reload (the key is kept in sessionStorage, which
  // is cleared when the tab or app session ends; the working data it protects is plain text while unlocked anyway).
  const cryptoApi = getCryptoApi();
  const keyMaterial = await cryptoApi.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return cryptoApi.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(hexToBytes(saltHex)),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function encryptWithKey<T>(
  data: T,
  key: CryptoKey,
  saltHex: string,
  iterations = PBKDF2_ITERATIONS
): Promise<EncryptedPayload> {
  const cryptoApi = getCryptoApi();
  const iv = new Uint8Array(12);
  cryptoApi.getRandomValues(iv);
  const plaintext = encoder.encode(JSON.stringify(data));
  const encrypted = await cryptoApi.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    plaintext
  );
  return {
    version: 1,
    cipher: 'AES-GCM',
    iterations,
    saltHex,
    ivHex: bytesToHex(iv),
    ciphertextBase64: bytesToBase64(new Uint8Array(encrypted)),
  };
}

export async function decryptWithKey<T>(payload: EncryptedPayload, key: CryptoKey): Promise<T> {
  const cryptoApi = getCryptoApi();
  if (payload?.version !== 1 || payload.cipher !== 'AES-GCM') {
    throw new Error('Unsupported encrypted vault format.');
  }
  const iv = hexToBytes(payload.ivHex);
  const cipherBytes = base64ToBytes(payload.ciphertextBase64);
  const decrypted = await cryptoApi.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(cipherBytes)
  );
  return JSON.parse(decoder.decode(decrypted)) as T;
}

export async function encryptWithPassword<T>(data: T, password: string): Promise<EncryptedPayload> {
  const saltHex = generateSaltHex(16);
  const key = await deriveVaultKey(password, saltHex, PBKDF2_ITERATIONS);
  return encryptWithKey(data, key, saltHex, PBKDF2_ITERATIONS);
}

export async function decryptWithPassword<T>(payload: EncryptedPayload, password: string): Promise<T> {
  const key = await deriveVaultKey(password, payload.saltHex, payload.iterations || PBKDF2_ITERATIONS);
  return decryptWithKey<T>(payload, key);
}

export async function exportKeyJwk(key: CryptoKey): Promise<JsonWebKey> {
  return getCryptoApi().subtle.exportKey('jwk', key);
}

export async function importKeyJwk(jwk: JsonWebKey): Promise<CryptoKey> {
  return getCryptoApi().subtle.importKey('jwk', jwk, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
}

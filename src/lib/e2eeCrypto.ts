/**
 * Client-side End-to-End Encryption (E2EE) utilities powered exclusively by the
 * browser's native Web Crypto API (`window.crypto.subtle`) and IndexedDB.
 *
 * - Identity Key Pair: ECDH P-256 (`extractable: true`)
 * - Local Private Key Storage: IndexedDB (`nova_e2ee_keystore`)
 * - Cloud Backup Key Wrapping: PBKDF2 (SHA-256, 600,000 iterations, 16-byte salt)
 *   -> AES-256-GCM (12-byte IV)
 * - 1-on-1 Message Encryption: ECDH shared secret -> AES-256-GCM (fresh 12-byte IV per message)
 */

const IDB_NAME = 'nova_e2ee_keystore';
const IDB_VERSION = 1;
const IDB_STORE = 'private_keys';
const PBKDF2_ITERATIONS = 600_000;

export interface StoredPrivateKeyRecord {
  uid: string;
  privateKeyJwk: JsonWebKey;
  publicKeyJwk: JsonWebKey;
  updatedAt: number;
}

export interface EncryptedKeyBackupPayload {
  encryptedPrivateKey: string; // base64
  backupSalt: string; // base64 (16 bytes)
  backupIv: string; // base64 (12 bytes)
}

export interface EncryptedMessagePayload {
  ciphertext: string; // base64
  iv: string; // base64 (12 bytes)
}

function assertWebCrypto(): SubtleCrypto {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('Web Crypto API is not available in this browser context (HTTPS required).');
  }
  return window.crypto.subtle;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'uid' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB key store.'));
  });
}

export async function saveLocalKeyPair(
  uid: string,
  privateKeyJwk: JsonWebKey,
  publicKeyJwk: JsonWebKey,
): Promise<void> {
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const record: StoredPrivateKeyRecord = {
      uid,
      privateKeyJwk,
      publicKeyJwk,
      updatedAt: Date.now(),
    };
    store.put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to save private key in IndexedDB.'));
    };
  });
}

export async function loadLocalKeyPair(uid: string): Promise<StoredPrivateKeyRecord | null> {
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const store = tx.objectStore(IDB_STORE);
    const req = store.get(uid);
    req.onsuccess = () => {
      db.close();
      resolve((req.result as StoredPrivateKeyRecord | undefined) || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Failed to read private key from IndexedDB.'));
    };
  });
}

export async function deleteLocalKeyPair(uid: string): Promise<void> {
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(uid);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to clear local private key.'));
    };
  });
}

/**
 * Generates an extractable ECDH P-256 key pair and exports both JWKs.
 */
export async function generateIdentityKeyPair(): Promise<{
  privateKeyJwk: JsonWebKey;
  publicKeyJwk: JsonWebKey;
}> {
  const subtle = assertWebCrypto();
  const keyPair = await subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits'],
  );

  const [privateKeyJwk, publicKeyJwk] = await Promise.all([
    subtle.exportKey('jwk', keyPair.privateKey),
    subtle.exportKey('jwk', keyPair.publicKey),
  ]);

  return { privateKeyJwk, publicKeyJwk };
}

export function extractPublicJwkFromPrivate(privateKeyJwk: JsonWebKey): JsonWebKey {
  return {
    kty: privateKeyJwk.kty || 'EC',
    crv: privateKeyJwk.crv || 'P-256',
    x: privateKeyJwk.x,
    y: privateKeyJwk.y,
    ext: true,
  };
}

export async function importEcdhPrivateKey(jwk: JsonWebKey): Promise<CryptoKey> {
  const subtle = assertWebCrypto();
  return subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey', 'deriveBits'],
  );
}

export async function importEcdhPublicKey(jwk: JsonWebKey): Promise<CryptoKey> {
  const subtle = assertWebCrypto();
  const cleanPublic: JsonWebKey = {
    kty: jwk.kty || 'EC',
    crv: jwk.crv || 'P-256',
    x: jwk.x,
    y: jwk.y,
    ext: true,
  };
  return subtle.importKey(
    'jwk',
    cleanPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    [],
  );
}

/**
 * Derives a 256-bit AES-GCM wrapping key from a user passphrase using PBKDF2-SHA256 (600,000 iterations).
 */
async function deriveBackupWrappingKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  const subtle = assertWebCrypto();
  const encoder = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Encrypts the user's ECDH private key JWK with their Security Passphrase for safe Firestore cloud backup.
 */
export async function encryptPrivateKeyBackup(
  privateKeyJwk: JsonWebKey,
  passphrase: string,
): Promise<EncryptedKeyBackupPayload> {
  const subtle = assertWebCrypto();
  if (passphrase.length < 6) {
    throw new Error('Security passphrase must be at least 6 characters.');
  }

  const saltBuf = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuf);
  window.crypto.getRandomValues(salt);

  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  window.crypto.getRandomValues(iv);

  const wrappingKey = await deriveBackupWrappingKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(privateKeyJwk));

  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    wrappingKey,
    plaintext,
  );

  return {
    encryptedPrivateKey: bytesToBase64(new Uint8Array(cipherBuffer)),
    backupSalt: bytesToBase64(salt),
    backupIv: bytesToBase64(iv),
  };
}

/**
 * Decrypts a Firestore cloud key backup using the user's Security Passphrase and validates the ECDH JWK.
 */
export async function decryptPrivateKeyBackup(
  backup: EncryptedKeyBackupPayload,
  passphrase: string,
): Promise<JsonWebKey> {
  const subtle = assertWebCrypto();
  if (!passphrase) {
    throw new Error('Please enter your Security Passphrase.');
  }

  const salt = base64ToBytes(backup.backupSalt);
  const iv = base64ToBytes(backup.backupIv);
  const ciphertext = base64ToBytes(backup.encryptedPrivateKey);

  const wrappingKey = await deriveBackupWrappingKey(passphrase, salt);

  let plainBuffer: ArrayBuffer;
  try {
    plainBuffer = await subtle.decrypt(
      { name: 'AES-GCM', iv },
      wrappingKey,
      ciphertext,
    );
  } catch {
    throw new Error('Incorrect Security Passphrase. Could not decrypt your private key backup.');
  }

  let parsed: JsonWebKey;
  try {
    parsed = JSON.parse(new TextDecoder().decode(plainBuffer)) as JsonWebKey;
  } catch {
    throw new Error('Decrypted key backup was malformed.');
  }

  if (parsed.kty !== 'EC' || parsed.crv !== 'P-256' || !parsed.d || !parsed.x || !parsed.y) {
    throw new Error('Decrypted payload is not a valid ECDH P-256 private key.');
  }

  // Verify Web Crypto accepts it cleanly before persisting
  await importEcdhPrivateKey(parsed);
  return parsed;
}

/**
 * Deterministic 1-on-1 chat ID by sorting both UIDs alphabetically and joining with `_`.
 */
export function buildDeterministicChatId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

/**
 * Derives a shared 256-bit AES-GCM secret key using local private ECDH key + peer public ECDH key.
 */
export async function deriveSharedAesKey(
  myPrivateKeyJwk: JsonWebKey,
  peerPublicKeyJwk: JsonWebKey,
): Promise<CryptoKey> {
  const subtle = assertWebCrypto();
  const [myPrivateKey, peerPublicKey] = await Promise.all([
    importEcdhPrivateKey(myPrivateKeyJwk),
    importEcdhPublicKey(peerPublicKeyJwk),
  ]);

  return subtle.deriveKey(
    { name: 'ECDH', public: peerPublicKey },
    myPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Encrypts a UTF-8 plaintext message using a fresh random 12-byte IV and the derived AES-256-GCM key.
 */
export async function encryptChatMessage(
  sharedKey: CryptoKey,
  plaintext: string,
): Promise<EncryptedMessagePayload> {
  const subtle = assertWebCrypto();
  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  window.crypto.getRandomValues(iv);

  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    sharedKey,
    encoded,
  );

  return {
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    iv: bytesToBase64(iv),
  };
}

/**
 * Decrypts a single ciphertext + IV pair locally in memory.
 */
export async function decryptChatMessage(
  sharedKey: CryptoKey,
  ciphertextB64: string,
  ivB64: string,
): Promise<string> {
  const subtle = assertWebCrypto();
  const ciphertext = base64ToBytes(ciphertextB64);
  const iv = base64ToBytes(ivB64);

  const plainBuffer = await subtle.decrypt(
    { name: 'AES-GCM', iv },
    sharedKey,
    ciphertext,
  );

  return new TextDecoder().decode(plainBuffer);
}

/**
 * Computes a deterministic safety fingerprint from both users' public keys (sorted canonically).
 * Returns both a compact truncated badge string and a full 8-group verification fingerprint.
 */
export async function computeSafetyFingerprint(
  pubKeyA: JsonWebKey,
  pubKeyB: JsonWebKey,
): Promise<{ shortCode: string; fullCode: string }> {
  const subtle = assertWebCrypto();
  const canonicalA = `${pubKeyA.kty || 'EC'}:${pubKeyA.crv || 'P-256'}:${pubKeyA.x || ''}:${pubKeyA.y || ''}`;
  const canonicalB = `${pubKeyB.kty || 'EC'}:${pubKeyB.crv || 'P-256'}:${pubKeyB.x || ''}:${pubKeyB.y || ''}`;
  const ordered = [canonicalA, canonicalB].sort().join('|');

  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(ordered));
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();

  const groups: string[] = [];
  for (let i = 0; i < 32; i += 4) {
    groups.push(hex.slice(i, i + 4));
  }

  return {
    shortCode: `${groups[0]}-${groups[1]}-${groups[2]}`,
    fullCode: groups.join(' '),
  };
}

export async function computeSingleKeyFingerprint(pubKey: JsonWebKey): Promise<string> {
  const subtle = assertWebCrypto();
  const canonical = `${pubKey.kty || 'EC'}:${pubKey.crv || 'P-256'}:${pubKey.x || ''}:${pubKey.y || ''}`;
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

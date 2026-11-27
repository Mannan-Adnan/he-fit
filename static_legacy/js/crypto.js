// Client-side cryptography. Everything secret lives and dies in this browser tab.
//  - Paillier key pair: paillier-bigint (vendored, audited npm package), simple variant g = n + 1
//  - Password handling, key vault, integrity tags: Web Crypto API (PBKDF2, AES-256-GCM, HMAC-SHA256)
import * as paillier from '../vendor/paillier-bigint-3.4.3.esm.min.js';

const te = new TextEncoder();
const td = new TextDecoder();
const PBKDF2_ITERATIONS = 310_000; // OWASP 2023 recommendation for PBKDF2-HMAC-SHA256

export const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const fromHex = (h) => Uint8Array.from(h.match(/.{2}/g) || [], (x) => parseInt(x, 16));
export const bigFromHex = (h) => BigInt('0x' + h);
export const bitLength = (b) => b.toString(2).length;

/** Fixed hex width for ciphertexts in Z_{n^2}: hides plaintext size, matches the server. */
export function ctWidth(n) {
  return 2 * Math.ceil(bitLength(n * n) / 8);
}
export const ctToHex = (c, n) => c.toString(16).padStart(ctWidth(n), '0');

// ------------------------------------------------------------------ Paillier
export async function generateKeyPair(bits) {
  // `true` => simple variant (g = n + 1, lambda = phi(n)), identical to python-paillier.
  return paillier.generateRandomKeys(bits, true);
}

export function publicKeyFromN(n) {
  return new paillier.PublicKey(n, n + 1n);
}

export function encryptInt(publicKey, m) {
  // Fresh random r in Z*_n per call (CSPRNG via crypto.getRandomValues) => IND-CPA.
  return ctToHex(publicKey.encrypt(BigInt(m)), publicKey.n);
}

export function decryptHex(privateKey, cHex) {
  return privateKey.decrypt(bigFromHex(cHex));
}

export async function fingerprint(n) {
  const d = await crypto.subtle.digest('SHA-256', te.encode(n.toString(16)));
  return toHex(d).slice(0, 32).match(/.{4}/g).join(':');
}

// ------------------------------------------------------------------ passwords
async function pbkdf2Bits(password, salt, bits = 256) {
  const base = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS }, base, bits);
}

/** What the server sees instead of the password (domain-separated from the vault key). */
export async function deriveAuthKey(username, password) {
  return toHex(await pbkdf2Bits(password, te.encode(`hefit/auth/v1/${username.toLowerCase()}`)));
}

async function deriveVaultKey(password, salt) {
  const raw = await pbkdf2Bits(password, salt);
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

// ------------------------------------------------------------------ key vault
const vaultSlot = (u) => `hefit:vault:${u.toLowerCase()}`;

function safeStorage() {
  try { return window.localStorage; } catch { return null; }
}

export function hasVault(username) {
  const s = safeStorage();
  return !!(s && s.getItem(vaultSlot(username)));
}

/** Seal the private key + MAC key with AES-256-GCM under a password-derived key. */
export async function sealVault(username, password, keys) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const secret = {
    v: 1,
    n: keys.publicKey.n.toString(16),
    lambda: keys.privateKey.lambda.toString(16),
    mu: keys.privateKey.mu.toString(16),
    p: keys.privateKey._p.toString(16),
    q: keys.privateKey._q.toString(16),
    mac: keys.macKeyHex,
  };
  const k = await deriveVaultKey(password, salt);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: te.encode(username.toLowerCase()) }, k, te.encode(JSON.stringify(secret)));
  return { format: 'hefit-vault', version: 1, username: username.toLowerCase(), kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS, salt: toHex(salt), iv: toHex(iv), ciphertext: toHex(ct), created: new Date().toISOString() };
}

export function storeVault(vault) {
  const s = safeStorage();
  if (s) s.setItem(vaultSlot(vault.username), JSON.stringify(vault));
}

export function loadVault(username) {
  const s = safeStorage();
  const raw = s && s.getItem(vaultSlot(username));
  return raw ? JSON.parse(raw) : null;
}

export function removeVault(username) {
  const s = safeStorage();
  if (s) s.removeItem(vaultSlot(username));
}

export async function openVault(vault, password) {
  if (vault.format !== 'hefit-vault') throw new Error('Not an HE-Fit key backup file');
  const k = await deriveVaultKey(password, fromHex(vault.salt));
  let pt;
  try {
    pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromHex(vault.iv), additionalData: te.encode(vault.username) }, k, fromHex(vault.ciphertext));
  } catch {
    throw new Error('Wrong password, or the key backup was modified (AES-GCM authentication failed)');
  }
  const s = JSON.parse(td.decode(pt));
  const n = bigFromHex(s.n);
  const publicKey = publicKeyFromN(n);
  const privateKey = new paillier.PrivateKey(bigFromHex(s.lambda), bigFromHex(s.mu), publicKey, bigFromHex(s.p), bigFromHex(s.q));
  return withMac({ publicKey, privateKey }, s.mac);
}

export async function newMacKeyHex() {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

export async function withMac(keys, macKeyHex) {
  const macKey = await crypto.subtle.importKey('raw', fromHex(macKeyHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return { ...keys, macKey, macKeyHex };
}

// ------------------------------------------------------------------ integrity
export async function tagFor(macKey, username, day, cHex) {
  return toHex(await crypto.subtle.sign('HMAC', macKey, te.encode(`${username}|${day}|${cHex}`)));
}

function ctEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function verifyTag(macKey, username, entry) {
  return ctEqual(await tagFor(macKey, username, entry.day, entry.ciphertext), entry.tag);
}

/**
 * "Trust but verify" the untrusted server's homomorphic computation:
 *  1. every input ciphertext carries a valid HMAC tag (no forged / swapped entries),
 *  2. E(total) really equals the product of those ciphertexts mod n^2,
 *  3. E(distance) = E(total)^762 and E(kcal) = E(total)^4.
 */
export async function verifySummary(keys, username, s) {
  const t0 = performance.now();
  const pk = keys.publicKey;
  const badTags = [];
  for (const e of s.entries) if (!(await verifyTag(keys.macKey, username, e))) badTags.push(e.day);
  const product = s.entries.length ? pk.addition(...s.entries.map((e) => bigFromHex(e.ciphertext))) : 1n;
  const total = bigFromHex(s.enc_total);
  const sumOk = product === total;
  const scalarOk = pk.multiply(total, BigInt(s.constants.stride_mm)) === bigFromHex(s.enc_distance_mm)
    && pk.multiply(total, BigInt(s.constants.kcal_x100_per_step)) === bigFromHex(s.enc_kcal_x100);
  return { ok: badTags.length === 0 && sumOk && scalarOk, badTags, sumOk, scalarOk, ms: performance.now() - t0 };
}

export { paillier };

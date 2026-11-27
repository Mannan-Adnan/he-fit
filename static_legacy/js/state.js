// Shared in-memory session state. Private keys exist ONLY here (never in storage
// unencrypted) and are dropped on sign-out or page reload.
export const state = {
  user: null,      // server profile { username, public_n, key_bits, key_version, tamper_mode }
  keys: null,      // { publicKey, privateKey, macKey, macKeyHex }
  password: null,  // kept in memory only to reseal the vault after key rotation
  weekStart: null, // Date (Monday, local)
  days: [],        // [{ iso, value, ciphertext, tag, status }]
};

export function mondayOf(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const wd = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - wd);
  return x;
}

export function iso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

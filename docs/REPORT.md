# HE-Fit: Privacy-Preserving Fitness Analytics with Paillier Homomorphic Encryption

**CS-3002 Information Security: Term Project Technical Report**
Topic 1: Homomorphic Encryption for Secure Data Processing

FAST-NUCES Islamabad · Section CY-A
Team: Mannan Bin Adnan (24i2004), Sannan Khan (24i2084), Masab (24i2106)
Repository: https://github.com/Mannan-Adnan/he-fit | Live deployment: https://he-fit.vercel.app

---

## 1. Introduction

Fitness trackers upload intimate behavioural data, such as when you move, how much and how regularly, to cloud services that users must trust completely. Our goal is to keep the convenience of server-side analytics without that trust.

**HE-Fit** lets a user upload *encrypted* daily step counts. The cloud server then computes the **weekly total, daily average, distance and calories** directly on the ciphertexts. The server never sees a plaintext value and never holds a decryption key. Only the user's browser can decrypt the results.

**Objectives (from the topic guide):** perform computation on ciphertexts without prior decryption, in a realistic fitness-tracker scenario.

**Additional goals we set ourselves:**
- Detect a *malicious* (not just curious) server.
- Manage the full key lifecycle in the browser.
- Demonstrate attacks and their mitigations empirically.
- Quantify the security/usability trade-off.

## 2. Cryptographic background: the Paillier cryptosystem

| Step | Definition |
|---|---|
| KeyGen | Random primes p, q of equal length; n = pq; g = n + 1; λ = φ(n) = (p−1)(q−1); μ = λ⁻¹ mod n. **pk = n**, **sk = (λ, μ)** |
| Encrypt | m ∈ Z_n, random r ∈ Z*_n: **c = gᵐ · rⁿ mod n²** |
| Decrypt | **m = L(c^λ mod n²) · μ mod n**, with L(x) = (x − 1)/n |
| Add | E(m₁) · E(m₂) mod n² = E(m₁ + m₂) |
| Scalar | E(m)ᵏ mod n² = E(k · m) |
| Plain add | E(m) · gᵏ mod n² = E(m + k) |

- **Security:** Paillier is IND-CPA secure under the Decisional Composite Residuosity Assumption (DCRA). Because the scheme is *additively homomorphic* it is **malleable**, so it cannot be IND-CCA2 secure. This drives our integrity design (§7).
- **Why Paillier and not BFV?** The topic allowed either. Our workload is purely additive (sums, plus multiplication by public constants), which Paillier handles exactly over the integers with no noise budget, no parameter tuning and no approximation. BFV would add batching and ciphertext-ciphertext multiplication that we don't need. The decisive point is that there is no maintained BFV implementation that runs in the browser. With BFV, either the private key would have to sit on a server, or users would need a native client. Paillier has peer-reviewed implementations in both JavaScript and Python, so we could keep *all* secret-key operations in the browser.

## 3. System architecture

```
┌─────────────── TRUSTED: user's browser ────────────────┐   ┌──────── UNTRUSTED: cloud ────────┐
│ React 19 SPA (Vite build, served from /static)         │   │ FastAPI (uvicorn)                │
│  ├─ lib/crypto.js  paillier-bigint 3.4.3 (keygen/enc)  │   │  ├─ main.py   REST, auth, CSP    │
│  │             Web Crypto: PBKDF2, AES-GCM, HMAC       │   │  ├─ he.py     phe 1.5.0 (pk only)│
│  ├─ App.jsx + pages/  dashboard, server view, keys     │   │  ├─ security.py scrypt, sessions │
│  ├─ pages/AttackLab.jsx adversary simulations          │   │  └─ db.py     SQLite             │
│  ├─ pages/Performance.jsx benchmark                    │   │                                  │
│  └─ localStorage: AES-GCM sealed key vault             │   │ users | sessions | steps         │
└────────────────────────────────────────────────────────┘   └──────────────────────────────────┘
                 ▲   HTTPS (TLS by hosting platform), JSON REST   ▲
```

**Separation of concerns:**
- The client interface owns all secrets.
- The backend services only validate, store and compute on public data.
- The adversary-simulation module (`/api/demo/tamper` plus `pages/AttackLab.jsx`) is isolated and scoped per account, so a demo never affects other users.

**Database schema:**
- `users(username, auth_salt, auth_hash, public_n, key_bits, key_version, tamper_mode)`
- `sessions(token_hash, user_id, expires_at)`
- `steps(user_id, day, ciphertext, tag)`

No column ever holds a step count or private-key material.

## 4. Protocol workflows

### 4.1 Registration (key generation and distribution)
```
Browser                                                     Server
  (p,q,λ,μ,n) ← Paillier.KeyGen(2048, g=n+1)
  K_mac ← 256 random bits
  A ← PBKDF2-SHA256(pw, "hefit/auth/v1/"+user, 310k)
  V ← PBKDF2-SHA256(pw, salt_rand, 310k)
  vault ← AES-256-GCM_V(λ,μ,p,q,n,K_mac; AAD=user)  → localStorage
  ───── POST /api/register {user, A, n, bits} ──────────►  check 1024 ≤ |n| ≤ 4096, n odd
                                                            store scrypt(A, salt), n
  ◄──────────────────── {session token} ──────────────────
```

### 4.2 Upload (plaintext → ciphertext)
```
  m ∈ [0, 100000]   (client-side range check)
  c ← (1+n)^m · r^n mod n²     r ←$ Z*_n (crypto.getRandomValues)
  t ← HMAC-SHA256_Kmac(user | day | hex(c))
  ───── PUT /api/steps/{day} {c (fixed-width hex), t} ──►  check 0<c<n², gcd(c,n)=1, width
                                                            upsert row
```

### 4.3 Weekly analytics (ciphertext → ciphertext → plaintext)
```
  ───── GET /api/summary?week_start=D ──────────────────►  C_tot  = Π cᵢ mod n²
                                                            C_dist = C_tot^762 mod n²
                                                            C_kcal = C_tot^4   mod n²
  ◄──── {C_tot, C_dist, C_kcal, entries[(day,cᵢ,tᵢ)]} ─────  (0 decryptions)
  verify every tᵢ; check Π cᵢ == C_tot; C_tot^762 == C_dist; C_tot^4 == C_kcal
  if any check fails → reject, do not decrypt
  total = D(C_tot); avg = total/7; km = D(C_dist)/10⁶; kcal = D(C_kcal)/100
```
Paillier cannot divide, so the average is formed after decryption. The divisor (7 days) is public. Distance and calories use integer fixed-point constants so that they remain plaintext-scalar multiplications.

### 4.4 Sign-in on a device
1. The browser derives A, unlocks the vault with V and calls `/api/login`.
2. **Public-key pinning:** if the server's stored `n` differs from the vault's `n`, the client aborts. Otherwise a malicious server could substitute its own key and receive future data encrypted to itself.
3. On a new device the user imports the encrypted vault file. It is useless without the password.

### 4.5 Key rotation and revocation
1. The browser downloads all ciphertexts, verifies their tags and decrypts them with the old key.
2. It generates a new key pair and a new MAC key, re-encrypts everything and re-tags it.
3. `POST /api/rotate-key` replaces the public key and all rows in a single SQL transaction, and increments `key_version`.
4. The old key is overwritten in the vault, which revokes it. Account deletion removes every server row (`ON DELETE CASCADE`) and the local vault.

## 5. Library choices

| Need | Library | Rationale |
|---|---|---|
| Paillier (browser) | `paillier-bigint` 3.4.3 (MIT), vendored | Native BigInt, CSPRNG via `crypto.getRandomValues`, prime generation in Web Workers, supports the `g = n+1` variant |
| Paillier (server) | `phe` python-paillier 1.5.0 (CSIRO Data61) | Widely used and audited; `EncryptedNumber` gives homomorphic add and scalar multiply with the public key only |
| KDF / AEAD / MAC | Web Crypto API | Browser-native, constant-time implementations; no JS crypto code of our own |
| Password storage | `hashlib.scrypt` (OpenSSL) | Memory-hard; layered on the client-side PBKDF2 |
| Tokens | `secrets.token_urlsafe(32)` | 256-bit CSPRNG; only SHA-256(token) is stored |
| User interface | React 19, Vite, Framer Motion | Not security code. Vite bundles everything into same-origin files under `static/`, so the strict CSP still holds; fonts are self-hosted |

We wrote **no cryptographic primitives**. The only hand-written modular arithmetic is in the *attack simulations* (the deterministic-encryption dictionary attack), where re-implementing the attacker is the point.

**Interoperability:** both libraries use g = n + 1, so a ciphertext produced in JavaScript is a valid `phe.EncryptedNumber(pk, c, exponent=0)` in Python. Ciphertexts travel as zero-padded hex of fixed width (2·⌈|n²|/8⌉ characters), so their length never depends on the value. The browser↔server interop was checked end to end: a 7-day upload totalling 50,086 steps decrypted to exactly 50,086 / 38.17 km / 2,003 kcal.

## 6. Key lifecycle summary

| Phase | Mechanism |
|---|---|
| Generation | Browser, `paillier-bigint.generateRandomKeys(bits, true)`; HMAC key = 32 random bytes |
| Distribution | Only n is uploaded; the server rejects \|n\| < 1024 or even n |
| Storage | AES-256-GCM vault, key from PBKDF2-SHA256 (310,000 iterations, random 128-bit salt), username bound as AAD; plaintext keys exist only in JS memory for the session |
| Backup | Download of the sealed vault (JSON); restore by import plus password |
| Rotation / revocation | §4.5; the server-side `key_version` counter is shown in the UI |
| Destruction | Sign-out drops keys from memory; *Delete account* wipes server rows and the local vault |

## 7. Threat model

**Assets:** daily step counts (and the derived behaviour patterns), the private key, account credentials.

**Trust boundaries:** the user's browser and device are trusted. The network, the server process, its database, logs and administrators are untrusted.

| # | Adversary | Capabilities | Guarantee | Mechanism |
|---|---|---|---|---|
| A1 | **Honest-but-curious server** (primary model) | Follows the protocol; reads all storage, memory and logs | Learns nothing about step values | IND-CPA Paillier, fresh r, fixed-width ciphertexts, optional E(0) padding |
| A2 | **Malicious server** | Alters stored ciphertexts or results, replays or swaps entries, substitutes the public key | Tampering is **detected**; the client refuses to decrypt | Per-entry HMAC bound to (user, day, c); product recomputation; scalar re-check; public-key pinning |
| A3 | **Database thief** | Offline copy of the DB | No step values; no reusable credentials | Ciphertexts only; scrypt(PBKDF2(pw)) |
| A4 | **Network attacker** | Eavesdrop / MITM | Confidentiality and integrity in transit | TLS (platform), HSTS, CSP, `no-store` |
| A5 | **Online guesser** | Repeated logins, account enumeration | Throttled; no enumeration oracle | 5 fails / 5 min per (user, IP); dummy scrypt for unknown users |

**Out of scope:**
- A compromised client device or a malicious browser extension.
- The server *withholding* or *rolling back* entries to an older validly tagged ciphertext (availability and freshness).
- Traffic analysis of upload timing.
- Side channels in third-party BigInt arithmetic (JavaScript BigInt is not constant-time; this is acceptable because the private key never leaves a device controlled by the user).

## 8. Attack surface map

| Surface | Potential issue | Status |
|---|---|---|
| `PUT /api/steps` | Malformed or out-of-group ciphertexts; DoS through huge integers | Strict width/hex/range/gcd validation in `he.decode_ciphertext` |
| `GET /api/summary` | Server forges results | Detected client-side (§9.2) |
| Plaintext domain | Small domain enables dictionary attacks | Randomised encryption (§9.1) |
| Range of m | A malicious *client* could upload m > 100,000 or m ≡ −k mod n | Only affects the uploader's own analytics; would need ZK range proofs to prevent (future work) |
| Metadata | Which days have entries, upload times | E(0) padding ("Hide inactive days") for presence; timing not addressed |
| `/api/login` | Brute force, user enumeration, timing | Rate limiter; dummy-hash path; `hmac.compare_digest` |
| Session tokens | Theft or DB leak | 256-bit random; stored hashed; 8 h expiry; `sessionStorage` only |
| Frontend | XSS would expose keys in memory | CSP `script-src 'self'` (no inline or third-party scripts; same-origin Vite bundle, library vendored); React JSX escapes all rendered data and `dangerouslySetInnerHTML` is never used |
| Key vault | Offline password cracking of a stolen backup | PBKDF2 310k + AES-GCM; strength still depends on password (min 10 chars) |
| Weak keys | Server accepts small n | Rejects < 1024 bits; UI labels 1024 as "NOT secure" |

## 9. Simulated attacks and countermeasures (Attack Lab)

All results below were measured live in the app (2048-bit key unless stated).

### 9.1 Dictionary attack on a small plaintext space
Step counts lie in roughly [0, 30,000], so an attacker holding the public key can encrypt every candidate and compare.

| Variant | Result |
|---|---|
| Deterministic Paillier (r = 1) | **Broken** after 8,424 guesses (~0.1 s) for secret 8,423. Worse, with r = 1, c = 1 + m·n, so m = (c−1)/n directly. |
| Randomised Paillier | **No match** in 30,001 guesses. Re-encrypting the *correct* m 20 times never matched either, because the attacker would also need r out of about 2²⁰⁴⁸ values. |

**Countermeasure:** fresh CSPRNG randomness per encryption (IND-CPA). The test suite asserts that 7 encryptions of the same value give 7 distinct ciphertexts.

### 9.2 Malicious server (malleability)
The *tamper* switch makes the server misbehave for the demo account only.

| Mode | Server action | Blind decryption | With verification |
|---|---|---|---|
| Inflate total | C_tot ← C_tot · g⁵⁰⁰⁰ (and re-derives distance and kcal consistently) | Shows 55,086 instead of 50,086. **Fooled** | Π cᵢ ≠ C_tot → **rejected** |
| Forge entry | Replaces one stored cᵢ by a fresh E(25,000) and aggregates consistently | Wrong total. **Fooled** | HMAC invalid on that day → **rejected** |
| Honest | — | Correct | All checks pass (≈1 ms) |

**Countermeasures:** HMAC-SHA256 tags with a key the server never sees, recomputation of the product, and consistency checks on the scalar products.

*Trade-off:* recomputation costs k modular multiplications (microseconds) on the client. That is much cheaper than decryption, but it means the client needs the input ciphertexts. At large scale one would switch to verifiable computation or sampling.

### 9.3 Malleability demonstration
For c = E(1200), the browser computes c·g⁸⁰⁰ and c³ *without decrypting*. They decrypt to 2000 and 3600. This shows why integrity has to be added on top of Paillier.

### 9.4 Online password guessing and account enumeration
- Wrong guesses took **123.6 ms** for an existing user and **119.7 ms** for a non-existent one, because both paths run scrypt. Timing therefore does not reveal which accounts exist.
- The 6th and 7th failures returned **HTTP 429** in about 6 ms (blocked before any hashing).

### 9.5 Metadata leakage
The Server's View tab shows that the server learns which days have data. *Hide inactive days* uploads E(0) for every empty past day. The ciphertexts are indistinguishable from real ones, so weekly sums are unaffected and activity presence is hidden.

## 10. Security vs. usability

Measured in the in-app benchmark (median of three runs, Microsoft Edge on a developer laptop; the timings vary between runs and machines, and key generation is especially variable):

| Key size | Security ≈ | Encrypt | Decrypt | Hom. add | Scalar × | Ciphertext | Week upload |
|---|---|---|---|---|---|---|---|
| 1024-bit | 80-bit (deprecated) | 4.7 ms | 3.8 ms | 5 µs | 70 µs | 256 B | 4.2 KB |
| 2048-bit | 112-bit | 45 ms | 26 ms | 17 µs | 200 µs | 512 B | 7.7 KB |
| 3072-bit | 128-bit | 132 ms | 95 ms | 30 µs | 490 µs | 768 B | 11.2 KB |

**Observations:**
- **Encryption and decryption** are modular exponentiations. Going from 1024 to 2048 bits makes them about **9.6× slower** (cubic growth predicts 8×), and 3072 bits is another 2.9× slower. At 2048 bits a full week encrypts in about 0.3 s, which users barely notice. Key generation is the slowest and least predictable step because it searches for random primes: a 2048-bit key took 0.4–2.5 s in our runs.
- **Homomorphic addition** is a single multiplication mod n² and costs microseconds. The server aggregated 7 entries in about 1.5 ms. Server-side cost is negligible; the cost sits on the client.
- **Bandwidth:** a step count needs about 3 bytes in plaintext, but a 2048-bit ciphertext is 512 bytes (1 KB as hex). That is a **~300× expansion**.
- **Our choice:** 2048-bit by default. 1024-bit is offered only for demos and is labelled as insecure.

## 11. Implementation hurdles

1. **Variant mismatch:** `paillier-bigint` defaults to a *random* g, while `phe` hard-codes g = n + 1. Ciphertexts were mutually unusable until we forced the "simple variant" (`generateRandomKeys(bits, true)`).
2. **Length side channel:** raw hex ciphertexts varied in length with leading zeros. We fixed this by zero-padding to the width of n² on both sides and rejecting any other width.
3. **Averages under additive HE:** Paillier can't divide. We return E(total) and divide after decryption, and use integer fixed-point constants (762 mm per step, 4 hundredths of a kcal) for scalar products.
4. **Integrity was not free:** our first version trusted the server's result. The malleability demo showed this was unsafe, which led to the HMAC-plus-recomputation design.
5. **CSP versus a CDN library:** loading the library from a CDN would have needed a relaxed `script-src` and gives no SRI on ES-module imports. We vendored the audited bundle instead. Prime generation uses blob Web Workers, which required `worker-src blob:`.
6. **Future dates:** the server rejects days more than one day ahead (clock skew allowance), and the UI disables future inputs.
7. **Moving to React without weakening the CSP:** we first wrote the UI in plain ES modules, then rewrote it in React 19 + Vite for a more interactive experience. `lib/crypto.js` and the vendored paillier-bigint bundle were carried over unchanged. By default Vite inlines small assets such as fonts as `data:` URLs, which `default-src 'self'` blocks, so we set `assetsInlineLimit: 0` and self-host the fonts. The build is written straight into `static/` with base `/static/`, so FastAPI serves it with no backend or deployment change, and Node.js is only needed to rebuild the UI.

## 12. Limitations and future work

- **Cross-user statistics** (for example a community average) would need threshold Paillier or MPC, because each user has their own key.
- **Range proofs** (for example Bulletproofs) would stop a client from submitting m ∉ [0, 100,000].
- **Freshness:** add a signed per-user counter or Merkle root so that the server can't roll back to older valid ciphertexts.
- **Persistent storage** on the free hosting tier; a Postgres backend.
- **WebAuthn / passkeys** instead of passwords for the auth key.

## 13. References

1. P. Paillier, "Public-Key Cryptosystems Based on Composite Degree Residuosity Classes," *EUROCRYPT '99*, LNCS 1592, pp. 223–238.
2. CSIRO Data61, *python-paillier* (`phe`), https://github.com/data61/python-paillier
3. J. Hernández-Serrano, *paillier-bigint*, https://github.com/juanelas/paillier-bigint
4. NIST SP 800-57 Part 1 Rev. 5, *Recommendation for Key Management*, 2020.
5. NIST SP 800-132, *Recommendation for Password-Based Key Derivation*, 2010; OWASP Password Storage Cheat Sheet.
6. C. Percival, S. Josefsson, RFC 7914, *The scrypt Password-Based Key Derivation Function*, 2016.
7. W3C, *Web Cryptography API*, https://www.w3.org/TR/WebCryptoAPI/

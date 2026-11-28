# HE-Fit: Homomorphic Encryption for Secure Fitness Analytics

**CS-3002 Information Security, Term Project, Topic 1: Homomorphic Encryption for Secure Data Processing**

HE-Fit is a fitness-tracker web app. Users upload **Paillier-encrypted** daily step counts to a cloud server. The server computes each user's **weekly total, daily average, distance and calories directly on the ciphertexts**. It never sees a single step count and never holds a private key.

- Live demo: **https://he-fit.vercel.app**
- Source: https://github.com/Mannan-Adnan/he-fit
- Technical report: [`docs/REPORT.md`](docs/REPORT.md) (PDF: `docs/HE-Fit_Report.pdf`)

---

## Features

| Area | What it does |
|---|---|
| **Client-side keys** | The Paillier key pair (2048-bit by default) is generated in the browser. Only the modulus *n* is uploaded. |
| **Encrypted upload** | Each day's steps become `c = (1+n)^m · r^n mod n²` with fresh randomness, plus an HMAC-SHA256 tag. |
| **Homomorphic analytics** | The server computes `Π cᵢ mod n²` = E(Σ steps), then `E(total)^762` (distance in mm) and `E(total)^4` (kcal × 100). |
| **Verify, then decrypt** | The browser checks every tag, recomputes the product, and only then decrypts. |
| **Server's View** | Shows exactly what the database holds for your account: no plaintext and no private key. |
| **Attack Lab** | Live demos: dictionary attack (deterministic vs randomised encryption), malicious server (inflate / forge), malleability, online password guessing with rate limiting and timing-uniform login. |
| **Performance** | In-browser benchmark of 1024 / 2048 / 3072-bit keys: keygen, encrypt, decrypt, homomorphic add, bandwidth. |
| **Key lifecycle** | AES-256-GCM key vault (PBKDF2 310k), encrypted backup and import, key rotation with re-encryption, account deletion. |
| **Onboarding** | Guided 7-step walkthrough and tooltips on every crypto concept. |

## Architecture

```
 Browser (trusted)                                    Server (untrusted, FastAPI + SQLite)
 ───────────────────────────────────────              ──────────────────────────────────────
 paillier-bigint  ── keygen (p,q,λ,μ stay here)
 Web Crypto       ── PBKDF2 → auth key ─────────────► scrypt(auth key) stored
                  ── PBKDF2 → AES-GCM vault (localStorage)
 steps m ─► E(m), HMAC ── PUT /api/steps/{day} ─────► steps(day, ciphertext, tag)
                         GET /api/summary ──────────► python-paillier (phe):
 verify tags + Π cᵢ  ◄── E(Σ), E(Σ·762), E(Σ·4) ───── Π cᵢ mod n², c^762, c^4  (no decryption)
 decrypt with λ, μ  ─► total, avg, km, kcal
```

| Layer | Tech |
|---|---|
| Frontend | React 19 + Vite + Framer Motion, built into `static/`; strict CSP (`script-src 'self'`) |
| Client crypto | [`paillier-bigint`](https://github.com/juanelas/paillier-bigint) 3.4.3 (vendored), Web Crypto API |
| Backend | Python 3.13, FastAPI, [`phe` python-paillier](https://github.com/data61/python-paillier) 1.5.0 |
| Storage | SQLite (`data/hefit.sqlite3`, path configurable via `HEFIT_DB`) |

### REST API (OpenAPI docs at `/api/docs`)

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/register` | username, PBKDF2 auth key, Paillier public modulus |
| POST | `/api/login` / `/api/logout` | bearer session token (8 h) |
| PUT / DELETE | `/api/steps/{day}` | store / remove one encrypted day |
| GET | `/api/steps?start&end` | list ciphertexts |
| GET | `/api/summary?week_start` | homomorphic weekly aggregate |
| GET | `/api/server-view` | everything the server knows about you |
| POST | `/api/rotate-key` | atomic key rotation with re-encrypted data |
| POST | `/api/demo/tamper` | Attack Lab: make the server malicious **for your account only** |
| DELETE | `/api/account` | delete account and all ciphertexts |

## Run locally

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\pip install -r requirements-dev.txt
.\.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

Open http://localhost:8000, create an account (choose 1024-bit for a fast demo) and follow the tour.

### Frontend (React)

The UI is a React + Vite app in `frontend/`. Its production build is written to `static/`, which FastAPI serves, so
running the backend is enough to use the app. Rebuild after changing anything in `frontend/src`:

```powershell
cd frontend
npm install
npm run build      # writes ../static
npm run dev        # optional: hot-reload dev server on :5173, proxies /api to :8000
```

On macOS or Linux, use `python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt`.

### Tests

```powershell
.\.venv\Scripts\python -m pytest -q
```

The tests use a python-paillier key pair as the "client". They check correct homomorphic totals, that no plaintext is stored, that ciphertexts are randomised and fixed-width, that malformed ciphertexts are rejected, that both tamper modes are detected, key rotation, auth and rate limiting, weak-key rejection, and security headers.

## Deploy (Vercel, free)

Live at **https://he-fit.vercel.app**. To redeploy from this folder:

```bash
npx vercel login
npx vercel --prod
```

Or import the repo at [vercel.com/new](https://vercel.com/new) with default settings. `vercel.json` makes `app/main.py` the FastAPI entry point and routes every request to it, so one function serves both the API and the built React app.

Vercel functions can only write to `/tmp`, so when the `VERCEL` environment variable is set the SQLite database lives there and resets when the function goes idle or the site is redeployed. Create a fresh account just before a demo.

## Deploy (Render, alternative)

1. Push this repo to GitHub.
2. On Render choose **New → Blueprint** and select the repo. `render.yaml` configures everything, including the health check at `/api/health`.
3. Put the public URL above and in the Topic Selection Sheet.

Railway and other Procfile-based hosts also work (`Procfile` included). TLS is terminated by the platform; the app sends HSTS when it is served over HTTPS.

> **Note:** Render's free tier has an ephemeral disk, so the SQLite database resets on redeploy or after idle spin-down. Accounts must be recreated after that (and the browser's local key vault for that username removed via the Keys tab or the browser's site data). For persistent storage, attach a disk and point `HEFIT_DB` at it.

## Demo script (≈ 5 min)

1. **Create account** (2048-bit) and point out that key generation happens in the browser.
2. **Dashboard:** *Fill demo data* → *Encrypt & upload*. Show the ciphertexts in the log.
3. **Compute on server:** walk through the 4-step pipeline (request, homomorphic compute, verify, decrypt).
4. **Server's View:** show that the database contains only hashes, *n* and ciphertexts. Then use *Hide inactive days* to show metadata padding.
5. **Attack Lab:**
   - ① deterministic encryption breaks in seconds; randomised Paillier holds.
   - ② switch to *Inflate total* → *Decrypt blindly* is fooled → *Decrypt with verification* catches it. Repeat with *Forge a day*.
   - ③ malleability.
   - ④ rate limiting and uniform login timing.
6. **Performance:** run the benchmark and discuss the 1024 vs 2048 vs 3072 trade-off.
7. **Keys:** download the encrypted backup, rotate the key, and show the key version increase.

## Project structure

```
app/            FastAPI backend
  main.py       routes, auth, security headers, tamper simulation
  he.py         server-side Paillier ops (phe): aggregate, validation
  security.py   scrypt, session tokens, rate limiter
  db.py         SQLite schema
frontend/       React + Vite + Framer Motion source
  src/lib/crypto.js       Paillier + Web Crypto (vault, HMAC, verification)
  src/lib/paillier-bigint paillier-bigint 3.4.3 browser bundle (MIT)
  src/pages/              Auth, Dashboard, Server's View, Attack Lab, Performance, Keys, How it works
  src/components/         aurora background, vault transition, tour, animated UI primitives
static/         built frontend (generated by `npm run build`, served by FastAPI)
static_legacy/  the previous vanilla-JS frontend, kept for reference
tests/          pytest end-to-end API tests
docs/           technical report
```

## Team

| Name | Roll no. | Responsibilities |
|---|---|---|
| Mannan Bin Adnan | 24i2004 | Backend API, homomorphic aggregation, database, automated tests, deployment |
| Sannan Khan | 24i2084 | Browser cryptography, key vault, result verification, key rotation, technical report |
| Masab | 24i2106 | React frontend and guided tour, Attack Lab and benchmark UI, presentation |

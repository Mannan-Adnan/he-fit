"""HE-Fit API server.

Trust model: the server is an *untrusted cloud*. It stores and computes on
Paillier ciphertexts but never sees a plaintext step count or a private key.
"""
from __future__ import annotations

import datetime as dt
import os
import re
import sqlite3
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from . import db, he, security

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
USERNAME_RE = re.compile(r"^[A-Za-z0-9_]{3,32}$")
HEX64_RE = re.compile(r"^[0-9a-f]{64}$")
TAMPER_MODES = ("off", "inflate_total", "forge_entry")

@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init_db()
    yield


app = FastAPI(title="HE-Fit", version="1.0.0", docs_url="/api/docs", redoc_url=None,
              openapi_url="/api/openapi.json", lifespan=lifespan)
if os.environ.get("VERCEL"):
    db.init_db()  # serverless runtimes may not run the lifespan hook
login_limiter = security.LoginRateLimiter()

# A fixed dummy record so that logins for unknown usernames cost the same
# scrypt work as real ones (prevents user enumeration via timing).
_DUMMY_SALT, _DUMMY_HASH = security.hash_auth_key("00" * 32)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self'; worker-src 'self' blob:; "
        "style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; "
        "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(he.CiphertextError)
async def _ct_error(_: Request, exc: he.CiphertextError):
    return JSONResponse(status_code=422, content={"detail": str(exc)})


# ---------------------------------------------------------------- models
class RegisterIn(BaseModel):
    username: str
    auth_key: str = Field(description="hex PBKDF2(password) computed in the browser")
    public_n: str = Field(description="Paillier modulus n, hex")
    key_bits: int

    @field_validator("username")
    @classmethod
    def _u(cls, v: str) -> str:
        if not USERNAME_RE.match(v):
            raise ValueError("username must be 3-32 chars of letters, digits or _")
        return v.lower()

    @field_validator("auth_key")
    @classmethod
    def _a(cls, v: str) -> str:
        if not HEX64_RE.match(v):
            raise ValueError("auth_key must be 32 bytes hex")
        return v


class LoginIn(BaseModel):
    username: str
    auth_key: str

    @field_validator("username")
    @classmethod
    def _u(cls, v: str) -> str:
        return v.lower()


class StepIn(BaseModel):
    ciphertext: str
    tag: str

    @field_validator("tag")
    @classmethod
    def _t(cls, v: str) -> str:
        if not HEX64_RE.match(v):
            raise ValueError("tag must be HMAC-SHA256 hex")
        return v


class EntryIn(StepIn):
    day: dt.date


class RotateIn(BaseModel):
    public_n: str
    key_bits: int
    entries: list[EntryIn] = Field(max_length=5000)


class TamperIn(BaseModel):
    mode: Literal["off", "inflate_total", "forge_entry"]


# ---------------------------------------------------------------- auth
def current_user(authorization: str = Header(default="")) -> sqlite3.Row:
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "missing bearer token")
    with db.connect() as conn:
        row = conn.execute(
            "SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?",
            (security.token_digest(token),),
        ).fetchone()
    if row is None or row["expires_at"] < time.time():
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "session expired or invalid")
    return row


def _check_day(day: dt.date) -> str:
    today = dt.date.today()
    if day > today + dt.timedelta(days=1) or day < today - dt.timedelta(days=3650):
        raise HTTPException(422, "day out of range")
    return day.isoformat()


def _issue_session(conn: sqlite3.Connection, user_id: int) -> str:
    token, digest = security.new_session_token()
    conn.execute("DELETE FROM sessions WHERE expires_at < ?", (time.time(),))
    conn.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
        (digest, user_id, security.session_expiry()),
    )
    return token


def _user_public(row: sqlite3.Row) -> dict:
    return {
        "username": row["username"],
        "public_n": row["public_n"],
        "key_bits": row["key_bits"],
        "key_version": row["key_version"],
        "tamper_mode": row["tamper_mode"],
    }


@app.post("/api/register", status_code=201)
def register(body: RegisterIn):
    pub = he.parse_public_key(body.public_n)
    if pub.n.bit_length() != body.key_bits:
        raise HTTPException(422, "key_bits does not match modulus")
    salt, digest = security.hash_auth_key(body.auth_key)
    try:
        with db.connect() as conn:
            cur = conn.execute(
                "INSERT INTO users (username, auth_salt, auth_hash, public_n, key_bits) VALUES (?, ?, ?, ?, ?)",
                (body.username, salt, digest, format(pub.n, "x"), body.key_bits),
            )
            token = _issue_session(conn, cur.lastrowid)
            row = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
    except sqlite3.IntegrityError:
        raise HTTPException(409, "username already taken")
    return {"token": token, "user": _user_public(row)}


@app.post("/api/login")
def login(body: LoginIn, request: Request):
    limiter_key = f"{body.username}|{request.client.host if request.client else '?'}"
    if login_limiter.blocked(limiter_key):
        raise HTTPException(429, "too many failed attempts, try again in a few minutes")
    if not HEX64_RE.match(body.auth_key):
        raise HTTPException(422, "malformed auth key")
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM users WHERE username = ?", (body.username,)).fetchone()
        salt, expected = (row["auth_salt"], row["auth_hash"]) if row else (_DUMMY_SALT, _DUMMY_HASH)
        ok = security.verify_auth_key(body.auth_key, salt, expected) and row is not None
        if not ok:
            login_limiter.fail(limiter_key)
            raise HTTPException(401, "invalid username or password")
        login_limiter.reset(limiter_key)
        token = _issue_session(conn, row["id"])
    return {"token": token, "user": _user_public(row)}


@app.post("/api/logout", status_code=204)
def logout(authorization: str = Header(default=""), user=Depends(current_user)):
    token = authorization.partition(" ")[2]
    with db.connect() as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (security.token_digest(token),))


@app.get("/api/me")
def me(user=Depends(current_user)):
    return _user_public(user)


@app.delete("/api/account", status_code=204)
def delete_account(user=Depends(current_user)):
    with db.connect() as conn:
        conn.execute("DELETE FROM users WHERE id = ?", (user["id"],))


# ---------------------------------------------------------------- encrypted data
@app.put("/api/steps/{day}")
def put_step(day: dt.date, body: StepIn, user=Depends(current_user)):
    iso = _check_day(day)
    pub = he.parse_public_key(user["public_n"])
    he.decode_ciphertext(body.ciphertext, pub)  # structural validation only
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO steps (user_id, day, ciphertext, tag) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(user_id, day) DO UPDATE SET ciphertext = excluded.ciphertext, "
            "tag = excluded.tag, updated_at = datetime('now')",
            (user["id"], iso, body.ciphertext, body.tag),
        )
    return {"day": iso, "stored": True}


@app.delete("/api/steps/{day}", status_code=204)
def delete_step(day: dt.date, user=Depends(current_user)):
    with db.connect() as conn:
        conn.execute("DELETE FROM steps WHERE user_id = ? AND day = ?", (user["id"], day.isoformat()))


@app.get("/api/steps")
def list_steps(start: dt.date | None = None, end: dt.date | None = None, user=Depends(current_user)):
    q = "SELECT day, ciphertext, tag, updated_at FROM steps WHERE user_id = ?"
    args: list = [user["id"]]
    if start:
        q += " AND day >= ?"
        args.append(start.isoformat())
    if end:
        q += " AND day <= ?"
        args.append(end.isoformat())
    with db.connect() as conn:
        rows = conn.execute(q + " ORDER BY day", args).fetchall()
    return {"entries": [dict(r) for r in rows]}


@app.get("/api/summary")
def weekly_summary(week_start: dt.date, user=Depends(current_user)):
    """Weekly total / distance / calories computed homomorphically."""
    pub = he.parse_public_key(user["public_n"])
    week_end = week_start + dt.timedelta(days=6)
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT day, ciphertext, tag FROM steps WHERE user_id = ? AND day BETWEEN ? AND ? ORDER BY day",
            (user["id"], week_start.isoformat(), week_end.isoformat()),
        ).fetchall()
    entries = [dict(r) for r in rows]

    # ---- DEMO ONLY: simulate a compromised / malicious cloud provider ----
    mode = user["tamper_mode"]
    if mode == "forge_entry" and entries:
        # Swap a stored value for E(25000). Paillier is malleable and the
        # server has pk, so this ciphertext is perfectly well-formed.
        entries[0] = {**entries[0], "ciphertext": he.fresh_encryption(25_000, pub)}

    result = he.aggregate(pub, [e["ciphertext"] for e in entries])

    if mode == "inflate_total" and entries:
        # Add 5,000 phantom steps to the encrypted result only.
        inflated = he.malicious_add(result["enc_total"], pub, 5_000)
        enc = he.decode_ciphertext(inflated, pub)
        result["enc_total"] = inflated
        result["enc_distance_mm"] = he.encode_ciphertext((enc * he.STRIDE_MM).ciphertext(False), pub)
        result["enc_kcal_x100"] = he.encode_ciphertext((enc * he.KCAL_X100_PER_STEP).ciphertext(False), pub)

    return {
        "week_start": week_start.isoformat(),
        "week_end": week_end.isoformat(),
        "days_in_week": 7,
        "count": len(entries),
        "entries": entries,
        "constants": {"stride_mm": he.STRIDE_MM, "kcal_x100_per_step": he.KCAL_X100_PER_STEP},
        **result,
    }


@app.get("/api/server-view")
def server_view(user=Depends(current_user)):
    """Everything the server has about this user - i.e. what a curious admin or
    a database thief would see."""
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT day, ciphertext, tag, updated_at FROM steps WHERE user_id = ? ORDER BY day", (user["id"],)
        ).fetchall()
    return {
        "user_record": {
            "username": user["username"],
            "auth_hash_scrypt": user["auth_hash"].hex(),
            "auth_salt": user["auth_salt"].hex(),
            "public_n": user["public_n"],
            "key_bits": user["key_bits"],
            "key_version": user["key_version"],
            "created_at": user["created_at"],
        },
        "steps_table": [dict(r) for r in rows],
        "private_key_present": False,
    }


@app.post("/api/rotate-key")
def rotate_key(body: RotateIn, user=Depends(current_user)):
    """Key rotation / revocation: the browser decrypts with the old key,
    re-encrypts under a fresh key, and atomically replaces everything."""
    pub = he.parse_public_key(body.public_n)
    if pub.n.bit_length() != body.key_bits:
        raise HTTPException(422, "key_bits does not match modulus")
    days = set()
    for e in body.entries:
        _check_day(e.day)
        he.decode_ciphertext(e.ciphertext, pub)
        days.add(e.day)
    if len(days) != len(body.entries):
        raise HTTPException(422, "duplicate day in rotation payload")
    with db.connect() as conn:
        conn.execute("DELETE FROM steps WHERE user_id = ?", (user["id"],))
        conn.executemany(
            "INSERT INTO steps (user_id, day, ciphertext, tag) VALUES (?, ?, ?, ?)",
            [(user["id"], e.day.isoformat(), e.ciphertext, e.tag) for e in body.entries],
        )
        conn.execute(
            "UPDATE users SET public_n = ?, key_bits = ?, key_version = key_version + 1 WHERE id = ?",
            (format(pub.n, "x"), body.key_bits, user["id"]),
        )
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
    return {"user": _user_public(row), "reencrypted": len(body.entries)}


@app.post("/api/demo/tamper")
def set_tamper(body: TamperIn, user=Depends(current_user)):
    """Attack-lab switch: make the server behave maliciously for YOUR account only."""
    with db.connect() as conn:
        conn.execute("UPDATE users SET tamper_mode = ? WHERE id = ?", (body.mode, user["id"]))
    return {"tamper_mode": body.mode}


@app.get("/api/health")
def health():
    return {"status": "ok", "time": time.time()}


# ---------------------------------------------------------------- frontend
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(STATIC_DIR / "index.html")


if __name__ == "__main__":  # pragma: no cover
    import uvicorn

    uvicorn.run("app.main:app", host="0.0.0.0", port=int(os.environ.get("PORT", 8000)))

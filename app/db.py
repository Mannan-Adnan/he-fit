"""SQLite persistence layer.

The server only ever stores:
  * usernames, a salted scrypt hash of a client-derived auth key,
  * the user's Paillier *public* key (modulus n),
  * per-day ciphertexts + client-computed HMAC tags.
No plaintext step count and no private key material ever reaches this module.
"""
from __future__ import annotations

import os
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path

# On Vercel the deployed bundle is read-only, so the database lives in /tmp (ephemeral).
_DEFAULT_DB = ("/tmp/hefit.sqlite3" if os.environ.get("VERCEL")
               else Path(__file__).resolve().parent.parent / "data" / "hefit.sqlite3")
DB_PATH = Path(os.environ.get("HEFIT_DB", _DEFAULT_DB))

_SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE,
    auth_salt     BLOB    NOT NULL,
    auth_hash     BLOB    NOT NULL,
    public_n      TEXT    NOT NULL,            -- Paillier modulus n (hex)
    key_bits      INTEGER NOT NULL,
    key_version   INTEGER NOT NULL DEFAULT 1,
    tamper_mode   TEXT    NOT NULL DEFAULT 'off', -- demo only: simulate a malicious server
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash    TEXT    PRIMARY KEY,         -- SHA-256 of the bearer token
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at    REAL    NOT NULL
);
CREATE TABLE IF NOT EXISTS steps (
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day           TEXT    NOT NULL,            -- ISO date YYYY-MM-DD
    ciphertext    TEXT    NOT NULL,            -- fixed-width hex of c in Z*_{n^2}
    tag           TEXT    NOT NULL,            -- client HMAC-SHA256 (hex)
    updated_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, day)
);
"""

_lock = threading.Lock()


def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with connect() as conn:
        conn.executescript(_SCHEMA)


@contextmanager
def connect():
    # One short-lived connection per request; a process-wide lock keeps
    # SQLite writes serialized under uvicorn's threadpool.
    with _lock:
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

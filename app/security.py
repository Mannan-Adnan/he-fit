"""Authentication helpers: password-derived auth keys, sessions, rate limiting."""
from __future__ import annotations

import hashlib
import hmac
import secrets
import threading
import time
from collections import defaultdict, deque

SESSION_TTL_SECONDS = 8 * 60 * 60

# scrypt parameters (RFC 7914 interactive-login profile).
_SCRYPT = dict(n=2**14, r=8, p=1, dklen=32)


def hash_auth_key(auth_key_hex: str, salt: bytes | None = None) -> tuple[bytes, bytes]:
    """The browser sends PBKDF2(password, 'auth'), never the password itself.
    We additionally scrypt it so a DB leak doesn't yield a replayable credential."""
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(bytes.fromhex(auth_key_hex), salt=salt, **_SCRYPT)
    return salt, digest


def verify_auth_key(auth_key_hex: str, salt: bytes, expected: bytes) -> bool:
    _, digest = hash_auth_key(auth_key_hex, salt)
    return hmac.compare_digest(digest, expected)  # constant-time comparison


def new_session_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)          # CSPRNG, 256 bits
    return token, token_digest(token)


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def session_expiry() -> float:
    return time.time() + SESSION_TTL_SECONDS


class LoginRateLimiter:
    """Sliding-window limiter: max `limit` failed logins per key per `window` seconds."""

    def __init__(self, limit: int = 5, window: float = 300.0):
        self.limit, self.window = limit, window
        self._fails: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def _prune(self, key: str, now: float) -> deque[float]:
        q = self._fails[key]
        while q and now - q[0] > self.window:
            q.popleft()
        return q

    def blocked(self, key: str) -> bool:
        with self._lock:
            return len(self._prune(key, time.time())) >= self.limit

    def fail(self, key: str) -> None:
        with self._lock:
            now = time.time()
            self._prune(key, now).append(now)

    def reset(self, key: str) -> None:
        with self._lock:
            self._fails.pop(key, None)

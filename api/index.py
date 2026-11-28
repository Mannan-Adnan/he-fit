"""Vercel entry point: serves the whole FastAPI app (API + built React frontend).

Vercel functions have a read-only filesystem except /tmp, so the SQLite database
lives there. It is per-instance and temporary: data resets when the function
cold-starts, just like Render's free tier.
"""
import os
import sys
from pathlib import Path

os.environ.setdefault("HEFIT_DB", "/tmp/hefit.sqlite3")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.main import app  # noqa: E402,F401
from app import db  # noqa: E402

db.init_db()  # in case the platform skips the ASGI lifespan hook; CREATE IF NOT EXISTS is idempotent

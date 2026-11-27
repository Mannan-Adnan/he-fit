"""End-to-end API tests. A python-paillier key pair plays the role of the
browser client; the server under test only ever receives the public key."""
from __future__ import annotations

import datetime as dt
import hashlib
import hmac
import os
import secrets
import tempfile

import pytest

os.environ["HEFIT_DB"] = os.path.join(tempfile.mkdtemp(), "test.sqlite3")

from fastapi.testclient import TestClient  # noqa: E402
from phe import paillier  # noqa: E402

from app import he  # noqa: E402
from app.main import app, login_limiter  # noqa: E402

PUB, PRIV = paillier.generate_paillier_keypair(n_length=1024)
MAC_KEY = secrets.token_bytes(32)
WEEK = dt.date.today() - dt.timedelta(days=dt.date.today().weekday() + 7)


def enc(v: int, pub=PUB) -> str:
    return he.encode_ciphertext(pub.encrypt(v).ciphertext(), pub)


def dec(c_hex: str, priv=PRIV) -> int:
    return priv.raw_decrypt(int(c_hex, 16))


def tag(user: str, day: str, c: str) -> str:
    return hmac.new(MAC_KEY, f"{user}|{day}|{c}".encode(), hashlib.sha256).hexdigest()


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def register(client, name, pub=PUB):
    r = client.post(
        "/api/register",
        json={"username": name, "auth_key": "ab" * 32, "public_n": format(pub.n, "x"), "key_bits": pub.n.bit_length()},
    )
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def upload_week(client, h, user, values):
    for i, v in enumerate(values):
        day = (WEEK + dt.timedelta(days=i)).isoformat()
        c = enc(v)
        r = client.put(f"/api/steps/{day}", json={"ciphertext": c, "tag": tag(user, day, c)}, headers=h)
        assert r.status_code == 200, r.text


def test_homomorphic_weekly_summary(client):
    h = register(client, "alice")
    steps = [8000, 12000, 4500, 0, 15000, 9876, 7000]
    upload_week(client, h, "alice", steps)
    s = client.get("/api/summary", params={"week_start": WEEK.isoformat()}, headers=h).json()
    assert s["count"] == 7
    assert dec(s["enc_total"]) == sum(steps)
    assert dec(s["enc_distance_mm"]) == sum(steps) * he.STRIDE_MM
    assert dec(s["enc_kcal_x100"]) == sum(steps) * he.KCAL_X100_PER_STEP
    assert s["operations"]["decryptions"] == 0
    # Client-side verification: recompute the product of returned ciphertexts.
    prod = 1
    for e in s["entries"]:
        prod = prod * int(e["ciphertext"], 16) % PUB.nsquare
    assert prod == int(s["enc_total"], 16)


def test_server_never_stores_plaintext(client):
    h = register(client, "bob")
    upload_week(client, h, "bob", [31337] * 7)
    view = client.get("/api/server-view", headers=h).json()
    blob = str(view)
    assert "31337" not in blob and format(31337, "x") not in blob
    assert view["private_key_present"] is False
    cts = [r["ciphertext"] for r in view["steps_table"]]
    assert len(set(cts)) == 7, "same plaintext must give different ciphertexts (IND-CPA)"
    assert len({len(c) for c in cts}) == 1, "ciphertexts are fixed width"


def test_empty_week_is_encryption_of_zero(client):
    h = register(client, "carol")
    s = client.get("/api/summary", params={"week_start": "2020-01-06"}, headers=h).json()
    assert s["count"] == 0 and dec(s["enc_total"]) == 0


def test_rejects_invalid_ciphertexts(client):
    h = register(client, "dave")
    width = he.ciphertext_hex_width(PUB)
    bad = {
        "zero": "0" * width,
        "too_short": "ab",
        "not_hex": "z" * width,
        "multiple_of_n": format(PUB.n, "x").zfill(width),
        "too_big": "f" * width,  # 2^(8*bytes)-1 >= n^2
    }
    for name, c in bad.items():
        r = client.put(f"/api/steps/{WEEK.isoformat()}", json={"ciphertext": c, "tag": "0" * 64}, headers=h)
        assert r.status_code == 422, name


def test_tamper_modes_are_detectable(client):
    h = register(client, "eve")
    steps = [1000, 2000, 3000]
    upload_week(client, h, "eve", steps)

    client.post("/api/demo/tamper", json={"mode": "inflate_total"}, headers=h)
    s = client.get("/api/summary", params={"week_start": WEEK.isoformat()}, headers=h).json()
    assert dec(s["enc_total"]) == sum(steps) + 5000
    prod = 1
    for e in s["entries"]:
        prod = prod * int(e["ciphertext"], 16) % PUB.nsquare
    assert prod != int(s["enc_total"], 16), "recomputation detects inflated total"

    client.post("/api/demo/tamper", json={"mode": "forge_entry"}, headers=h)
    s = client.get("/api/summary", params={"week_start": WEEK.isoformat()}, headers=h).json()
    bad = [e for e in s["entries"] if not hmac.compare_digest(e["tag"], tag("eve", e["day"], e["ciphertext"]))]
    assert len(bad) == 1, "HMAC tag detects the forged ciphertext"


def test_key_rotation(client):
    h = register(client, "frank")
    upload_week(client, h, "frank", [500, 600])
    new_pub, new_priv = paillier.generate_paillier_keypair(n_length=1024)
    entries = client.get("/api/steps", headers=h).json()["entries"]
    re = []
    for e in entries:
        c = he.encode_ciphertext(new_pub.encrypt(dec(e["ciphertext"])).ciphertext(), new_pub)
        re.append({"day": e["day"], "ciphertext": c, "tag": tag("frank", e["day"], c)})
    r = client.post(
        "/api/rotate-key",
        json={"public_n": format(new_pub.n, "x"), "key_bits": new_pub.n.bit_length(), "entries": re},
        headers=h,
    )
    assert r.status_code == 200 and r.json()["user"]["key_version"] == 2
    s = client.get("/api/summary", params={"week_start": WEEK.isoformat()}, headers=h).json()
    assert dec(s["enc_total"], new_priv) == 1100


def test_auth_and_rate_limit(client):
    register(client, "grace")
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/me", headers={"Authorization": "Bearer nope"}).status_code == 401
    login_limiter.reset("grace|testclient")
    for _ in range(5):
        assert client.post("/api/login", json={"username": "grace", "auth_key": "cd" * 32}).status_code == 401
    assert client.post("/api/login", json={"username": "grace", "auth_key": "ab" * 32}).status_code == 429
    login_limiter.reset("grace|testclient")
    assert client.post("/api/login", json={"username": "grace", "auth_key": "ab" * 32}).status_code == 200
    assert client.post("/api/register", json={"username": "grace", "auth_key": "ab" * 32,
                                              "public_n": format(PUB.n, "x"), "key_bits": 1024}).status_code == 409


def test_rejects_weak_keys(client):
    small = paillier.generate_paillier_keypair(n_length=512)[0]
    r = client.post("/api/register", json={"username": "weak", "auth_key": "ab" * 32,
                                           "public_n": format(small.n, "x"), "key_bits": 512})
    assert r.status_code == 422


def test_security_headers(client):
    r = client.get("/api/health")
    assert "frame-ancestors 'none'" in r.headers["content-security-policy"]
    assert r.headers["x-content-type-options"] == "nosniff"

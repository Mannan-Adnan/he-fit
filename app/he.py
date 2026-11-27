"""Server-side homomorphic operations (python-paillier / `phe`).

The server holds ONLY the public key (n, g = n + 1). With it, it can:
  * add ciphertexts:            E(a) * E(b) mod n^2  = E(a + b)
  * multiply by a public const: E(a) ^ k   mod n^2  = E(k * a)
It can never decrypt, because that needs lambda / mu (derived from p, q),
which never leave the user's browser.
"""
from __future__ import annotations

import math
import time

from phe import paillier

MIN_KEY_BITS = 1024
MAX_KEY_BITS = 4096

# Public conversion constants (integer fixed-point so Paillier can apply them).
STRIDE_MM = 762          # average stride 0.762 m  -> distance_mm = steps * 762
KCAL_X100_PER_STEP = 4   # ~0.04 kcal per step   -> kcal*100   = steps * 4


class CiphertextError(ValueError):
    pass


def parse_public_key(n_hex: str) -> paillier.PaillierPublicKey:
    try:
        n = int(n_hex, 16)
    except (TypeError, ValueError) as exc:
        raise CiphertextError("public key modulus must be hex") from exc
    bits = n.bit_length()
    if not (MIN_KEY_BITS <= bits <= MAX_KEY_BITS):
        raise CiphertextError(f"modulus must be {MIN_KEY_BITS}-{MAX_KEY_BITS} bits, got {bits}")
    if n % 2 == 0:
        raise CiphertextError("modulus must be odd (product of two large primes)")
    # phe always uses the "simple" variant g = n + 1, matching the browser's
    # paillier-bigint generateRandomKeys(bits, true).
    return paillier.PaillierPublicKey(n)


def ciphertext_hex_width(pub: paillier.PaillierPublicKey) -> int:
    """Fixed hex width for every ciphertext -> no length side channel."""
    return 2 * ((pub.nsquare.bit_length() + 7) // 8)


def encode_ciphertext(c: int, pub: paillier.PaillierPublicKey) -> str:
    return format(c, "x").zfill(ciphertext_hex_width(pub))


def decode_ciphertext(c_hex: str, pub: paillier.PaillierPublicKey) -> paillier.EncryptedNumber:
    if not isinstance(c_hex, str) or len(c_hex) != ciphertext_hex_width(pub):
        raise CiphertextError("ciphertext has wrong length for this key")
    try:
        c = int(c_hex, 16)
    except ValueError as exc:
        raise CiphertextError("ciphertext must be hex") from exc
    # Must be a unit of Z_{n^2}: 0 < c < n^2 and gcd(c, n) = 1.
    if not (0 < c < pub.nsquare) or math.gcd(c, pub.n) != 1:
        raise CiphertextError("ciphertext is not a valid element of Z*_{n^2}")
    return paillier.EncryptedNumber(pub, c, exponent=0)


def _raw(enc: paillier.EncryptedNumber) -> int:
    return enc.ciphertext(be_secure=False)


def aggregate(pub: paillier.PaillierPublicKey, ciphertexts: list[str]) -> dict:
    """Weekly analytics computed entirely on ciphertexts."""
    t0 = time.perf_counter()
    encs = [decode_ciphertext(c, pub) for c in ciphertexts]

    if encs:
        total = encs[0]
        for e in encs[1:]:
            total = total + e                      # homomorphic addition
        distance = total * STRIDE_MM               # ciphertext ^ 762
        kcal = total * KCAL_X100_PER_STEP          # ciphertext ^ 4
        raw_total, raw_dist, raw_kcal = _raw(total), _raw(distance), _raw(kcal)
    else:
        # Empty product = 1 = E(0) with r = 1 (the identity of the group).
        raw_total = raw_dist = raw_kcal = 1

    elapsed_ms = (time.perf_counter() - t0) * 1000
    return {
        "enc_total": encode_ciphertext(raw_total, pub),
        "enc_distance_mm": encode_ciphertext(raw_dist, pub),
        "enc_kcal_x100": encode_ciphertext(raw_kcal, pub),
        "compute_ms": round(elapsed_ms, 3),
        "operations": {
            "homomorphic_additions": max(len(encs) - 1, 0),
            "scalar_multiplications": 2 if encs else 0,
            "decryptions": 0,
        },
    }


def malicious_add(c_hex: str, pub: paillier.PaillierPublicKey, delta: int) -> str:
    """Demo of Paillier malleability: anyone with pk can shift a hidden value."""
    enc = decode_ciphertext(c_hex, pub) + delta
    return encode_ciphertext(_raw(enc), pub)


def fresh_encryption(value: int, pub: paillier.PaillierPublicKey) -> str:
    return encode_ciphertext(pub.raw_encrypt(value), pub)

"""Fernet-encrypted local SQLite backup helpers (Phase 5 rehearsal only)."""

from __future__ import annotations

import base64
import hashlib
import json
from pathlib import Path

from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC


def derive_fernet_key(passphrase: str, salt: bytes) -> bytes:
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=salt,
        iterations=480_000,
    )
    return base64.urlsafe_b64encode(kdf.derive(passphrase.encode("utf-8")))


def encrypt_file(src: Path, dest: Path, passphrase: str) -> dict:
    salt = hashlib.sha256(f"memento-local-backup:{src.name}".encode()).digest()[:16]
    key = derive_fernet_key(passphrase, salt)
    token = Fernet(key).encrypt(src.read_bytes())
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(token)
    meta = {
        "source": str(src),
        "encrypted": str(dest),
        "sha256_plain": hashlib.sha256(src.read_bytes()).hexdigest(),
        "sha256_cipher": hashlib.sha256(token).hexdigest(),
        "kdf": "PBKDF2-HMAC-SHA256",
        "iterations": 480_000,
        "salt_hex": salt.hex(),
        "note": "Local rehearsal only. Passphrase is not stored.",
    }
    meta_path = dest.with_suffix(dest.suffix + ".meta.json")
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return meta


def decrypt_file(src: Path, dest: Path, passphrase: str, salt_hex: str) -> dict:
    salt = bytes.fromhex(salt_hex)
    key = derive_fernet_key(passphrase, salt)
    plain = Fernet(key).decrypt(src.read_bytes())
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(plain)
    return {
        "restored": str(dest),
        "sha256_plain": hashlib.sha256(plain).hexdigest(),
        "bytes": len(plain),
    }

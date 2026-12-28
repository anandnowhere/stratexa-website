from __future__ import annotations
import base64, hashlib, hmac, secrets

def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600_000)
    return "pbkdf2_sha256$600000$%s$%s" % (base64.b64encode(salt).decode(), base64.b64encode(dk).decode())

def verify_password(password: str, stored: str | None) -> bool:
    if not stored: return False
    try:
        algo, rounds, salt_b64, hash_b64 = stored.split("$", 3)
        if algo != "pbkdf2_sha256": return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode(), base64.b64decode(salt_b64), int(rounds))
        return hmac.compare_digest(dk, base64.b64decode(hash_b64))
    except Exception: return False

def new_token() -> str: return secrets.token_urlsafe(32)
def token_hash(token: str) -> str: return hashlib.sha256(token.encode()).hexdigest()
def hmac_sha256_hex(secret: str, payload: bytes) -> str:
    return hmac.new(secret.encode(), payload, hashlib.sha256).hexdigest()

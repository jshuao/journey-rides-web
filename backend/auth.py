"""Admin accounts and server-side sessions.

Passwords are argon2id hashes. A session is a random token in an HttpOnly
cookie; only its SHA-256 is stored in web.sessions, so a database leak
does not hand out live sessions.
"""

import hashlib
import re
import secrets
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import HTTPException, Request, Response

from . import config
from .db import execute, fetchone

COOKIE_NAME = "jr_session"
SESSION_TTL = timedelta(days=7)
# A request in the session's last day pushes its expiry out again.
REFRESH_WINDOW = timedelta(days=1)
MIN_PASSWORD_LENGTH = 10

_hasher = PasswordHasher()
# Verified against when the username doesn't exist, so a wrong username
# takes as long as a wrong password and doesn't reveal which accounts exist.
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))


def normalize_username(username: str) -> str:
    return username.strip().lower()


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerificationError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,31}$")


def check_username(username: str):
    if not USERNAME_RE.match(username):
        raise HTTPException(
            400, "Usernames are 3–32 characters: letters, numbers, dots, dashes or underscores."
        )


def temporary_password() -> str:
    """Easy to read aloud or paste: four groups of letters/digits, no look-alikes."""
    alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
    return "-".join("".join(secrets.choice(alphabet) for _ in range(4)) for _ in range(4))


def check_password_rules(password: str):
    if len(password) < MIN_PASSWORD_LENGTH:
        raise HTTPException(400, f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ─────────────────────────────────────────────────────────────
# Brute-force limit: 5 failures per username per 15 minutes.
# In memory, which is fine while the web service runs as one instance.
# ─────────────────────────────────────────────────────────────
class LoginLimiter:
    def __init__(self, max_failures=5, window_seconds=15 * 60):
        self.max_failures = max_failures
        self.window = window_seconds
        self._failures: dict[str, deque[float]] = defaultdict(deque)

    def _prune(self, key: str) -> deque[float]:
        q = self._failures[key]
        cutoff = time.monotonic() - self.window
        while q and q[0] < cutoff:
            q.popleft()
        return q

    def blocked(self, username: str) -> bool:
        return len(self._prune(username)) >= self.max_failures

    def record_failure(self, username: str):
        self._prune(username).append(time.monotonic())

    def reset(self, username: str):
        self._failures.pop(username, None)


login_limiter = LoginLimiter()


# ─────────────────────────────────────────────────────────────
# Sessions
# ─────────────────────────────────────────────────────────────
async def create_session(admin_id: int) -> tuple[str, datetime]:
    token = secrets.token_urlsafe(32)
    expires_at = _now() + SESSION_TTL
    await execute(
        "INSERT INTO web.sessions (token_hash, admin_id, expires_at) VALUES ($1, $2, $3)",
        token_hash(token), admin_id, expires_at,
    )
    return token, expires_at


async def delete_session(token: str):
    await execute("DELETE FROM web.sessions WHERE token_hash = $1", token_hash(token))


async def delete_admin_sessions(admin_id: int, keep_token_hash: str | None = None):
    await execute(
        "DELETE FROM web.sessions WHERE admin_id = $1 AND token_hash IS DISTINCT FROM $2",
        admin_id, keep_token_hash,
    )


def set_session_cookie(response: Response, token: str, expires_at: datetime):
    response.set_cookie(
        COOKIE_NAME,
        token,
        expires=expires_at,
        httponly=True,
        secure=config.COOKIE_SECURE,
        samesite="lax",
        path="/",
    )


def clear_session_cookie(response: Response):
    response.delete_cookie(
        COOKIE_NAME, httponly=True, secure=config.COOKIE_SECURE, samesite="lax", path="/"
    )


@dataclass
class Admin:
    id: int
    username: str
    token_hash: str
    must_change_password: bool = False


async def current_admin(request: Request, response: Response) -> Admin:
    """FastAPI dependency: the signed-in admin, or 401. An admin still on a
    temporary password gets 403 until they set their own."""
    admin = await signed_in_admin(request, response)
    if admin.must_change_password:
        raise HTTPException(403, "Set a new password before continuing.")
    return admin


async def signed_in_admin(request: Request, response: Response) -> Admin:
    """Like current_admin, but lets a temporary-password session through (for
    /me, logout and changing the password)."""
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        raise HTTPException(401, "Not signed in.")

    th = token_hash(token)
    row = await fetchone(
        """
        SELECT s.admin_id, s.expires_at, a.username, a.is_active, a.must_change_password
        FROM web.sessions s
        JOIN web.admin_users a ON a.id = s.admin_id
        WHERE s.token_hash = $1
        """,
        th,
    )
    now = _now()
    if not row or not row["is_active"] or row["expires_at"] <= now:
        raise HTTPException(401, "Not signed in.")

    if row["expires_at"] - now < REFRESH_WINDOW:
        new_expiry = now + SESSION_TTL
        await execute(
            "UPDATE web.sessions SET expires_at = $1 WHERE token_hash = $2", new_expiry, th
        )
        set_session_cookie(response, token, new_expiry)

    return Admin(
        id=row["admin_id"], username=row["username"], token_hash=th,
        must_change_password=row["must_change_password"],
    )

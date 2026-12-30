from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from .. import auth
from ..auth import Admin, signed_in_admin
from ..db import execute, fetchone

router = APIRouter(prefix="/api/auth", tags=["auth"])

INVALID_LOGIN = "Invalid username or password."


class LoginBody(BaseModel):
    username: str
    password: str


class PasswordBody(BaseModel):
    current: str
    new: str


@router.post("/login")
async def login(body: LoginBody, response: Response):
    username = auth.normalize_username(body.username)
    if auth.login_limiter.blocked(username):
        raise HTTPException(429, "Too many failed attempts. Try again in 15 minutes.")

    row = await fetchone(
        "SELECT id, password_hash, is_active, must_change_password FROM web.admin_users WHERE username = $1",
        username,
    )
    ok = auth.verify_password(row["password_hash"] if row else None, body.password)
    if not ok or not row["is_active"]:
        auth.login_limiter.record_failure(username)
        raise HTTPException(401, INVALID_LOGIN)

    auth.login_limiter.reset(username)
    if auth.needs_rehash(row["password_hash"]):
        await execute(
            "UPDATE web.admin_users SET password_hash = $1 WHERE id = $2",
            auth.hash_password(body.password), row["id"],
        )
    await execute("UPDATE web.admin_users SET last_login_at = NOW() WHERE id = $1", row["id"])

    token, expires_at = await auth.create_session(row["id"])
    auth.set_session_cookie(response, token, expires_at)
    return {"username": username, "must_change_password": row["must_change_password"]}


@router.post("/logout")
async def logout(request: Request, response: Response):
    token = request.cookies.get(auth.COOKIE_NAME)
    if token:
        await auth.delete_session(token)
    auth.clear_session_cookie(response)
    return {"ok": True}


@router.get("/me")
async def me(admin: Admin = Depends(signed_in_admin)):
    row = await fetchone("SELECT display_name, phone, is_poc FROM web.admin_users WHERE id = $1", admin.id)
    return {
        "id": admin.id,
        "username": admin.username,
        "must_change_password": admin.must_change_password,
        "display_name": row["display_name"] if row else None,
        "phone": row["phone"] if row else None,
        "is_poc": row["is_poc"] if row else True,
    }


@router.post("/password")
async def change_password(body: PasswordBody, admin: Admin = Depends(signed_in_admin)):
    row = await fetchone("SELECT password_hash FROM web.admin_users WHERE id = $1", admin.id)
    if not auth.verify_password(row["password_hash"], body.current):
        raise HTTPException(400, "Current password is wrong.")
    auth.check_password_rules(body.new)
    if body.new == body.current:
        raise HTTPException(400, "Choose a password different from the current one.")

    await execute(
        "UPDATE web.admin_users SET password_hash = $1, must_change_password = FALSE WHERE id = $2",
        auth.hash_password(body.new), admin.id,
    )
    # Sign out every other device; this one stays signed in.
    await auth.delete_admin_sessions(admin.id, keep_token_hash=admin.token_hash)
    return {"ok": True}

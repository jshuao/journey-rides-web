"""Managing admin accounts from the website. Any admin can add others, reset
their password or deactivate them. New and reset accounts get a temporary
password, shown once, that has to be replaced at first sign-in."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import auth
from ..auth import Admin, current_admin
from ..db import execute, fetchall, fetchone, transaction

router = APIRouter(prefix="/api/admins", tags=["admins"])


class CreateBody(BaseModel):
    username: str


class ActiveBody(BaseModel):
    active: bool


@router.get("")
async def list_admins(admin: Admin = Depends(current_admin)):
    rows = await fetchall(
        """
        SELECT id, username, is_active, must_change_password, created_at, created_by, last_login_at
        FROM web.admin_users ORDER BY is_active DESC, username
        """
    )
    return [{**dict(r), "is_you": r["id"] == admin.id} for r in rows]


@router.post("", status_code=201)
async def create_admin(body: CreateBody, admin: Admin = Depends(current_admin)):
    username = auth.normalize_username(body.username)
    auth.check_username(username)
    if await fetchone("SELECT 1 FROM web.admin_users WHERE username = $1", username):
        raise HTTPException(409, f"There's already an admin named {username}.")
    password = auth.temporary_password()
    await execute(
        """
        INSERT INTO web.admin_users (username, password_hash, must_change_password, created_by)
        VALUES ($1, $2, TRUE, $3)
        """,
        username, auth.hash_password(password), admin.username,
    )
    return {"username": username, "temporary_password": password}


async def _target(admin_id: int) -> dict:
    row = await fetchone("SELECT id, username, is_active FROM web.admin_users WHERE id = $1", admin_id)
    if not row:
        raise HTTPException(404, "Admin not found.")
    return row


@router.post("/{admin_id}/reset-password")
async def reset_password(admin_id: int, admin: Admin = Depends(current_admin)):
    target = await _target(admin_id)
    if target["id"] == admin.id:
        raise HTTPException(400, "Change your own password on the Account page.")
    password = auth.temporary_password()
    await execute(
        "UPDATE web.admin_users SET password_hash = $1, must_change_password = TRUE WHERE id = $2",
        auth.hash_password(password), admin_id,
    )
    await auth.delete_admin_sessions(admin_id)
    return {"username": target["username"], "temporary_password": password}


@router.put("/{admin_id}/active")
async def set_active(admin_id: int, body: ActiveBody, admin: Admin = Depends(current_admin)):
    target = await _target(admin_id)
    if not body.active:
        if target["id"] == admin.id:
            raise HTTPException(400, "You can't deactivate your own account.")
        async with transaction() as conn:
            # Lock the active set so two admins can't remove each other at once
            active = await conn.fetch("SELECT id FROM web.admin_users WHERE is_active FOR UPDATE")
            if {r["id"] for r in active} <= {admin_id}:
                raise HTTPException(400, "There has to be at least one active admin.")
            await conn.execute("UPDATE web.admin_users SET is_active = FALSE WHERE id = $1", admin_id)
            await conn.execute("DELETE FROM web.sessions WHERE admin_id = $1", admin_id)
    else:
        await execute("UPDATE web.admin_users SET is_active = TRUE WHERE id = $1", admin_id)
    return {"ok": True}

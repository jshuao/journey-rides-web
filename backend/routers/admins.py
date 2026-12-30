"""Managing admin accounts from the website. Any admin can add others, reset
their password or deactivate them. New and reset accounts get a temporary
password, shown once, that has to be replaced at first sign-in."""

import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import auth
from ..auth import Admin, current_admin
from ..db import execute, fetchall, fetchone, transaction

router = APIRouter(prefix="/api/admins", tags=["admins"])


class CreateBody(BaseModel):
    username: str
    display_name: str | None = None
    phone: str | None = None


class ProfileBody(BaseModel):
    display_name: str | None = None
    phone: str | None = None
    is_poc: bool | None = None


NAME_MAX = 60


def clean_name(value: str | None) -> str | None:
    value = (value or "").strip()
    if len(value) > NAME_MAX:
        raise HTTPException(400, f"Names are limited to {NAME_MAX} characters.")
    return value or None


def clean_phone(value: str | None) -> str | None:
    """US numbers, stored as 404-555-1234. Blank clears it."""
    raw = (value or "").strip()
    if not raw:
        return None
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 11 and digits.startswith("1"):
        digits = digits[1:]
    if len(digits) != 10:
        raise HTTPException(400, "Enter a 10-digit phone number, like 404-555-1234.")
    return f"{digits[:3]}-{digits[3:6]}-{digits[6:]}"


def poc_label(name: str, phone: str) -> str:
    return f"{name}, {phone}"


class ActiveBody(BaseModel):
    active: bool


@router.get("")
async def list_admins(admin: Admin = Depends(current_admin)):
    rows = await fetchall(
        """
        SELECT id, username, display_name, phone, is_poc, is_active, must_change_password,
               created_at, created_by, last_login_at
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
    display_name, phone = clean_name(body.display_name), clean_phone(body.phone)
    password = auth.temporary_password()
    await execute(
        """
        INSERT INTO web.admin_users (username, password_hash, must_change_password, created_by, display_name, phone)
        VALUES ($1, $2, TRUE, $3, $4, $5)
        """,
        username, auth.hash_password(password), admin.username, display_name, phone,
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


@router.put("/{admin_id}/profile")
async def set_profile(admin_id: int, body: ProfileBody, admin: Admin = Depends(current_admin)):
    """Name, phone and whether they show in the POC list. Fields left out stay
    as they are; an empty string clears a name or phone."""
    await _target(admin_id)
    fields = body.model_dump(exclude_unset=True)
    sets, args = [], [admin_id]
    if "display_name" in fields:
        args.append(clean_name(fields["display_name"]))
        sets.append(f"display_name = ${len(args)}")
    if "phone" in fields:
        args.append(clean_phone(fields["phone"]))
        sets.append(f"phone = ${len(args)}")
    if fields.get("is_poc") is not None:
        args.append(fields["is_poc"])
        sets.append(f"is_poc = ${len(args)}")
    if sets:
        await execute(f"UPDATE web.admin_users SET {', '.join(sets)} WHERE id = $1", *args)
    row = await fetchone(
        "SELECT id, username, display_name, phone, is_poc FROM web.admin_users WHERE id = $1", admin_id
    )
    return dict(row)


pocs_router = APIRouter(prefix="/api/pocs", tags=["admins"])


@pocs_router.get("")
async def list_pocs(_: Admin = Depends(current_admin)):
    """Choices for a ride's on-site POC: active admins with a phone number."""
    rows = await fetchall(
        """
        SELECT id, COALESCE(NULLIF(display_name, ''), username) AS name, phone
        FROM web.admin_users
        WHERE is_active AND is_poc AND phone IS NOT NULL
        ORDER BY lower(COALESCE(NULLIF(display_name, ''), username))
        """
    )
    return [{**dict(r), "label": poc_label(r["name"], r["phone"])} for r in rows]

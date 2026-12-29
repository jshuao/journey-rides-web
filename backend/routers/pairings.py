"""Rider → driver pairings. Website-only data with no Discord side effects,
so these write Postgres directly instead of going through the bot."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..auth import Admin, current_admin
from ..db import execute, fetchone
from ..util import parse_user_id

router = APIRouter(prefix="/api/announcements/{announcement_id}/pairings", tags=["pairings"])


class PairBody(BaseModel):
    driver_id: str


@router.put("/{rider_id}")
async def pair(announcement_id: UUID, rider_id: str, body: PairBody, admin: Admin = Depends(current_admin)):
    rid = parse_user_id(rider_id)
    did = parse_user_id(body.driver_id)

    rider = await fetchone(
        "SELECT role FROM ride_entries WHERE announcement_id = $1 AND user_id = $2", announcement_id, rid
    )
    driver = await fetchone(
        "SELECT role, seats FROM ride_entries WHERE announcement_id = $1 AND user_id = $2", announcement_id, did
    )
    if not rider or rider["role"] != "rider":
        raise HTTPException(400, "That person isn't signed up as a rider for this ride.")
    if not driver or driver["role"] != "driver":
        raise HTTPException(400, "That person isn't signed up as a driver for this ride.")

    await execute(
        """
        INSERT INTO ride_pairings (announcement_id, rider_id, driver_id, assigned_by, updated_at)
        VALUES ($1, $2, $3, $4, NOW())
        ON CONFLICT (announcement_id, rider_id) DO UPDATE SET
            driver_id = EXCLUDED.driver_id,
            assigned_by = EXCLUDED.assigned_by,
            updated_at = NOW()
        """,
        announcement_id, rid, did, admin.username,
    )

    used = await fetchone(
        "SELECT COUNT(*) AS n FROM ride_pairings WHERE announcement_id = $1 AND driver_id = $2",
        announcement_id, did,
    )
    seats = driver["seats"] or 0
    warning = None
    if used["n"] > seats:
        warning = f"This driver now has {used['n']} riders for {seats} seats."
    return {"ok": True, "used": used["n"], "seats": seats, "warning": warning}


@router.delete("/{rider_id}")
async def unpair(announcement_id: UUID, rider_id: str, _: Admin = Depends(current_admin)):
    await execute(
        "DELETE FROM ride_pairings WHERE announcement_id = $1 AND rider_id = $2",
        announcement_id, parse_user_id(rider_id),
    )
    return {"ok": True}

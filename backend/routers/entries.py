from uuid import UUID

from fastapi import APIRouter, Body, Depends

from .. import bot_client
from ..auth import Admin, current_admin
from ..db import fetchall
from ..util import parse_user_id, to_json

router = APIRouter(prefix="/api/announcements/{announcement_id}/entries", tags=["entries"])

ADD_FIELDS = ("user_id", "role", "school", "seats", "phone", "info", "after_service")
EDIT_FIELDS = ("school", "seats", "phone", "info", "after_service")


@router.get("")
async def list_entries(announcement_id: UUID, _: Admin = Depends(current_admin)):
    """Everyone signed up, with names, and each rider's paired driver."""
    rows = await fetchall(
        """
        SELECT e.user_id, e.role, e.school, e.seats, e.phone, e.info, e.after_service,
               e.row_num, e.auto_assigned, e.updated_at,
               COALESCE(m.display_name, 'Unknown (' || e.user_id || ')') AS name,
               m.username, COALESCE(m.in_server, FALSE) AS in_server,
               p.driver_id
        FROM ride_entries e
        LEFT JOIN members m ON m.user_id = e.user_id
        LEFT JOIN ride_pairings p ON p.announcement_id = e.announcement_id AND p.rider_id = e.user_id
        WHERE e.announcement_id = $1
        ORDER BY e.role, e.school, e.row_num
        """,
        announcement_id,
    )
    return [to_json(r) for r in rows]


@router.post("", status_code=201)
async def add_entry(announcement_id: UUID, body: dict = Body(...), admin: Admin = Depends(current_admin)):
    payload = {k: v for k, v in body.items() if k in ADD_FIELDS}
    return await bot_client.call("POST", f"/announcements/{announcement_id}/entries", admin.username, payload)


@router.patch("/{user_id}")
async def edit_entry(announcement_id: UUID, user_id: str, body: dict = Body(...), admin: Admin = Depends(current_admin)):
    uid = parse_user_id(user_id)
    payload = {k: v for k, v in body.items() if k in EDIT_FIELDS}
    return await bot_client.call("PATCH", f"/announcements/{announcement_id}/entries/{uid}", admin.username, payload)


@router.delete("/{user_id}")
async def remove_entry(announcement_id: UUID, user_id: str, admin: Admin = Depends(current_admin)):
    uid = parse_user_id(user_id)
    return await bot_client.call("DELETE", f"/announcements/{announcement_id}/entries/{uid}", admin.username)

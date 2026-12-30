from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException

from .. import bot_client
from ..auth import Admin, current_admin
from ..db import fetchall, fetchone
from ..util import to_json

router = APIRouter(prefix="/api/announcements", tags=["announcements"])

STATES = ("scheduled", "sent", "closed")
CREATE_FIELDS = ("title", "content", "content_category", "send_at", "end_at", "reactable", "ride_date")
EDIT_FIELDS = CREATE_FIELDS


@router.get("")
async def list_announcements(state: str | None = None, _: Admin = Depends(current_admin)):
    if state is not None and state not in STATES:
        raise HTTPException(400, f"state must be one of {', '.join(STATES)}")
    rows = await fetchall(
        """
        SELECT a.id, a.title, a.content_category, a.state, a.reactable, a.send_at, a.end_at, a.ride_date,
               a.cancelled_at,
               COUNT(e.user_id) FILTER (WHERE e.role = 'driver') AS drivers,
               COUNT(e.user_id) FILTER (WHERE e.role = 'rider')  AS riders,
               COALESCE(SUM(e.seats) FILTER (WHERE e.role = 'driver'), 0) AS seats
        FROM announcements a
        LEFT JOIN ride_entries e ON e.announcement_id = a.id
        WHERE $1::text IS NULL OR a.state = $1
        GROUP BY a.id
        ORDER BY (a.state = 'scheduled') DESC,
                 CASE WHEN a.state = 'scheduled' THEN a.send_at END ASC,
                 a.send_at DESC
        """,
        state,
    )
    return [to_json(r) for r in rows]


@router.get("/{announcement_id}")
async def get_announcement(announcement_id: UUID, _: Admin = Depends(current_admin)):
    row = await fetchone(
        """
        SELECT id, title, content, content_category, state, reactable, send_at, end_at, ride_date,
               service_week_id, cancelled_at, cancelled_by, cancel_reason
        FROM announcements WHERE id = $1
        """,
        announcement_id,
    )
    if not row:
        raise HTTPException(404, "Announcement not found.")
    return to_json(row)


def _pick(body: dict, fields) -> dict:
    return {k: v for k, v in body.items() if k in fields}


@router.post("", status_code=201)
async def create_announcement(body: dict = Body(...), admin: Admin = Depends(current_admin)):
    return await bot_client.call("POST", "/announcements", admin.username, _pick(body, CREATE_FIELDS))


@router.post("/series", status_code=201)
async def create_series(body: dict = Body(...), admin: Admin = Depends(current_admin)):
    return await bot_client.call(
        "POST", "/announcements/series", admin.username, _pick(body, ("ride_date", "type", "onsite_poc"))
    )


@router.patch("/{announcement_id}")
async def edit_announcement(announcement_id: UUID, body: dict = Body(...), admin: Admin = Depends(current_admin)):
    return await bot_client.call("PATCH", f"/announcements/{announcement_id}", admin.username, _pick(body, EDIT_FIELDS))


@router.delete("/{announcement_id}")
async def delete_announcement(announcement_id: UUID, admin: Admin = Depends(current_admin)):
    return await bot_client.call("DELETE", f"/announcements/{announcement_id}", admin.username)


@router.post("/{announcement_id}/close")
async def close_announcement(announcement_id: UUID, admin: Admin = Depends(current_admin)):
    return await bot_client.call("POST", f"/announcements/{announcement_id}/close", admin.username)


@router.post("/{announcement_id}/cancel")
async def cancel_announcement(announcement_id: UUID, body: dict = Body(default={}), admin: Admin = Depends(current_admin)):
    payload = {k: v for k, v in body.items() if k in ("reason", "notify")}
    return await bot_client.call("POST", f"/announcements/{announcement_id}/cancel", admin.username, payload)


@router.post("/{announcement_id}/resync-sheet")
async def resync_sheet(announcement_id: UUID, admin: Admin = Depends(current_admin)):
    return await bot_client.call("POST", f"/announcements/{announcement_id}/resync-sheet", admin.username)

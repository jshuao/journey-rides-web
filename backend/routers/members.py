from fastapi import APIRouter, Depends

from ..auth import Admin, current_admin
from ..db import fetchall
from ..util import to_json

router = APIRouter(prefix="/api/members", tags=["members"])


@router.get("")
async def search_members(q: str = "", _: Admin = Depends(current_admin)):
    """Name search for the add-person picker, with saved seats/phone to pre-fill."""
    q = q.strip()
    if not q:
        return []
    like = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    rows = await fetchall(
        """
        SELECT m.user_id, m.display_name, m.username, m.school,
               s.seats AS saved_seats, s.phone AS saved_phone
        FROM members m
        LEFT JOIN saved_info s ON s.user_id = m.user_id
        WHERE m.in_server AND (m.display_name ILIKE $1 OR m.username ILIKE $1)
        ORDER BY (m.display_name ILIKE $2) DESC, m.display_name
        LIMIT 20
        """,
        like, q.replace("%", "") + "%",
    )
    return [to_json(r) for r in rows]

from collections import defaultdict

from fastapi import APIRouter, Depends

from ..auth import Admin, current_admin
from ..db import fetchall
from ..util import to_json

router = APIRouter(prefix="/api/shortfall", tags=["shortfall"])

SCHOOLS = ("GT", "Emory", "GSU")
AFTER_SERVICE = ("F", "R", "N")


def _blank():
    return {"drivers": 0, "seats": 0, "unknown_seat_drivers": 0, "riders": 0, "unpaired": 0}


@router.get("")
async def shortfall(_: Admin = Depends(current_admin)):
    """Upcoming and open rides, plus rides whose signups closed but haven't
    happened yet (ride_date today or later; no ride_date: closed < 2 days ago).
    Short = seats < riders, the rule the bot's close-time alert uses."""
    announcements = await fetchall(
        """
        SELECT id, title, state, content_category, ride_date, send_at, end_at
        FROM announcements
        WHERE reactable AND cancelled_at IS NULL
          AND (state IN ('scheduled', 'sent')
               OR (state = 'closed' AND (
                     ride_date >= (NOW() AT TIME ZONE 'America/New_York')::date
                     OR (ride_date IS NULL AND end_at > NOW() - INTERVAL '2 days'))))
        ORDER BY COALESCE(ride_date, end_at::date), send_at
        """
    )
    entries = await fetchall(
        """
        SELECT e.announcement_id, e.school, e.role, e.seats, e.after_service,
               (p.rider_id IS NOT NULL) AS paired
        FROM ride_entries e
        LEFT JOIN ride_pairings p ON p.announcement_id = e.announcement_id AND p.rider_id = e.user_id
        WHERE e.announcement_id = ANY($1::uuid[])
        """,
        [a["id"] for a in announcements],
    )

    by_ann = defaultdict(lambda: defaultdict(lambda: {**_blank(), "by_after_service": {k: _blank() for k in AFTER_SERVICE}}))
    for e in entries:
        school = by_ann[e["announcement_id"]][e["school"]]
        buckets = [school]
        if e["after_service"] in AFTER_SERVICE:
            buckets.append(school["by_after_service"][e["after_service"]])
        for b in buckets:
            if e["role"] == "driver":
                b["drivers"] += 1
                b["seats"] += e["seats"] or 0
                if not e["seats"]:
                    b["unknown_seat_drivers"] += 1
            else:
                b["riders"] += 1
                if not e["paired"]:
                    b["unpaired"] += 1

    result = []
    for a in announcements:
        schools = []
        for name in SCHOOLS:
            s = by_ann[a["id"]].get(name)
            if not s:
                continue
            s["school"] = name
            s["short"] = max(s["riders"] - s["seats"], 0)
            if a["content_category"] != "S":
                s.pop("by_after_service")
            schools.append(s)
        result.append({**to_json(a), "schools": schools})
    return result

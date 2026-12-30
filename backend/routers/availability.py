"""Driver availability: monthly polls, who's available, and who's driving.
Drivers are added to rides automatically by the bot as riders sign up.

Reads go straight to Postgres. Opening/closing a month, placing drivers and editing a
driver's availability go through the bot, because they
post to or edit Discord (poll messages, the admin channel schedule, ride
signups).
"""

import re
from collections import defaultdict
from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import bot_client
from ..auth import Admin, current_admin
from ..db import fetchall, fetchone
from ..util import parse_user_id, to_json

router = APIRouter(prefix="/api/availability", tags=["availability"])

SCHOOLS = ("GT", "Emory")
MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _poll_id(value: str) -> str:
    try:
        return str(UUID(value))
    except ValueError:
        raise HTTPException(404, "That availability month doesn't exist.")


@router.get("")
async def list_polls(_: Admin = Depends(current_admin)):
    rows = await fetchall(
        """
        SELECT p.id, p.month, p.state, p.created_at,
               (SELECT COUNT(*) FROM availability_occurrences o WHERE o.poll_id = p.id) AS rides,
               (SELECT COUNT(DISTINCT e.user_id) FROM availability_entries e WHERE e.poll_id = p.id) AS drivers,
               (SELECT COUNT(*) FROM availability_assignments a WHERE a.poll_id = p.id) AS assignments
        FROM availability_polls p
        ORDER BY p.month DESC, p.created_at DESC
        """
    )
    return [to_json(r) for r in rows]


@router.get("/{poll_id}")
async def get_poll(poll_id: str, _: Admin = Depends(current_admin)):
    pid = _poll_id(poll_id)
    poll = await fetchone("SELECT id, month, state, created_at FROM availability_polls WHERE id = $1", pid)
    if not poll:
        raise HTTPException(404, "That availability month doesn't exist.")

    occ = await fetchall(
        "SELECT ride_date, ride_type, schools FROM availability_occurrences WHERE poll_id = $1 ORDER BY ride_date, ride_type",
        pid,
    )
    # Live riders / seats per school on each ride's signup post, once it's out
    live = {}
    for r in await fetchall(
        """
        SELECT a.ride_date, a.content_category AS ride_type,
               CASE WHEN a.cancelled_at IS NOT NULL THEN 'cancelled' ELSE a.state END AS state, e.school,
               COUNT(*) FILTER (WHERE e.role = 'rider') AS riders,
               -- same rule as the bot's top-up: unknown seats count as 4
               COALESCE(SUM(CASE WHEN e.seats > 0 THEN e.seats ELSE 4 END) FILTER (WHERE e.role = 'driver'), 0) AS seats
        FROM announcements a
        JOIN availability_occurrences o
          ON o.poll_id = $1 AND o.ride_date = a.ride_date AND o.ride_type = a.content_category
        LEFT JOIN ride_entries e ON e.announcement_id = a.id
        WHERE a.reactable AND a.state IN ('sent', 'closed')
        GROUP BY a.id, a.ride_date, a.content_category, a.state, a.cancelled_at, e.school
        """,
        pid,
    ):
        k = (r["school"], r["ride_date"], r["ride_type"])
        live[k] = {"riders": r["riders"], "seats": r["seats"], "post_state": r["state"]}
        live.setdefault(("*", r["ride_date"], r["ride_type"]), {"post_state": r["state"]})

    entries = await fetchall(
        "SELECT user_id, ride_date, ride_type, school FROM availability_entries WHERE poll_id = $1", pid
    )
    assignments = await fetchall(
        "SELECT user_id, ride_date, ride_type, school, assigned_by FROM availability_assignments WHERE poll_id = $1",
        pid,
    )
    user_ids = sorted({r["user_id"] for r in entries} | {r["user_id"] for r in assignments})
    people = {
        r["user_id"]: r
        for r in await fetchall(
            """
            SELECT m.user_id, m.display_name, m.school, m.in_server, s.seats AS saved_seats,
                   COALESCE((SELECT array_agg(ride_type ORDER BY ride_type) FROM driver_recurring d
                             WHERE d.user_id = m.user_id), '{}') AS recurring
            FROM members m LEFT JOIN saved_info s ON s.user_id = m.user_id
            WHERE m.user_id = ANY($1::bigint[])
            """,
            user_ids,
        )
    }

    def key(d, t):
        return f"{d.isoformat()}|{t}"

    available = defaultdict(set)   # (school, key) -> {user_id}
    driver_avail = defaultdict(set)
    driver_school = {}
    for r in entries:
        available[(r["school"], key(r["ride_date"], r["ride_type"]))].add(r["user_id"])
        driver_avail[r["user_id"]].add(key(r["ride_date"], r["ride_type"]))
        driver_school[r["user_id"]] = r["school"]
    assigned = defaultdict(dict)    # (school, key) -> {user_id: assigned_by}
    driver_assigned = defaultdict(set)
    for r in assignments:
        assigned[(r["school"], key(r["ride_date"], r["ride_type"]))][r["user_id"]] = r["assigned_by"]
        driver_assigned[r["user_id"]].add(key(r["ride_date"], r["ride_type"]))
        driver_school.setdefault(r["user_id"], r["school"])

    rides = []
    for o in occ:
        k = key(o["ride_date"], o["ride_type"])
        per_school = []
        for school in o["schools"].split(","):
            if school not in SCHOOLS:
                continue
            post = live.get((school, o["ride_date"], o["ride_type"]))
            any_post = live.get(("*", o["ride_date"], o["ride_type"]))
            per_school.append({
                "school": school,
                "post_state": any_post["post_state"] if any_post else None,
                "riders": post["riders"] if post else 0,
                "seats": post["seats"] if post else 0,
                "available": [str(u) for u in sorted(available[(school, k)])],
                "assigned": [
                    {"user_id": str(u), "assigned_by": by}
                    for u, by in sorted(assigned[(school, k)].items())
                ],
            })
        rides.append({
            "key": k,
            "ride_date": o["ride_date"].isoformat(),
            "ride_type": o["ride_type"],
            "schools": per_school,
        })

    drivers = []
    for uid in user_ids:
        p = people.get(uid)
        drivers.append({
            "user_id": str(uid),
            "display_name": p["display_name"] if p else f"Unknown ({uid})",
            "in_server": bool(p and p["in_server"]),
            "school": driver_school.get(uid) or (p and p["school"]),
            "saved_seats": p["saved_seats"] if p else None,
            "recurring": list(p["recurring"]) if p else [],
            "available": sorted(driver_avail[uid]),
            "assigned": sorted(driver_assigned[uid]),
        })
    drivers.sort(key=lambda d: d["display_name"].casefold())

    return {"poll": to_json(poll), "rides": rides, "drivers": drivers}


class OpenMonth(BaseModel):
    month: str
    exclude: str = ""
    sunday_host: str = ""


@router.post("", status_code=201)
async def open_month(body: OpenMonth, admin: Admin = Depends(current_admin)):
    if not MONTH_RE.match(body.month.strip()):
        raise HTTPException(400, "Month must be YYYY-MM, e.g. 2027-02.")
    return await bot_client.call("POST", "/availability", admin.username, body.model_dump())


@router.post("/{poll_id}/close")
async def close_month(poll_id: str, admin: Admin = Depends(current_admin)):
    return await bot_client.call("POST", f"/availability/{_poll_id(poll_id)}/close", admin.username)


class Pick(BaseModel):
    ride_date: date
    ride_type: str


class Entries(BaseModel):
    school: str
    picks: list[Pick]


@router.put("/{poll_id}/entries/{user_id}")
async def set_entries(poll_id: str, user_id: str, body: Entries, admin: Admin = Depends(current_admin)):
    uid = parse_user_id(user_id)
    payload = {
        "school": body.school,
        "picks": [{"ride_date": p.ride_date.isoformat(), "ride_type": p.ride_type} for p in body.picks],
    }
    return await bot_client.call("PUT", f"/availability/{_poll_id(poll_id)}/entries/{uid}", admin.username, payload)


class Assignment(BaseModel):
    user_id: str
    ride_date: date
    ride_type: str
    school: str


@router.post("/{poll_id}/assignments", status_code=201)
async def add_assignment(poll_id: str, body: Assignment, admin: Admin = Depends(current_admin)):
    payload = {
        "user_id": str(parse_user_id(body.user_id)),
        "ride_date": body.ride_date.isoformat(),
        "ride_type": body.ride_type,
        "school": body.school,
    }
    return await bot_client.call("POST", f"/availability/{_poll_id(poll_id)}/assignments", admin.username, payload)


@router.delete("/{poll_id}/assignments/{user_id}")
async def remove_assignment(
    poll_id: str, user_id: str, ride_date: date, ride_type: str, admin: Admin = Depends(current_admin)
):
    uid = parse_user_id(user_id)
    if ride_type not in ("F", "S"):
        raise HTTPException(400, "ride_type must be F or S.")
    return await bot_client.call(
        "DELETE",
        f"/availability/{_poll_id(poll_id)}/assignments/{uid}?ride_date={ride_date.isoformat()}&ride_type={ride_type}",
        admin.username,
    )

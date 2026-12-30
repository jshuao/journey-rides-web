"""The three announcement sections: Friday PM and Sunday Service (weekly series
of open / reminder / recap posts), and Special Events.

Reads, settings and templates go straight to Postgres (no Discord side
effects; the bot reads them when it builds a week). Anything that creates,
changes or removes posts goes through the bot.
"""

import re
from datetime import date, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Body, Depends, HTTPException
from pydantic import BaseModel

from .. import bot_client
from ..auth import Admin, current_admin
from ..db import execute, fetchall, fetchone
from ..util import to_json

router = APIRouter(prefix="/api/services", tags=["services"])
templates_router = APIRouter(prefix="/api/templates", tags=["templates"])

EASTERN = ZoneInfo("America/New_York")
SECTIONS = {"F": ("F",), "S": ("SJ", "SC")}
SLOTS = ("open", "reminder", "recap")
TYPE_LABELS = {"F": "Friday Prayer Room", "SJ": "Sunday Joint Service", "SC": "Sunday College Service"}
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

POST_COLUMNS = """
    a.id, a.title, a.content, a.content_category, a.state, a.reactable, a.send_at, a.end_at,
    a.ride_date, a.series_slot, a.service_week_id, a.cancelled_at, a.cancelled_by, a.cancel_reason,
    (SELECT COUNT(*) FROM ride_entries e WHERE e.announcement_id = a.id AND e.role = 'driver') AS drivers,
    (SELECT COUNT(*) FROM ride_entries e WHERE e.announcement_id = a.id AND e.role = 'rider') AS riders,
    (SELECT COALESCE(SUM(e.seats), 0) FROM ride_entries e WHERE e.announcement_id = a.id AND e.role = 'driver') AS seats
"""


def _today_eastern() -> date:
    return datetime.now(EASTERN).date()


def fmt_ride_date(d: date) -> str:
    """Same as the bot's time_utils.fmt_ride_date: 'Fri 09/05'."""
    return d.strftime("%a %m/%d")


async def _templates(types) -> dict:
    rows = await fetchall(
        "SELECT * FROM service_templates WHERE type = ANY($1::text[]) ORDER BY type, slot", list(types)
    )
    out = {t: {} for t in types}
    for r in rows:
        out[r["type"]][r["slot"]] = to_json(r)
    return out


# ─────────────────────────────────────────────────────────────
# Section data
# ─────────────────────────────────────────────────────────────
@router.get("/{section}")
async def get_section(section: str, _: Admin = Depends(current_admin)):
    if section == "E":
        posts = await fetchall(
            f"""
            SELECT {POST_COLUMNS} FROM announcements a
            WHERE a.service_week_id IS NULL
              AND (a.content_category = 'E' OR a.content_category IS NULL)
              AND (a.state <> 'closed' OR a.end_at > NOW() - INTERVAL '30 days')
            ORDER BY (a.state = 'closed'), a.send_at
            """
        )
        return {"section": "E", "posts": [to_json(p) for p in posts]}

    if section not in SECTIONS:
        raise HTTPException(404, "Unknown section.")

    settings = await fetchone("SELECT enabled, default_type FROM weekly_settings WHERE section = $1", section)
    weeks = await fetchall(
        """
        SELECT * FROM service_weeks
        WHERE section = $1 AND ride_date >= $2
        ORDER BY ride_date
        """,
        section, _today_eastern() - timedelta(days=28),
    )
    posts = await fetchall(
        f"""
        SELECT {POST_COLUMNS} FROM announcements a
        WHERE a.service_week_id = ANY($1::uuid[])
        ORDER BY a.send_at
        """,
        [w["id"] for w in weeks],
    )
    by_week = {}
    for p in posts:
        by_week.setdefault(p["service_week_id"], []).append(to_json(p))

    others = await fetchall(
        f"""
        SELECT {POST_COLUMNS} FROM announcements a
        WHERE a.service_week_id IS NULL AND a.content_category = $1
          AND (a.state <> 'closed' OR a.end_at > NOW() - INTERVAL '14 days')
        ORDER BY (a.state = 'closed'), a.send_at
        """,
        section,
    )

    return {
        "section": section,
        "settings": to_json(settings) if settings else {"enabled": False, "default_type": SECTIONS[section][0]},
        "types": [{"type": t, "label": TYPE_LABELS[t]} for t in SECTIONS[section]],
        "today": _today_eastern().isoformat(),
        "weeks": [
            {**to_json(w), "label": TYPE_LABELS[w["type"]], "ride_date_text": fmt_ride_date(w["ride_date"]),
             "posts": sorted(by_week.get(w["id"], []), key=lambda p: SLOTS.index(p["series_slot"]))}
            for w in weeks
        ],
        "others": [to_json(p) for p in others],
        "templates": await _templates(SECTIONS[section]),
    }


class SettingsBody(BaseModel):
    enabled: bool | None = None
    default_type: str | None = None


@router.put("/{section}/settings")
async def update_settings(section: str, body: SettingsBody, admin: Admin = Depends(current_admin)):
    if section not in SECTIONS:
        raise HTTPException(404, "Unknown section.")
    if body.default_type is not None and body.default_type not in SECTIONS[section]:
        raise HTTPException(400, f"Default type must be one of: {', '.join(SECTIONS[section])}.")
    await execute(
        """
        UPDATE weekly_settings
        SET enabled = COALESCE($2, enabled), default_type = COALESCE($3, default_type)
        WHERE section = $1
        """,
        section, body.enabled, body.default_type,
    )
    created = 0
    if body.enabled:
        # Make next week's series now rather than on the bot's next minute tick
        try:
            created = (await bot_client.call("POST", "/weekly/run", admin.username)).get("created", 0)
        except HTTPException:
            pass  # the bot will catch up within a minute once it's reachable
    return {"ok": True, "created": created}


# ─────────────────────────────────────────────────────────────
# Weeks (through the bot)
# ─────────────────────────────────────────────────────────────
@router.post("/weeks", status_code=201)
async def create_week(body: dict = Body(...), admin: Admin = Depends(current_admin)):
    payload = {"type": body.get("type"), "ride_date": body.get("ride_date"), "onsite_poc": body.get("poc") or None}
    return await bot_client.call("POST", "/announcements/series", admin.username, payload)


@router.patch("/weeks/{week_id}")
async def edit_week(week_id: UUID, body: dict = Body(...), admin: Admin = Depends(current_admin)):
    payload = {k: v for k, v in body.items() if k in ("poc", "type")}
    return await bot_client.call("PATCH", f"/weeks/{week_id}", admin.username, payload)


@router.post("/weeks/{week_id}/skip")
async def skip_week(week_id: UUID, admin: Admin = Depends(current_admin)):
    return await bot_client.call("POST", f"/weeks/{week_id}/skip", admin.username)


@router.post("/weeks/{week_id}/cancel")
async def cancel_week(week_id: UUID, body: dict = Body(default={}), admin: Admin = Depends(current_admin)):
    payload = {k: v for k, v in body.items() if k in ("reason", "notify")}
    return await bot_client.call("POST", f"/weeks/{week_id}/cancel", admin.username, payload)


@router.post("/weeks/{week_id}/restore")
async def restore_week(week_id: UUID, admin: Admin = Depends(current_admin)):
    return await bot_client.call("POST", f"/weeks/{week_id}/restore", admin.username)


# ─────────────────────────────────────────────────────────────
# Templates (direct: the bot reads them when it builds a week)
# ─────────────────────────────────────────────────────────────
class TemplateBody(BaseModel):
    title: str
    body: str
    send_offset_days: int
    send_time: str
    end_offset_days: int
    end_time: str


def _check_template(t: TemplateBody):
    if not t.title.strip() or not t.body.strip():
        raise HTTPException(400, "Title and body are required.")
    if len(t.title) > 256 or len(t.body) > 4000:
        raise HTTPException(400, "Title is limited to 256 characters and body to 4000.")
    for name in ("send_time", "end_time"):
        if not TIME_RE.match(getattr(t, name)):
            raise HTTPException(400, f"{name} must be HH:MM (24-hour, Eastern).")
    for name in ("send_offset_days", "end_offset_days"):
        if not -14 <= getattr(t, name) <= 14:
            raise HTTPException(400, "Day offsets must be within two weeks of the ride.")
    if (t.end_offset_days, t.end_time) < (t.send_offset_days, t.send_time):
        raise HTTPException(400, "The end time must be the same as or after the send time.")


async def _save_template(type_: str, slot: str, t: TemplateBody, username: str):
    if type_ not in TYPE_LABELS or slot not in SLOTS:
        raise HTTPException(404, "Unknown template.")
    _check_template(t)
    result = await execute(
        """
        UPDATE service_templates
        SET title = $3, body = $4, send_offset_days = $5, send_time = $6,
            end_offset_days = $7, end_time = $8, updated_by = $9, updated_at = NOW()
        WHERE type = $1 AND slot = $2
        """,
        type_, slot, t.title, t.body, t.send_offset_days, t.send_time, t.end_offset_days, t.end_time, username,
    )
    if result.endswith(" 0"):
        raise HTTPException(503, "Templates haven't been set up yet. Start the bot once, then try again.")


class FromPostBody(BaseModel):
    title: str
    content: str
    send_at: str | None = None  # 'YYYY-MM-DDTHH:MM' Eastern; omitted = the post's current time
    end_at: str | None = None


def _eastern_parts(value: str | datetime) -> tuple[date, str]:
    dt = value if isinstance(value, datetime) else datetime.fromisoformat(value)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=EASTERN)
    dt = dt.astimezone(EASTERN)
    return dt.date(), dt.strftime("%H:%M")


@templates_router.put("/from-post/{announcement_id}")
async def save_template_from_post(announcement_id: UUID, body: FromPostBody, admin: Admin = Depends(current_admin)):
    """'Save as template': turn one week's edited post back into a template by
    putting {date} and {poc} back where that week's date and POC appear."""
    post = await fetchone(
        """
        SELECT a.send_at, a.end_at, a.series_slot, w.type, w.ride_date, w.poc
        FROM announcements a JOIN service_weeks w ON w.id = a.service_week_id
        WHERE a.id = $1
        """,
        announcement_id,
    )
    if not post:
        raise HTTPException(404, "That post isn't part of a weekly series.")

    date_text = fmt_ride_date(post["ride_date"])
    poc_line = f"Onsite POC: {post['poc'] or 'TBD'}"

    def templatize(text: str) -> str:
        return text.replace(poc_line, "Onsite POC: {poc}").replace(date_text, "{date}")

    try:
        send_day, send_time = _eastern_parts(body.send_at or post["send_at"])
        end_day, end_time = _eastern_parts(body.end_at or post["end_at"])
    except ValueError:
        raise HTTPException(400, "Times must look like 2027-01-04T09:00.")

    template = TemplateBody(
        title=templatize(body.title),
        body=templatize(body.content),
        send_offset_days=(send_day - post["ride_date"]).days,
        send_time=send_time,
        end_offset_days=(end_day - post["ride_date"]).days,
        end_time=end_time,
    )
    await _save_template(post["type"], post["series_slot"], template, admin.username)
    return {"ok": True, "template": template.model_dump()}


# Declared last: FastAPI matches in order, and this would also match /from-post/{id}
@templates_router.put("/{type_}/{slot}")
async def save_template(type_: str, slot: str, body: TemplateBody, admin: Admin = Depends(current_admin)):
    await _save_template(type_, slot, body, admin.username)
    return {"ok": True}

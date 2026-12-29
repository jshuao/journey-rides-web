"""Client for the bot's internal HTTP API (Railway private network).

Every action with Discord or Google Sheet side effects goes through here,
so the bot stays the only writer of announcements and ride_entries.
"""

import httpx
from fastapi import HTTPException

from . import config

_client: httpx.AsyncClient | None = None


class BotUnavailable(HTTPException):
    def __init__(self, message="The bot is offline. Try again in a minute."):
        super().__init__(503, message)


def configured() -> bool:
    return bool(config.BOT_API_URL and config.BOT_API_SECRET)


async def startup():
    global _client
    if configured():
        _client = httpx.AsyncClient(
            base_url=config.BOT_API_URL,
            headers={"Authorization": f"Bearer {config.BOT_API_SECRET}"},
            timeout=httpx.Timeout(15.0, connect=3.0),
        )


async def shutdown():
    if _client is not None:
        await _client.aclose()


async def health() -> dict:
    """Never raises: the offline banner needs an answer either way."""
    if _client is None:
        return {"configured": False, "online": False, "discord_ready": False}
    try:
        r = await _client.get("/health", timeout=3.0)
        r.raise_for_status()
        body = r.json()
        return {
            "configured": True,
            "online": True,
            "discord_ready": bool(body.get("discord_ready")),
        }
    except (httpx.HTTPError, ValueError):
        return {"configured": True, "online": False, "discord_ready": False}


async def call(method: str, path: str, admin_username: str, json: dict | None = None) -> dict:
    """Forward an action to the bot. Bot errors pass through with their status."""
    if _client is None:
        raise BotUnavailable("The bot API isn't configured (BOT_API_URL / BOT_API_SECRET).")
    try:
        r = await _client.request(
            method, path, json=json, headers={"X-Admin-User": admin_username}
        )
    except httpx.HTTPError:
        raise BotUnavailable()

    if r.status_code >= 400:
        try:
            message = r.json().get("message") or r.text
        except ValueError:
            message = r.text or "The bot rejected the request."
        raise HTTPException(r.status_code, message)

    return r.json() if r.content else {}

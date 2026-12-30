from contextlib import asynccontextmanager
from pathlib import Path

import asyncpg
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse

from . import bot_client, db
from .routers import admins, announcements, availability, entries, members, pairings, services, shortfall
from .routers import auth as auth_router
from .routers import bot as bot_router

FRONTEND_DIST = (Path(__file__).parent.parent / "frontend" / "dist").resolve()
STATE_CHANGING = {"POST", "PUT", "PATCH", "DELETE"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    await db.init_db()
    await bot_client.startup()
    yield
    await bot_client.shutdown()
    await db.close_db()


app = FastAPI(title="Journey Rides admin", lifespan=lifespan, docs_url="/api/docs", redoc_url=None,
              openapi_url="/api/openapi.json")


@app.middleware("http")
async def require_json_for_writes(request: Request, call_next):
    """CSRF guard: a cross-site HTML form can't send application/json (it always
    sends a form content type), and SameSite=Lax keeps the cookie off
    cross-site fetches. Body-less requests with no content type are fine."""
    if request.method in STATE_CHANGING and request.url.path.startswith("/api/"):
        content_type = request.headers.get("content-type", "")
        has_body = request.headers.get("content-length", "0") != "0" or "transfer-encoding" in request.headers
        if (content_type or has_body) and not content_type.startswith("application/json"):
            return JSONResponse({"detail": "Requests must be JSON."}, status_code=415)
    return await call_next(request)


@app.exception_handler(asyncpg.UndefinedTableError)
@app.exception_handler(asyncpg.UndefinedColumnError)
async def schema_missing(request: Request, exc: Exception):
    """The bot owns the ride tables and creates/updates them when it starts."""
    return JSONResponse(
        {"detail": "The database is missing tables or columns the bot creates. Start (or restart) the "
                   f"updated bot once against this database, then reload. ({exc})"},
        status_code=503,
    )


@app.get("/api/health")
async def health():
    """Unauthenticated; for Railway's healthcheck."""
    return {"ok": True}


for module in (auth_router, bot_router, admins, announcements, availability, entries, pairings, shortfall, members, services):
    app.include_router(module.router)
app.include_router(services.templates_router)
app.include_router(admins.pocs_router)


# ─────────────────────────────────────────────────────────────
# React app: real files from frontend/dist, index.html for every other
# non-API path so client-side routes survive a reload.
# ─────────────────────────────────────────────────────────────
@app.get("/{path:path}", include_in_schema=False)
async def spa(path: str):
    if path == "api" or path.startswith("api/"):
        raise HTTPException(404, "Not found.")
    index = FRONTEND_DIST / "index.html"
    if not index.exists():
        raise HTTPException(404, "Frontend not built. Run `npm run build` in frontend/, or use the Vite dev server.")
    candidate = (FRONTEND_DIST / path).resolve()
    if path and candidate.is_file() and candidate.is_relative_to(FRONTEND_DIST):
        # Vite puts a content hash in every asset name, so those never change
        if path.startswith("assets/"):
            return FileResponse(candidate, headers={"Cache-Control": "public, max-age=31536000, immutable"})
        return FileResponse(candidate)
    # Always re-check index.html so phones pick up a new deploy right away
    return FileResponse(index, headers={"Cache-Control": "no-cache"})

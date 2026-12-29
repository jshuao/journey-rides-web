from contextlib import asynccontextmanager
from pathlib import Path

import asyncpg

from . import config

_pool: asyncpg.Pool | None = None

SCHEMA_PATH = Path(__file__).parent / "schema.sql"


async def init_db():
    global _pool
    if not config.DATABASE_URL:
        raise RuntimeError("DATABASE_URL is required")
    _pool = await asyncpg.create_pool(config.DATABASE_URL)
    async with _pool.acquire() as conn:
        await conn.execute(SCHEMA_PATH.read_text())


async def close_db():
    if _pool is not None:
        await _pool.close()


async def execute(query, *args):
    async with _pool.acquire() as conn:
        return await conn.execute(query, *args)


async def fetchone(query, *args):
    async with _pool.acquire() as conn:
        return await conn.fetchrow(query, *args)


async def fetchall(query, *args):
    async with _pool.acquire() as conn:
        return await conn.fetch(query, *args)


@asynccontextmanager
async def transaction():
    async with _pool.acquire() as conn:
        async with conn.transaction():
            yield conn

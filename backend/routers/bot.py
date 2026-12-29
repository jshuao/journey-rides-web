from fastapi import APIRouter, Depends

from .. import bot_client
from ..auth import current_admin

router = APIRouter(prefix="/api/bot", tags=["bot"], dependencies=[Depends(current_admin)])


@router.get("/status")
async def status():
    return await bot_client.health()

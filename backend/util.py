from datetime import date, datetime
from uuid import UUID

# Discord IDs are 64-bit and lose precision as JavaScript numbers, so every
# ID column goes out as a string.
ID_COLUMNS = {"user_id", "driver_id", "rider_id"}


def to_json(row) -> dict:
    out = {}
    for key, value in dict(row).items():
        if value is None:
            out[key] = None
        elif key in ID_COLUMNS:
            out[key] = str(value)
        elif isinstance(value, (datetime, date)):
            out[key] = value.isoformat()
        elif isinstance(value, UUID):
            out[key] = str(value)
        else:
            out[key] = value
    return out


def parse_user_id(value: str) -> int:
    from fastapi import HTTPException
    if not value.isdigit():
        raise HTTPException(404, "Not found.")
    return int(value)

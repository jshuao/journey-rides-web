import os

from dotenv import load_dotenv

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")

# Internal bot API, reached over Railway's private network.
BOT_API_URL = os.getenv("BOT_API_URL", "").rstrip("/")
BOT_API_SECRET = os.getenv("BOT_API_SECRET", "")

# Secure cookies need HTTPS; set COOKIE_SECURE=false only for local http dev.
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "true").lower() != "false"

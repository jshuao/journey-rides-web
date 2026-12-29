"""Admin account management. There is no signup page; accounts are made here.

    python -m backend.cli create-admin <username>
    python -m backend.cli reset-password <username>
    python -m backend.cli deactivate <username>
    python -m backend.cli activate <username>
    python -m backend.cli list

On Railway, run these from the web service's shell.
"""

import argparse
import asyncio
import getpass
import sys

from . import auth, db


def _prompt_password() -> str:
    while True:
        password = getpass.getpass("Password: ")
        if len(password) < auth.MIN_PASSWORD_LENGTH:
            print(f"Password must be at least {auth.MIN_PASSWORD_LENGTH} characters.")
            continue
        if getpass.getpass("Repeat password: ") != password:
            print("Passwords don't match.")
            continue
        return password


async def _admin_id(username: str) -> int:
    row = await db.fetchone("SELECT id FROM web.admin_users WHERE username = $1", username)
    if not row:
        sys.exit(f"No admin named {username!r}.")
    return row["id"]


async def create_admin(username: str):
    if await db.fetchone("SELECT 1 FROM web.admin_users WHERE username = $1", username):
        sys.exit(f"Admin {username!r} already exists. Use reset-password instead.")
    password_hash = auth.hash_password(_prompt_password())
    await db.execute(
        "INSERT INTO web.admin_users (username, password_hash) VALUES ($1, $2)",
        username, password_hash,
    )
    print(f"Created admin {username!r}.")


async def reset_password(username: str):
    admin_id = await _admin_id(username)
    password_hash = auth.hash_password(_prompt_password())
    await db.execute(
        "UPDATE web.admin_users SET password_hash = $1 WHERE id = $2", password_hash, admin_id
    )
    await auth.delete_admin_sessions(admin_id)
    print(f"Password reset for {username!r}; their existing sessions were signed out.")


async def set_active(username: str, active: bool):
    admin_id = await _admin_id(username)
    await db.execute("UPDATE web.admin_users SET is_active = $1 WHERE id = $2", active, admin_id)
    if not active:
        await auth.delete_admin_sessions(admin_id)
    print(f"{username!r} {'activated' if active else 'deactivated and signed out'}.")


async def list_admins():
    rows = await db.fetchall(
        "SELECT username, is_active, created_at, last_login_at FROM web.admin_users ORDER BY username"
    )
    if not rows:
        print("No admins yet. Create one with: python -m backend.cli create-admin <username>")
    for r in rows:
        status = "active" if r["is_active"] else "inactive"
        last = r["last_login_at"].strftime("%Y-%m-%d %H:%M UTC") if r["last_login_at"] else "never"
        print(f"{r['username']:<24} {status:<9} last login: {last}")


async def main():
    parser = argparse.ArgumentParser(prog="python -m backend.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("create-admin", "reset-password", "deactivate", "activate"):
        sub.add_parser(name).add_argument("username")
    sub.add_parser("list")
    args = parser.parse_args()

    await db.init_db()
    try:
        if args.command == "list":
            await list_admins()
            return
        username = auth.normalize_username(args.username)
        if not username:
            sys.exit("Username can't be empty.")
        if args.command == "create-admin":
            await create_admin(username)
        elif args.command == "reset-password":
            await reset_password(username)
        elif args.command == "deactivate":
            await set_active(username, False)
        elif args.command == "activate":
            await set_active(username, True)
    finally:
        await db.close_db()


if __name__ == "__main__":
    asyncio.run(main())

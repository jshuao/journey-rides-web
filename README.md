# Journey Rides Admin

Admin website for the [Journey Rides Discord bot](https://github.com/DaeyongK/Journey-Rides): manage announcements, signup rosters, rider–driver pairings and ride shortfalls.

- **Backend:** FastAPI (`backend/`)
- **Frontend:** React + TypeScript + Vite (`frontend/`)
- **Database:** the bot's Postgres. This repo owns only the `web` schema (admin accounts and sessions) and never alters the bot's tables.
- **Bot actions:** anything that posts to Discord or the Google Sheet goes through the bot's internal API (`BOT_API_URL`), never straight to the database.

## Local development

You need Python 3.12+, Node 22+, and the bot's local Postgres running in Docker (see the bot's README).

```bash
cp .env.example .env            # point DATABASE_URL at your local Postgres

python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt

python -m backend.cli create-admin <username>   # prompts for a password
uvicorn backend.main:app --reload               # API on http://localhost:8000
```

In a second terminal:

```bash
cd frontend
npm install
npm run dev                                     # app on http://localhost:5173
```

Vite forwards `/api` to the FastAPI server, so open http://localhost:5173.

## Admin accounts

There is no public signup page. Create the first admin from the command line; after that, admins can manage each other on the **Admins** page:

- **Add admin**: enter a username and the site generates a temporary password, shown once, to send them privately.
- **First sign-in**: someone on a temporary password can only set their own password; every other page and API call is blocked (403) until they do.
- **Reset password**: gives them a new temporary password and signs them out everywhere.
- **Deactivate / Reactivate**: deactivating ends their sessions immediately. You can't deactivate yourself, and the last active admin can't be deactivated.

The same can be done from the command line (on Railway, from the web service's shell):

| Command | What it does |
| --- | --- |
| `python -m backend.cli create-admin <username>` | Create an admin; prompts for a password (10+ characters) |
| `python -m backend.cli reset-password <username>` | Set a new password and sign them out everywhere |
| `python -m backend.cli deactivate <username>` | Block sign-in and end their sessions immediately |
| `python -m backend.cli activate <username>` | Re-enable a deactivated admin |
| `python -m backend.cli list` | List admins and their last sign-in |

## Driver availability

The **Availability** page manages the monthly driver polls:

- **Open a month**: pick the month, click dates to skip, and choose who drives each Sunday service. The bot posts the form in each school's channel.
- Drivers are added by the bot as riders sign up, from those available that day. There's no Assign step. Each ride card shows whether its signups are open, live seats vs riders (orange when short), and who's driving. Click **×** to take a driver off, a dashed **+ name** to put someone available on it now, or **Add someone…** for anyone else.
- **Close month** locks the Discord form.
- The drivers table lists who responded, their repeating days and their dates. **Edit** or **Fill in for a driver** sets availability on someone's behalf.

Reads come straight from Postgres. Every change goes through the bot, since each one updates Discord. The bot must be running the version with `driver_recurring` in its schema.

## Deploying on Railway

Add this repo as a new service in the **same Railway project** as the bot and its Postgres. Railway builds it from the `Dockerfile` and checks `/api/health`.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `BOT_API_URL` | `http://${{bot.RAILWAY_PRIVATE_DOMAIN}}:8080` |
| `BOT_API_SECRET` | The same random string set on the bot service |

Generate a public domain for this service only. The bot stays private.

## Security notes

- Passwords are argon2id hashes. Session tokens are random and stored only as SHA-256 hashes.
- Session cookie: `HttpOnly`, `Secure`, `SameSite=Lax`, 7 days, extended while in use.
- After 5 failed logins for a username in 15 minutes, further attempts are refused until the window passes.
- Every state-changing `/api` request must be JSON, which blocks cross-site form posts.

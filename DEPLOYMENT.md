# AHA Digital Marketing Dashboard Deployment

This app is a single Node web service in production:

- React/Vite dashboard is built to `dist/ui`
- Hono API is built to `dist/server`
- `npm start` serves both the UI and `/api/*`

## Cloudflare status

Cloudflare Pages can host the built React UI from `dist/ui`, but it cannot run the current API because the backend uses Node server APIs and `better-sqlite3`.

For Cloudflare, there are two paths:

1. **Cloudflare Pages UI-only**
   - Build command: `npm run build`
   - Output directory: `dist/ui`
   - Optional env var: `VITE_API_BASE_URL=https://YOUR-LIVE-API-DOMAIN`
   - Result: the dashboard shell loads, but `/api/*` must point to a separate live backend.

2. **Full Cloudflare-native dashboard**
   - Migrate SQLite/`better-sqlite3` to Cloudflare D1.
   - Convert the Hono server to a Cloudflare Worker.
   - Store `META_ACCESS_TOKEN` and other secrets with Wrangler/Cloudflare dashboard.
   - Result: UI and API can run on Cloudflare.

The repo is currently ready for a Node host immediately. Full Cloudflare API hosting needs the D1/Worker migration.

## Node hosting

Use a Node host such as Render, Railway, Fly.io, a VPS, or any service that can run:

```bash
npm install
npm run build
npm start
```

Cloudflare Pages alone is not enough for the full dashboard because the backend uses Node and `better-sqlite3`.

## Required environment for Meta-only dashboard

```env
NODE_ENV=production
META_ACCESS_TOKEN=...
META_AD_ACCOUNT_ID=act_36261679483480515
```

If the React UI is hosted separately from the API, set this on the React/Pages deployment:

```env
VITE_API_BASE_URL=https://YOUR-LIVE-API-DOMAIN
```

## Optional environment

```env
TRACK_API_KEY=...
WEB_EVENTS_API_KEY=...
GA4_PROPERTY_ID=...
GA4_CREDENTIALS_PATH=...
META_SYNC_ENABLED=1
```

Set `CLOUDFLARED_TUNNEL_AUTOSTART=1` only for the old local tunnel workflow. Hosted production disables local tunnel autostart by default.

## Persistent database (IMPORTANT on Render / any ephemeral host)

The dashboard stores everything in a single SQLite file. By default it lives at
the repo-local `data/dashboard.db`, which on Render (and similar hosts) sits on
**ephemeral container storage** — it is wiped on every deploy and restart. That
is why a fresh Render deploy shows no site data, and why data collected after
deploy disappears again on the next deploy.

To make data durable, attach a persistent disk and point the DB at it:

1. In the Render service, add a **Disk** (e.g. mount path `/var/data`).
2. Set one of these env vars so the server and seed script use that disk:

   ```env
   DASHBOARD_DB_PATH=/var/data/dashboard.db   # absolute file path (takes priority)
   # or
   DATA_DIR=/var/data                         # directory; file becomes dashboard.db
   ```

The server logs the resolved path on boot (`[db] using SQLite at ...`) — check
the logs to confirm it is on the persistent disk.

### Migrating the historical data from the old instance

The historical site data (path_events, journey_sessions, website_events_daily,
Meta/NeoDove/GA4 tables) lives only in the old backend's `dashboard.db`
(`dashboard.ahaautomotive.in`). Endpoint changes cannot recreate it — the file
must be copied onto the new persistent disk:

1. On the old host, stop writes briefly and copy the DB. WAL mode means you must
   also capture the sidecar files, or checkpoint first:

   ```bash
   sqlite3 data/dashboard.db "PRAGMA wal_checkpoint(TRUNCATE);"
   # then copy data/dashboard.db (the -wal / -shm files are now empty)
   ```

2. Place that file on the Render disk at the path from `DASHBOARD_DB_PATH`
   (e.g. `/var/data/dashboard.db`) — via a Render Shell upload, an object-store
   download in a one-off job, or a build step that fetches it.
3. Redeploy. The dashboard now reads the migrated data, and new events persist.

## Health check

After deploy:

```bash
curl https://YOUR-DOMAIN/api/health
```

Expected:

```json
{"status":"ok","timestamp":"..."}
```

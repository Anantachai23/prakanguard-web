# PrakanGuard Admin

The administration portal for PrakanGuard. It runs as a separate Node.js application in the `admin/` directory and does not modify the public site.

## Functions

1. Citizen reports: review flood and hail reports with location, depth and photographs, and approve, reject or mark them as resolved.
2. Visitor statistics: current online users, daily total visitors, device split and the most viewed districts.
3. Feedback: read submitted feedback with rating, category, sender details and timestamp, and record administrator notes.

## Running

```bash
cd admin
node server.js
```

The portal is available at `http://localhost:4000`. The port can be changed with the `ADMIN_PORT` environment variable. From the repository root, `npm run admin` starts the same server.

## Authentication

- Passwords are verified by the database function `admin_verify` when it is installed. Otherwise a salted PBKDF2-SHA256 hash is checked in the browser.
- Repeated failed attempts trigger a progressive lockout.
- Account names and passwords are not stored in the repository. Passwords can be changed from the settings tab or with the `admin_change_password` database function.

## Structure

```
admin/
  assets/      Frontend styles, scripts and vendor libraries
  data/        Local JSON storage (not published)
  database/    Supabase schema and row-level security scripts
  scripts/     Visitor tracking script
  server/      Backend modules: routes, storage, presence, SSE, sync
  index.html   Single-page dashboard
  server.js    Server entry point
```

## Cloud Sync

The server synchronizes with Supabase and uses `ntfy.sh` topics as a fallback channel. Reports and feedback submitted on the public site are retrieved by the server and shown in the dashboard through Server-Sent Events, without a page refresh.

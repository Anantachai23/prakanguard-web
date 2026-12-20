# Security Policy

## Reporting a vulnerability

Report vulnerabilities privately through the GitHub "Report a vulnerability" option on the Security tab. Do not open a public issue. Do not include personal data of third parties in a report.

## Handling of secrets and personal data

- Secrets belong in environment variables. `.env` files are ignored by Git; only `.env.example` is tracked.
- The Supabase publishable key is public by design. Data access is controlled by row level security. Apply the scripts in `admin/database/` in order: `supabase_setup.sql`, `supabase_rls_hardening.sql`, `supabase_security_patch_v3.sql`.
- Reporter phone numbers must never be readable with the public key.
- The admin server listens on loopback only. To expose it, set `HOST`, `ADMIN_API_TOKEN` (at least 24 characters) and `ADMIN_ALLOWED_HOSTS`.
- Public pub/sub services such as ntfy.sh must not carry personal data.

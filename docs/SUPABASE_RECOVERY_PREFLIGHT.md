# Supabase recovery preflight

Existing database mode checks that every required API table and column is readable. A failed check stops startup, releases the unready pool and logs a generic preflight error. This mode runs no schema creation, migrations or CSV inserts. Set NBA_DATABASE_MODE=existing before connecting the API to a provisioned database.

## Scoped role

Use a distinct staging server login with CONNECT, schema USAGE and SELECT on the API tables. Supply role-specific RLS policies for the intended reads. Keep ownership, schema creation, administrative rights and BYPASSRLS outside the application role. If a future release needs protected writes, review the exact table and sequence privileges and corresponding INSERT or UPDATE policies separately.

Use the direct or session PostgreSQL endpoint with TLS hostname verification and trusted CA configuration. Store the connection in the server secret store. Audit pool sizing, query latency, timeouts, retry behavior and egress under representative load.

## Evidence

- The existing-mode fixture on local PostgreSQL 17.12 exposed the authorized row through RLS, hid the other row and rejected updates by the scoped reader. The API rejected unauthenticated access and a protected write with the read key.
- SQLite and isolated PostgreSQL each passed 67 tests. The mobile website suite passed 24 assertions against local Edge and Chromium using synthetic data.
- Hosted scoped-role tests, Supabase capacity, independent backup restores and cutover approval remain pending.

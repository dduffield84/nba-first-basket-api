# Hosted staging integration

Paper staging is a separate Supabase project from Edge production. Before provisioning, paper staging reported PostgreSQL 17.12, 33 public policies, no NBA first-basket rows and no Phase 4 role or marker. Edge reported PostgreSQL 17.11, zero public policies, 289 first-basket rows and no Phase 4 marker. All writes in this work were confined to paper staging.

The hosted change added a private identity table, a dedicated NOLOGIN reader capped at three connections, and seven narrowly scoped SELECT policies. The hosted post-check confirmed READ permission on all seven required API tables, zero write privileges, no CREATE privilege in public, no superuser or RLS bypass, and the intended unique marker. The management connector denied SET ROLE with 42501. A hosted client connection as the reader remains untested.

Draft #17 introduces an opt-in staging startup mode. It verifies the provisioned marker, exact role, RLS, table visibility, ownership and write grants before probing the tables. It uses a maximum of three pre-ping connections and adds no bootstrap or seed writes in this mode. Normal existing-mode and bootstrap callers retain their behavior.

On a disposable local PostgreSQL fixture, the staging guard rejected a wrong identity and a deliberately granted write privilege. All 96 authenticated requests at 12-way concurrency passed. No non-NBA ledger entries, prices or results were visible to the reader. Startup was 14.49 ms, local p95 was 40.48 ms, and the next request succeeded in 9.20 ms after all three pool connections were terminated. The response body total was 27,360 bytes. Both API suites passed 69 tests. The existing website browser suite passed 24 of 24 checks on loopback.

The existing Free Render staging service is a separate Claude Edge stack and was last observed serving SQLite. Installing draft #17 there would replace that branch's service. Its configuration was untouched. For a hosted API rehearsal, approve the exact isolated API target, bind a securely provisioned dedicated login using certified TLS with full hostname verification and a session-mode connection, and set NBA_DATABASE_MODE=staging with the matching NBA_STAGING_DATABASE_ID. Never bind the production Edge URL. No password was created or exposed by this work. Hosted cold-start, API-role RLS behavior, load and recurring cost certification remain open.

The dedicated role rollback was separately exercised locally and left the seeded API record intact. The hosted role and policies remain staged and inactive.

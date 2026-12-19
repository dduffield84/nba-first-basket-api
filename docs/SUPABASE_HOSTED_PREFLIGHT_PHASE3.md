# Supabase integration report

Draft API #17 was exercised with an existing schema in isolated PostgreSQL 17.12, using a non-owner reader, row-level policies, and the configured connection pool. All 128 authenticated requests at 16-way concurrency returned the authorized row only. Local p50 and p95 were 41.86 ms and 84.79 ms. Startup took 22.35 ms. The next request recovered in 6.34 ms after all five idle pool backends were terminated. Assertions confirmed no new tables and no changes to the fixture row count. These are loopback fixture measurements.

Hosted paper staging and Edge were inspected through read-only management SQL. Anonymous and authenticated application roles lacked direct first-basket SELECT. This does not establish the behavior of a dedicated hosted API role. Render inventory identifies ssl-edge-staging as Free, with auto-deploy off, pointing to Claude's fantasyedge integration branch. It is not serving PR #17.

Hosted checkout promotion, role provisioning, end-to-end API auth and RLS, load, bandwidth, compute, rollback and cold-start guarantees remain open. No hosted schema or environment setting changed. The prior 24/24 website result applies to the isolated fixture stack.

Three read-only health requests to the existing Free staging service observed a 35.004-second timeout, then HTTP 200 in 17.574 and 0.217 seconds. The service reported SQLite. The slow sequence is consistent with startup or network delay, but the initial state was unobserved. These measurements are neither confirmed cold-start measurements nor Supabase/API #17 timings. [Existing staging health](https://ssl-edge-staging-gihk.onrender.com/health)

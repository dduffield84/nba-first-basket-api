# SSL database recovery checkpoint

Read-only discovery, 2026-12-08 UTC. API baseline: `84c8cb3568370b4b04cbeb12c5ccbe6e25e4681d`. No live application startup, migration, or production restore was used for this audit.

## Render and backup evidence

- The Render connector returned `dpg-dbj4r7h42hec73c1knn0-a` for `nba-first-basket-db`. It is PostgreSQL 16 on the Free compute plan, suspended for billing, and reports `expiresAt=2026-11-30T20:20:46.328613Z`. The reported December 14 deletion deadline needs confirmation from the owner notification or Render Support. Treat it as urgent. Database contents and uniqueness are unknown.
- Render's [backup documentation](https://render.com/docs/postgresql-backups) excludes Free compute from managed logical backups and PITR. Check for existing downloads and ask Render Support whether an already created export, no-charge read-only export, or retention extension is available. Do not resume the database, provision a replacement, or change network rules to work around suspension.
- API PR #8 delivered backup and migration tooling. API draft #16 adds a manual archive workflow with a restore verification step. Draft #16 states that its provider credentials and actual hosted export were untested. The API artifact listing returned zero. Six scheduled backup runs and no migration runs were found. For backup run 44285742961 the backup, encrypt, and upload steps were explicitly skipped. The six run-level artifact listings were empty.
- NBA V7 PRs #45 and #46 contain encrypted backup code and backup, verification, and watchdog workflows. The connector found ordinary successful test runs at their PR head commits. These runs prove neither a backup run nor restoration. Private GitHub clone and repository artifact API access were unavailable to the Cloud shell identity. Search project owners' private local exports, Actions archives, existing artifact destinations, and Oracle worker storage once access is available.
- The API main checkout contains first-field-goal, tip winner, and starter data in `data/first_baskets.csv` and `data/game_starters.csv`. It has no complete historical first-point or bookmaker quote export established by this audit. Official play-by-play can reconstruct game outcomes, including a free throw before the first field goal. Historical predictions and odds require contemporaneous archives and source timestamps.

## Supabase comparison

Read-only queries against the populated `edge-intelligence` project. The separate `ssl-paper-staging` project had no rows in the relevant historical tables at discovery. Project table inventory reported RLS enabled for the public tables examined.

| Evidence | Finding |
| --- | --- |
| First-field-goal CSV vs Supabase | 205 CSV game IDs, 289 Supabase game IDs, 198 shared, 7 CSV-only, 91 Supabase-only |
| Shared game comparison | 66 season disagreements. Selected game date, scorer ID, scorer team, home, away, tip winner and verified flag matched on those shared keys. |
| Supabase first-field-goal records | October 20 through December 6, 2026. 157 missing season labels, four missing tip winners, zero verified. |
| Supabase starters | 2,890 rows in the inventory. A starter-by-starter reconciliation is pending. |
| First field goal ledger | 5,800 prediction entries, 5,690 pregame-verified, 5,580 with settlements, 2,262 with inline odds, zero with linked price rows. |
| First point ledger | 5,800 prediction entries, 5,690 pregame-verified, 5,390 with settlements, zero inline odds and zero with linked price rows. |
| Tip-off and quote coverage | No `nba_tip` or `nba_team_first_score` ledger entries and no NBA first/tip market matches in `odds_quotes` under the market search. Tip winners in `first_baskets` are separate observations. |
| Event IDs | All 11,600 predictions above lack an event ID. Exact date plus normalized home/away matching yields one distinct schedule ID per entry. These are mapping candidates for review. Preserve ledger immutability and validate provider namespaces, timing, and source before use. |
| Legacy prediction sets | Both `prediction_sets` and `prediction_items` were empty at discovery. |

CSV-only game IDs: `0022600189` through `0022600195`. Reconcile starters, retained historical CSV revisions, and official play-by-play for these games in an isolated review. Compare dates, teams, source and game type before assigning seasons. An empty verification flag stays unverified until the source is checked and the verifier and time are recorded. Never treat the presence of a ledger settlement as source verification.

## Cutover and restore gates

1. Request an owner-approved, securely supplied database endpoint and public encryption recipient. Use an exported snapshot or a verified TLS read-only connection. Capture PostgreSQL version, schema/migrations, RLS and grant inventory, and source row manifests. Preserve Supabase-managed auth, account and model tables and the append-only ledger.
2. Use the existing backup tooling where it fits. Produce two encrypted copies in distinct owner-controlled locations. Validate checksums and decrypt and restore each copy into a separate clean isolated PostgreSQL instance, comparing schema, counts, stable row digests, sequences, triggers, and scoped RLS and privilege checks. Never put plaintext dumps or credentials in a repository or artifact.
3. Compare each restored source to Supabase by authoritative key and provenance. Stage the seven game candidates and season patches separately. Hold conflicts, preserve first-field-goal and first-point market semantics, and reconcile tip winners from the opening jump. Retain timestamped historical odds/predictions only where original evidence exists.
4. On an isolated target, test the API with `NBA_DATABASE_MODE=existing`, TLS, and a scoped database role. Test authentication, authorized and denied writes, RLS across roles, ledger immutability, and parity of the existing clients, accounts and models. The application's startup smoke check only checks table and column readability. Schema compatibility alone does not demonstrate write compatibility or effective row-level visibility.
5. Update the authoritative Health Center, status artifact and master build state once their paths are verified. This checkpoint supplies auditable findings for the Claude/Codex handoff. Keep database restore, production deployment, deletion, model promotion and merging gated on approval.

## Status

Recovery is in progress. No encrypted database backups have been verified from the live sources, no historical rows have been applied, and the API has not been certified against the existing Supabase database.

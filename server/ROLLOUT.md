# Ariadne private rollout

## Environments

| Build | Purpose | Storage |
| --- | --- | --- |
| npm run build | Existing Pages and Apps Script compatibility | Current Workspace backend |
| npm run build:stage, then npm run stage | Owner-only Cloud review on port 3000 | PGlite in .stage-db with synthetic rows, mock Drive, simulated calendar |
| npm run build:private, then node server/app.mjs | Candidate managed Node service behind a TLS proxy | Hosted Postgres plus an Apps Script integration |

Use Node 22 or 24 and npm ci. Never serve the staging server directly on the public internet. The Cloud HTTP portal supplies staging authentication. Do not enter real records into staging. Use separate origins for each environment to isolate browser storage and service workers. Opening with ?demo starts a temporary in-memory demo instead of the database.

## Managed services

Use the new Supabase project. Leave the former database and its separate history intact. The private schema is a collection of typed application records stored as JSONB with stable composite keys, revision counters and reversible archiving. It retains unknown fields during migration. The application validates only part of the domain schema. Concurrent updates to the same field are last-writer-wins. Avoid simultaneous assistant writes.

Apply server/schema.sql followed by server/access.sql once, only on a fresh destination. The new project already has these. The app role has no login, owner privileges, hard deletes or RLS bypass. Create a dedicated login with inherited membership of ariadne_runtime through a secure operator session. Use a separate migration connection with permission to lock and seed the empty table. Never deploy an administrator credential as the runtime login.

For production use a managed Node service with a same-container TLS proxy forwarding to 127.0.0.1 on PORT (default 4000), or an equivalent private ingress. Terminate TLS before forwarding. Preserve the Authorization header and apply rate limiting. The current server requires HTTP Basic username owner and a random OWNER_PASSWORD of at least 32 characters. Add an identity-aware access gateway with MFA before putting personal data online. A shared browser may retain HTTP credentials and cached app data. Use trusted devices only. This is a rollout candidate, not an audited production identity system.

Set secrets in the managed host. DATABASE_URL is the dedicated Postgres TLS connection, GAS_URL the Google deployment ending in /exec, GAS_TOKEN a new server-only token, and ECHO_URL the HTTPS URL of the standalone bedside.html on a separate display origin. No live endpoint is committed. For model configuration see [Assistant guide](ASSISTANTS.md).

## Before changing where the app writes

1. Keep the app on the old backend. Test the new script in an isolated deployment with a separate script project and credential. Verify calendar roles, Drive lookup, add-only upload and owner access. Keep the old deployment for rollback. Review the old scheduled jobs and all assistant workflows writing to Sheets.
2. Export a fresh ariadne-db-snapshot-v1 from the existing backup helper. Store it outside the repository on an encrypted volume. An export covers Sheet rows only. Preserve the yearly document, Drive files and external calendars separately.
3. Run `node server/migrate.mjs /private/path/backup.json --check`. This uses an in-memory database with no live writes. It rejects unknown tabs, duplicate IDs, missing references to goals and row-count mismatches. Ring versions for the same ID and day use the latest fetched_at. Earlier rows go into ring_history. Ambiguous versions stop the import. Verify actual external IDs and inspect remaining relationships, especially parent tasks, course links and assets.
4. Rehearse restoration on a disposable destination. Verify collection counts, a sample of record links, tasks with goals, a late check-in, journal content and Ring version counts. Review the movement log from Drive organization. Confirm that deep links still open and rebuild affected folder paths.
5. Resolve the remaining integration decisions. Google Tasks mirroring, new Ring imports, yearly journal export and recurring offsite backups are not wired to the private database. Legacy triggers can continue to populate the Sheet until cutover. Port or explicitly retire each one. Verify provider credentials, server access controls, device security and offline queue replay. Browser caches still contain sensitive information.
6. **Obtain owner approval before import and switch.** Drain queued writes on all devices, pause legacy writers, take the final export and repeat the check. Run `node server/migrate.mjs /private/path/backup.json --import-empty` with a temporary migration connection. The transaction refuses a populated table. Verify counts before pointing the app at the new host. Disable superseded writers, retain read-only backups and record the cutover time.
7. If verification fails, keep or restore the old app URL. Before reverting after new writes, freeze changes and export the new records for reconciliation. Do not overwrite either source or run two live writers.

## Echo

Never put the owner's credential on an Echo. Serve the standalone HTML from a separate HTTPS origin. Pair through Settings using the one-use five-minute link. An owner can revoke the display. The next pairing replaces its predecessor. The display gets up to two upcoming timed commitments without names or locations. Configure ECHO_NIGHT_START, ECHO_NIGHT_END, ECHO_SCHOOL_MIN and ECHO_WORK_MIN in Apps Script properties as needed. Without travel values the display makes no travel estimate. Optional local weather coordinates are a separate choice. Check-ins stay on personal devices.

The new client drops the earlier bedside_token key. Rotate the former shared API_TOKEN and invalidate old setup links during an agreed deployment window. If a regular owner session was ever used on the Echo, clear its previous site storage after backing up any unsent changes. A code change cannot invalidate copies of a previously issued credential.

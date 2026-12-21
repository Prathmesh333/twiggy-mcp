# Build, release and incident guide · planned

## From empty repository to first deployment

See the [README](../README.md) for implemented scripts and runtime configuration. The following is a target developer contract. Implement and test each command before moving it into the README quick start.

| Planned script | Required behavior |
|---|---|
| npm ci | Use committed lockfile and pinned Node runtime on developer machines and CI |
| npm run db:migrate | Apply tracked migrations once under a migration lock. Fail on schema drift |
| npm run db:seed | Validate archive, stage rows, verify counts and atomically switch catalogue version. Never reset accounts or orders |
| npm run dev | Run UI, HTTP service and one recoverable worker. Proxy browser API routes to the same origin |
| npm test | Unit and database integration suites with controlled time and isolated fixtures |
| npm run test:mcp | Start real HTTP transport, negotiate protocol, validate schemas and execute the two-user suite |
| npm run eval | Use an explicit target allowlist, isolated test users and model cost ceiling. Write a redacted report |
| npm run build / npm start | Build UI and server, serve assets and routes, expose readiness only after dependency checks |

Use separate local, CI, staging and public evaluation databases. Do not make a cloud model call from ordinary unit tests. In CI first verify the locked build, then run migration and seed twice, deterministic tests, HTTP client tests and finally an optional capped live model run on a trusted branch. Never expose deployment credentials to untrusted pull requests.

## Configuration inventory

| Key | Visibility and validation |
|---|---|
| DATABASE_URL | Server secret. Restricted runtime database role. Separate migration credentials |
| PUBLIC_ORIGIN | Exact scheme, host and optional port. Use for links and browser origin allowlist |
| INTERNAL_MCP_URL | Fixed server-only endpoint ending in /mcp. Reject client overrides and unexpected redirects |
| MODEL_ID, MODEL_API_KEY | Pin model ID for reports. Keep provider key exclusively server-side |
| PREVIEW_KEY_ID | Reference to managed encryption key for pending Genie records. Keep old versions readable until expiry |
| DATASET_PATH, DATASET_SHA256 | Seed job only. Verify against reviewed digest before opening |
| SIMULATOR_ENABLED | Explicit boolean. Ensure at least one worker is active for public tests |
| EVAL_ENABLED | Enable the specified public mint route in the evaluation deployment. Never route those identities to real fulfillment |
| LOG_LEVEL, RELEASE_SHA | Sanitized operational settings. Record release and schema version in reports |

Fail startup on missing required configuration. Check for secrets in generated browser bundles, logs, exceptions, screenshots and tracked files. Use placeholder values in example environment files. Treat leaked session credentials as compromised, revoke them and check downstream copies.

## Health and observability

- GET /health/live checks process responsiveness. GET /health/ready checks database connectivity, compatible migrations and seed version. Return minimal status publicly. Monitor provider availability separately so catalogue reads survive model outages.
- Collect request count, status, p50/p95 latency, active streams, DB pool wait, oldest overdue job age, tool rejection codes, duplicate retries and model usage. Use bounded labels. Keep subject identifiers, addresses, free text and tokens out of metric labels.
- Disable response buffering on streaming routes. Send periodic heartbeats shorter than the host idle timeout. Bound outbound buffers and close slow consumers so they can resume from a durable sequence. Stop accepting new work during shutdown and drain transactions before terminating workers.
- Set independent limits for token minting, login attempts, search, mutations and model turns. Tune using measured evaluator traffic. Return a clear retry delay. Avoid shared IP-only limits that lock out a classroom or judge pool.
- Define the retention period for evaluation users, transcripts, receipts, logs and backups before launch. Expire test identities and revoke sessions on cleanup. Limit model context to the fields needed for the current turn. Never send a street address to a model for ETA arithmetic.

## Incident playbook

| Symptom | First check | Safe recovery |
|---|---|---|
| Inspector returns HTML | Reverse proxy route priority and SPA fallback | Route /mcp and /api before the SPA. Retest initialization |
| Token succeeds but tools return 401 | Header forwarding, issuer environment, expiry and digest lookup | Correct the gateway or credentials without logging bearer values |
| Chat arrives all at once | Proxy buffering and response compression | Disable buffering for the stream and verify first-event timing |
| Cart looks stale | Last received revision and pending request key | Reload authoritative view_cart. Do not replay an increment |
| Unknown purchase result | Operation receipt and unique preview linkage | Return existing order or mark pending until reconciled |
| Order never advances | Worker heartbeat, due rows, locks and clock | Resume worker and catch up in order. Do not bulk-mark delivered |
| Model unavailable | Provider timeouts and quota | Preserve cart, show manual controls and suppress inferred approval |
| Suspected unsafe order | Release version and sanitized policy decision | Pause placement, preserve minimal evidence, reproduce in isolation and require regression coverage |
| Bad seed or deployment | Active catalogue digest, migration compatibility and prior image | Restore compatible image and verified data. Invalidate changed quotes and re-run smoke tests |

## Promotion and rollback

Prefer additive migrations first, deploy readers compatible with both versions, backfill and verify, then remove old fields in a later release. Rehearse restoration into a separate database and compare order counts, receipt links and event sequences. Avoid rolling the database back over newly committed orders. Pause writes and reconcile if a destructive restore becomes unavoidable.

Record deployed commit, UTC time, dataset digest, model revision, schema version, host URL and a redacted client trace. Verify both public endpoints from outside the deployment network. Run a successful purchase, denied purchase, early cancellation and full delivery. Recheck anonymous GitHub access and the organizer's unlock timestamp. Keep rollback ownership and incident contact in the private deployment record.

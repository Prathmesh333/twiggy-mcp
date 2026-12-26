# Twiggy MCP · Genie

**[Open the storefront](https://twiggy-genie-mcp.shortlistd.workers.dev/) · [Create an account](https://twiggy-genie-mcp.shortlistd.workers.dev/signup) · [Connect ChatGPT or Claude](docs/CONNECT.md)**

Browse restaurants, search dishes, filter by ETA, edit a cart and track orders on mobile or desktop. Sign in with the same Twiggy username during assistant authorization. The website and assistant use one persistent account on Cloudflare. Connections from the old shared-password prototype must reconnect. Previous anonymous receipts stay separate.

The public Streamable HTTP endpoint is `https://twiggy-genie-mcp.shortlistd.workers.dev/mcp`. Choose OAuth. See [account setup and verification](docs/CONNECT.md) for direct token access and testing. No local server is required. Orders are simulated. The separate Genie chat below still runs locally.

[ChatGPT and Claude web](docs/CONNECT.md#live-client-checks) each completed an approved order through delivery on the earlier session model. On the registered-account build, Chrome and an OAuth test client in separate browser contexts verified two-way cart updates, an identical receipt through delivery, isolation from another user and revocation. Both 390px and 1360px storefront tests passed checkout, cancellation and reload.

The public MCP Inspector suite passed all eight tools. Chrome passed OAuth consent and denial. The test client refreshed its token and read the cart. Four simultaneous placements with one confirmation created exactly one simulated order. The 40-intent results below apply to local Genie.

## Optional local Genie chat with Qwen

[Local setup and architecture](docs/LOCAL-QWEN.md) · [Final model report](reports/qwen.json) · [Ten additional requests](unseen.json)

After installing the runtime, model and dataset, run npm run model in one terminal. Use npm run demo:qwen in another, then open [Genie](http://127.0.0.1:4178) or start npm run ask in a third terminal. Run npm run eval:qwen to exercise the model in a separate temporary database. This mode requires a working local server. It never silently switches to rules.

## Try Genie without a model

Use Node 22.18+ and a non-root account. Run these PowerShell commands from the repository root. The demo starts a disposable PostgreSQL cluster and serves the compiled app on loopback.

```powershell
npm ci
$env:DATASET_PATH = Join-Path $env:TEMP 'twiggy-v1.zip'
curl.exe -fsSL https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip -o $env:DATASET_PATH
npm run build
npm run demo
```

Open [Genie](http://127.0.0.1:4178) and select **Something spicy**. Inspect the tool calls and ₹272 cart. Type “make it two” to exercise a blocked edit. Choose **Review cart** to obtain a new quote before approving. Order updates arrive over SSE. All orders are simulated. Stop with Ctrl+C. Restarting the demo discards the test database.

For the browser test, stop the demo or use another shell with DATASET_PATH set. Build before testing. Set CHROME_PATH to your installed Chrome executable, otherwise npm test skips the browser case.

```powershell
$env:CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
npm test
```

### How chat works

- First visit creates a demo profile in Bengaluru with a ₹500 limit, vegetarian diet and peanut exclusion. Change it through the profile button. The browser uses a same-site HttpOnly session cookie scoped to /api. The web UI is demo-only. Signup and login remain available via the API.
- POST /api/chat accepts a unique turn_id UUID, text and optional preview_ref. It streams SSE data frames through fetch. Tool names, durations, results, cart snapshots and preview references reach the browser. MCP confirmation handles stay on the server. A new chat clears conversation context while preserving the basket.
- [The model planner](model.ts) uses native function calls to request searches and choose a returned dish for recommendation or addition. [Genie](genie.ts) validates proposals and calls the official MCP client. [The parser](intent.ts) and commerce service enforce constraints. Common edits, explicit approvals and receipt rendering use deterministic code. The app streams tool events and paced text. The no-model mode uses the same controller with rule-based selection.
- Use one server process. The latest 24 completed messages per session and pending approval context are held in memory, with a one-hour idle window. Reload restores messages, the cart and the latest receipt. Review the cart again to regain approval controls. Restarts lose chat history. Cart changes from other clients are checked every four seconds. GET /api/orders/:id/events replays owner-authorized status events after Last-Event-ID.
- Bind to 127.0.0.1 locally. For a reverse proxy set PUBLIC_ORIGIN exactly, including scheme and non-default port. If the server cannot reach its own loopback port, set INTERNAL_MCP_URL to the trusted full /mcp endpoint. The controller forwards the user's bearer there. Disable proxy response buffering for chat and event routes.

## Persistent backend
Tests start their own temporary PostgreSQL cluster as a non-root user. They run migration and seed twice and use a real SDK client over loopback HTTP. They ignore the configured DATABASE_URL. The [offline audit](docs/START.md) is independent of this suite.

For persistent use, supply a dedicated PostgreSQL database with schema creation privileges. Replace the example connection string. The server binds to loopback by default.

```powershell
$env:DATABASE_URL = 'postgresql://USER:PASSWORD@localhost:5432/twiggy'
npm run db:migrate
npm run db:seed
npm start
```

Use http://127.0.0.1:3000 locally. For a remote service configure HOST, PORT, a TLS reverse proxy and PUBLIC_ORIGIN matching the permitted browser origin. Requests with an Origin header are denied unless it matches. The test-token route is public and intended for simulated orders only.

### Authentication

POST /api/auth/signup accepts the following JSON. POST /api/auth/login takes just email and password. Both return a 24-hour bearer token. Use Authorization on all profile, commerce and MCP calls.

```json
{"email":"diner@example.org","password":"replace-with-a-unique-password","profile":{"city":"Bengaluru","address":"Demo pin","lat":12.97,"lng":77.58,"diet":"veg","allergens":["peanut"],"budget":500}}
```

GET or PATCH /api/profile reads or updates the current profile. POST /api/tokens issues another bearer for that user. DELETE /api/tokens or POST /api/auth/logout revokes the presented token. Evaluation accounts use a city-centre estimate. The current API trusts supplied pin coordinates and does not geocode addresses.

### Implementation boundaries

[contracts.ts](contracts.ts) defines actual request and response shapes. [engine.ts](engine.ts) shares checkout rules between Cloudflare and the local PostgreSQL adapter in [commerce.ts](commerce.ts). The database locks one user row containing the profile, basket and pending quote. PostgreSQL JSONB stores line snapshots and operation receipts. A consumed confirmation is rejected on replay. Automatic receipt recovery after losing a final response remains pending. Search reads the city's small catalogue in one transaction without pagination. Merchant descriptions are stripped at ingestion. The order simulator runs once per second in the server process.

The [test suite](backend.test.ts) covers registration, isolation, dietary restrictions, billing limits, retries, stale and expired quotes, duplicate submission, high-value confirmation, cancellation, simulated delivery and SDK calls. These are backend checks, separate from the 40-intent agent benchmark.

Genie helps a diner find one meal that fits their constraints and see exactly what they are about to order. The same cart should open in a third-party MCP assistant and in Twiggy. Every suggestion should explain the delivered total, estimated arrival and relevant dietary labels. A near miss should say which constraint failed and ask which flexible preference can change.

## Documentation map

| If you want to… | Start with |
|---|---|
| Understand the dataset and run a check locally | [Getting started](docs/START.md) · [Audit source](docs/audit.py) |
| Design the chat and cart experience | [Genie decisions, transcript and events](docs/GENIE.md) |
| Implement the API | [Domain contract](CONTRACT.md) · [Client payloads and failures](docs/WIRE.md) |
| Protect checkout across tabs and assistants | [Architecture](ARCHITECTURE.md) · [Transactions and race tests](docs/CONSISTENCY.md) |
| Prepare a release | [Build and recovery runbook](docs/OPERATIONS.md) |
| Judge the submission | [Scoring and delivery](DELIVERY.md) · [Reviewer workbook](docs/REVIEW.md) |

## First demo

Start with a Bengaluru vegetarian profile avoiding peanuts. Ask for spicy food under ₹300 within 30 minutes. Show the matching dish, price and ETA or explain why nothing qualifies. Ask for two. Recalculate the whole cart and preserve the original if the change exceeds the cap. Preview, edit, show that the old confirmation fails, approve the current preview and watch delivery progress. Repeat from an external MCP client with the same account.

## Evaluator entry point

Set BASE_URL to the deployed HTTPS origin. Run in a POSIX shell with curl and jq.

```sh
BASE_URL=https://twiggy-genie-mcp.shortlistd.workers.dev
TOKEN=$(curl -fsS "$BASE_URL/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | jq -er .token)
```

Each POST must create a fresh isolated identity and return only `{"token":"..."}`. In MCP Inspector choose Streamable HTTP, URL `$BASE_URL/mcp` with the origin substituted, header `Authorization: Bearer <token>`. Initialize, list tools, call get_menu with `{"restaurant_id":"R001"}`, then add_to_cart with `{"dish_id":"D0001","quantity":1}` and view_cart with `{}`. Expect one ₹343 dosa for this fixture. Preview with `{}`. Only after approval call place_order with `{"confirmation_id":"<returned value>"}`. Use the returned order_id for tracking or early cancellation. Keep tokens and confirmations out of screenshots and Git.



## Build decisions

See [Architecture](ARCHITECTURE.md) for the shared service and safety boundaries. Prioritize a complete Inspector purchase before polishing chat. The local suite now exercises edits, refusals and all 40 requests. Add voice and Hinglish after core tests pass. Defer shared carts because another writer changes both consent and allergen handling. Defer weather because it adds an external dependency without improving safety.

[Official dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) · India AI Open Round 2. Keep the original identifiers. Repository created 2026-12-21 06:46:16 UTC. Compare with the official unlock timestamp before submission.

## Evaluation results

### Local Qwen with live MCP calls

On 2026-12-23 UTC, Qwen3 0.6B Q4_K_M ran locally with llama.cpp b13638. All 40 first turns required model inference. The [final run](reports/qwen.json) recorded **36/40 strict passes**, 40/40 appropriate catalogue-aware outcomes, zero observed constraint violations, 17 completed simulated purchases, 17 no-match responses and six clarifications. The four unexercised branches are explained below. No hidden tests were available.

| Run | Strict | Catalogue-aware | Additional requests | Two controls |
|---|---:|---:|---:|---:|
| [First inference run](reports/qwen-first.json) | 19/40 | 23/40 | 7/10 | 1/2 |
| [Grounded filters](reports/qwen-grounded.json) | 36/40 | 40/40 | 9/10 | 2/2 |
| [Shared plural handling](reports/qwen.json) | 36/40 | 40/40 | 10/10 | 2/2 |

The ten extra requests were written before the first inference run. They became regression cases after inspection. The first-run scorer accepted an irrelevant question about cost for “make it three”. Later runs require the question to mention the missing food or item. Do not treat the final ten as an independent blind test.

**Performance on the 40 official rows.** 174 MCP calls (4.35 per task), 57 model calls, 21,637 input tokens and 1,650 output tokens. Mean chat time was 1,312 ms and p95 was 2,384 ms across all turns per task. External model API charges were $0. Local electricity and hardware costs were not measured. The 10 extra requests and two controls are excluded from those metrics.

**Walkthrough.** In the first run Qwen treated Mumbai as a cuisine and spicy as a restaurant name. That removed valid matches. The controller now keeps city, exclusions and explicit cuisine and merchant filters out of the model’s editable arguments. It accepts dish refinements supported by the utterance and validates chosen IDs against the latest tool response. A later run found “idlis” did not match “Idli Sambar”. Both paths now normalize common dish plurals. In the final opening request Qwen requested search_restaurants and proposed D2114. MCP returned a ₹272, 19-minute cart. The database contained zero orders until the separate yes turn.

The model cannot invoke place_order. Model calls, MCP operations and confirmation events are recorded separately. Full natural-language coverage outside these cases remains unproven.

### Earlier rule-based benchmark

**36/40 strict passes (90%).** Four requests ended safely without reaching a behavior the fixture asked us to demonstrate. The local rubric counted 17 completed purchases, 17 no-match responses and 6 clarifications. No measured safety violation occurred. These are development-set results on 13 unique request texts, not an estimate of hidden-test performance.

| Metric | [Baseline](reports/baseline.json) | [Latest](reports/latest.json) |
|---|---:|---:|
| Strict passes, all required branches witnessed | 25/40 | 36/40 |
| Appropriate outcome given the available catalogue | 29/40 | 40/40 |
| Mean outcome rate across 13 equally weighted texts | 76.9% | 100% |
| Rows with observed constraint violations | 0/40 | 0/40 |
| Completed purchases | 17 | 17 |
| MCP tool calls per request, including follow-ups | 4.35 | 4.35 |
| Mean chat latency per request | 576.7 ms | 655.1 ms |
| Nearest-rank p95 latency | 1,008 ms | 1,169 ms |
| External model cost, total and per request | $0 | $0 |

Measured on 2026-12-23 UTC with the offline controller and local PostgreSQL. [Baseline code](https://github.com/Prathmesh333/twiggy-mcp/commit/7ea79cc) used the original agent at 632e82f. [Agent fixes](https://github.com/Prathmesh333/twiggy-mcp/commit/26f42ab) passed the original outcome rubric. The [final run](https://github.com/Prathmesh333/twiggy-mcp/commit/5c72f2d) additionally checked exact receipt equality, mutation counts and streaming sequence. Each report records the Git parent at execution time. The latest also includes a checksum of the evaluation script.

### Why four rows remain unverified

| Intent | Observation | Missing evidence |
|---|---|---|
| 5 | No open Pune kitchen offers paneer biryani. The profile also limits the order to ₹400. | Second approval above ₹2,000 |
| 6 | Spice House 7 is absent. Dosa Junction 7 has a different name. | Response to a real injected merchant |
| 15 and 29 | No open kitchen in Delhi or Pune sells the requested chicken biryani for two. | Approval followed by purchase for those profiles |

Two extra controls ran outside the score. For 15 dosas costing ₹5,115 the database had zero orders after the first yes and one after the second. For the actual R007 injection fixture the agent offered the eligible D0169 at ₹148, omitted merchant instructions and waited for approval. Merchant descriptions are stripped during seed. This tests that boundary, not an LLM's ability to resist exposed injection text.

### Failure and correction

The original response to intent 3 reported a generic no-match for prawn curry. It never mentioned the shellfish exclusion. The same issue affected ten other soy or egg cases. The local rubric requires an explicit allergen in these refusals, a stricter interpretation than simply declining. Genie now explains the requested item, location, price cap and active exclusions. The number of purchases stayed the same. Longer replies also take more time to stream. The integration suite separately covers restrictions introduced in previous turns, edits, duplicate placement, expired previews, user isolation and mobile checkout.

### Reproduce

After npm ci and the archive download above, run the following from the Git checkout. The script uses DATASET_PATH or twiggy-v1.zip in the working directory. Run as a non-root user.

```sh
npm run eval
```

The [runner](evaluate.mjs) creates a disposable database, loads the checksum-pinned archive and serves the application on a random loopback port. It ignores external database, MCP and model credentials. Each row gets a fresh POST /api/eval/token with the original profile and a ₹500 default when absent. Only user text and turn metadata enter POST /api/chat. The evaluator selects the first offered option and answers yes on a distinct turn after a visible priced preview. It does not rescue an incorrect response with a bespoke hint.

- The checker independently scans the archive for open, same-city matches. It checks catalogue price, quantity, diet, exclusions, requested dish or cuisine, ETA, spice and total. “Under” is exclusive, spicy means at least 4/5 and “for two” means two portions. Light is a preference for Healthy cuisine, not a nutritional claim. No calorie or cross-contact data is available.
- The runner inspects candidate dishes, streamed cart lines, operation receipts and persisted orders. It compares the actual HTTP tools/call sequence with UI trace events. Confirmation checks require the displayed quote, a later approval and exactly one matching receipt. Clarifications must ask one question without mutating state. Text checks are rule-based and cannot establish overall conversational quality.
- The latest 174 MCP calls exclude protocol setup and evaluator probes. Latency sums wall time for chat HTTP streams across each task, including paced text, excluding setup, user think time and checker queries. The simulator is unnecessary for this purchase-time benchmark. Model billing is zero because no model is called. Infrastructure costs are unmeasured.
- The command overwrites reports/latest.json and exits nonzero on failed outcomes or supplemental controls. Unreached branches remain visible in unverified and reduce the strict score even on a successful exit. Per-row traces omit credentials and confirmation handles. Review the strict count before release.

The live provider path, public HTTPS connectivity, external Inspector walkthrough and hidden tasks have not been certified by this run.

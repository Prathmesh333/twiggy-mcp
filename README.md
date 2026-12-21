# Twiggy MCP · Genie

**Genie is available locally.** The React web app uses the same authenticated Streamable HTTP MCP endpoint as external assistants. Hosting and the 40-intent evaluation are pending. Design documents also describe future behavior.

## Try Genie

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
- [Intent parsing](intent.ts) handles a finite vocabulary of dishes, filters, edits and approvals. [The controller](genie.ts) executes tools with the official SDK. It streams templated text in chunks. No model key is needed. Optional MODEL_URL (full OpenAI-compatible chat completions URL), MODEL_ID and MODEL_API_KEY enable a read-only fallback for unfamiliar dish requests. This sends the unmatched message to that provider. Keep these variables unset for offline testing. The model cannot authorize writes.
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

[contracts.ts](contracts.ts) defines actual request and response shapes. [commerce.ts](commerce.ts) contains shared policy and transactional checkout. The database locks one user row containing the profile, basket and pending quote. PostgreSQL JSONB stores line snapshots and operation receipts. A consumed confirmation is rejected on replay. Automatic receipt recovery after losing a final response remains pending. Search reads the city's small catalogue in one transaction without pagination. Merchant descriptions are stripped at ingestion. The order simulator runs once per second in the server process.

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
TOKEN=$(curl -fsS "$BASE_URL/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | jq -er .token)
```

Each POST must create a fresh isolated identity and return only `{"token":"..."}`. In MCP Inspector choose Streamable HTTP, URL `$BASE_URL/mcp` with the origin substituted, header `Authorization: Bearer <token>`. Initialize, list tools, call get_menu with `{"restaurant_id":"R001"}`, then add_to_cart with `{"dish_id":"D0001","quantity":1}` and view_cart with `{}`. Expect one ₹343 dosa for this fixture. Preview with `{}`. Only after approval call place_order with `{"confirmation_id":"<returned value>"}`. Use the returned order_id for tracking or early cancellation. Keep tokens and confirmations out of screenshots and Git.



## Build decisions

See [Architecture](ARCHITECTURE.md) for the shared service and safety boundaries. Prioritize a complete Inspector purchase before polishing chat. Next prove edits and refusal in Genie, then measure all 40 requests. Add voice and Hinglish after core tests pass. Defer shared carts because another writer changes both consent and allergen handling. Defer weather because it adds an external dependency without improving safety.

[Official dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) · India AI Open Round 2. Keep the original identifiers. Repository created 2026-12-21 06:46:16 UTC. Compare with the official unlock timestamp before submission.

## Evaluation results

Pending implementation. Report successes / attempts, constraint violations, mean tool calls, latency and cost here with commit, model and run date. A catalogue audit alone cannot establish agent performance.

# Twiggy MCP · Genie

**Backend available locally.** PostgreSQL, authentication, commerce REST and eight MCP tools are implemented. Genie, hosted deployment and agent evaluations are pending. Design documents also describe future behavior.

## Run the backend

Use Node 22.18+, npm and the official dataset. From the repository root in PowerShell run the following.

```powershell
npm ci
$env:DATASET_PATH = Join-Path $env:TEMP 'twiggy-v1.zip'
curl.exe -fsSL https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip -o $env:DATASET_PATH
npm run build
npm test
```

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

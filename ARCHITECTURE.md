# Twiggy architecture

## Public Cloudflare deployment

```text
React storefront → HttpOnly session → /shop/* ─┐
ChatGPT or Claude → OAuth → /mcp ──────────────┼→ Diner → executeTool → account storage
Direct client → personal bearer token → /mcp ──┘
```

The Worker serves the storefront assets and OAuth pages. Each normalized username routes to one SQLite-backed Durable Object. The routing key does not confer access. The website checks a separate session secret against its hash. OAuth tokens carry account context and a grant version. Revoke all increments the version and removes the personal token. The evaluator uses an isolated random identity with a deletion alarm. Guests can read the catalogue but cannot order.

The shared [commerce engine](engine.ts) checks the current basket, profile and confirmation on every placement in a storage transaction. A site edit invalidates the assistant’s quote and vice versa. Changing delivery preferences clears the basket and its quote. Website polling reads receipts directly from the same account and computes the simulated stage from elapsed time. The browser never needs to receive an assistant’s OAuth token. Client tool prompts, OAuth consent and checkout confirmation are three separate decisions.

See [connection instructions and public tests](docs/CONNECT.md). Remaining limitations include city-centre travel estimates, no password recovery and simulated fulfilment.

## Original design and local Genie implementation

The sections below describe the Node/PostgreSQL design. The public Worker uses the account and storage model above.

## One checkout authority

Use TypeScript, React with Vite, Express, official MCP TypeScript SDK and PostgreSQL. Deploy one long-running Node service with managed Postgres. Serve the compiled UI on the same origin. Keep separate commerce, MCP and Genie modules. One deployment simplifies streaming, authentication and transactions. Split processes only if measurements show chat traffic starving checkout.

```text
React chat → POST /api/chat → Genie controller → MCP HTTP client ┐
External assistants ─────────────────────────────────────────────┴→ /mcp
                                                                     ↓
React profile and cart → /api/* → authenticated commerce functions ← tools
                                            ↓
                                       PostgreSQL ← simulator
```

Genie uses an SDK client scoped to the authenticated user. Exchange the browser session internally for a short-lived bearer scoped to the same subject. Fix the MCP origin in server configuration. No model-selected URLs, database access or shared client credentials. REST and MCP invoke the same functions. Never expose a second unrestricted order writer.

## Persistence and identity

- users(id, unique normalized email, password_hash, kind), profiles(user_id PK, address, city, lat, lng, diet, allergens, budget, version). Eval users have no password login. Use Argon2id via a maintained library, generic login errors, throttling, secure HttpOnly SameSite cookies and origin checks on writes.
- sessions(token_digest PK, user_id, scope, expires_at, revoked_at). Generate random opaque secrets, store digests, rotate on login and revoke on logout. Issue personal MCP tokens from authenticated settings. Validate bearer before MCP initialization and on every request. No client-supplied user_id. Reject unknown origins for browser MCP calls.
- restaurants and dishes keyed by source IDs, with indexed city/open and restaurant_id. Preserve ratings, coordinates and labels. Store descriptions separately, outside agent projections. Use integer rupees throughout v1.
- carts(user_id PK, restaurant_id, revision, constraints), lines(user_id, dish_id, quantity) with composite PK. One active restaurant makes the delivery estimate and checkout unambiguous. Require explicit replacement before switching kitchens.
- previews(digest PK, user_id, revision, profile_version, snapshot, expires_at, stage, consumed_at), orders(id, user_id, unique preview_digest, snapshot, status, placed_at), order_events(order_id, sequence, status, at). Freeze names, prices, quantities, total, ETA and destination for receipts. Scope all reads, streams and writes by authenticated owner. Return the same missing response for foreign and unknown IDs.
- conversations(id, user_id, state, revision, pending_preview, last_turn) and turn receipts keyed by conversation and request ID. Serialize turns and deduplicate network retries. Keep secrets server-side. Log tool name, duration and outcome only.

## Confirmation is a transaction

See [lock ordering, state transitions and race tests](docs/CONSISTENCY.md).

previewOrder locks the user's cart and profile, recomputes eligibility and stores a five-minute snapshot with a random 256-bit handle returned once. Editing a cart increments revision even when later reverted. Address, budget and dietary changes increment profile version. A fresh preview supersedes older pending ones.

placeOrder takes the same locks in consistent order, checks owner, stage, expiry and revision, locks relevant catalogue rows, recomputes and compares the quote. Reject closure, changed prices and unsafe lines. Consume the handle, insert one order and initial event, clear cart and advance revision in a single transaction. A lost response can be resolved by looking up the owner's receipt. Replays cannot create another order. A prompt cannot serialize competing requests or invalidate stale quotes.

For totals strictly above ₹2,000, first approval consumes the initial handle and returns SECOND_CONFIRMATION_REQUIRED with a new short-lived handle bound to the same snapshot and original deadline. No order yet. Display the amount again and require a separate affirmative turn. A boolean supplied on the first call cannot skip this step. External MCP clients control their own user interaction. Possession of a handle proves a protocol step, never human presence.

## Delivery

A periodic worker claims due orders with row locks and skips locked rows. Advance one event per transaction through PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. Demo offsets from placement are 15, 30, 60 and 90 seconds. Display simulated time separately from ETA. Recover overdue transitions on restart. cancelOrder locks the same row and permits PLACED or ACCEPTED → CANCELLED only. Terminal states never advance. Replay events after Last-Event-ID over authenticated SSE, fall back to track_order on disconnect.

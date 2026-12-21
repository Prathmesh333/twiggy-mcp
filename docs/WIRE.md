# Client integration reference · proposed

Read with [CONTRACT](../CONTRACT.md). The examples below are proposed payloads. No server is deployed. Example handles and IDs are placeholders.

## Connection lifecycle

1. Obtain an evaluation bearer from the [README](../README.md) or create a personal token in settings. A token is a secret that grants access to one subject. Never send it in a URL, model prompt, analytics event or browser storage.
2. For an SDK client configure Streamable HTTP at the exact HTTPS origin plus /mcp. Supply Authorization on every request. Negotiate a supported protocol version with initialize, then send notifications/initialized. Use the SDK to handle protocol headers and response framing. Send Content-Type application/json and accept both application/json and text/event-stream on POST. Do not confuse the chat event stream with MCP.
3. Call tools/list, follow any nextCursor and compare names and both schema objects with the release snapshot. Construct calls from tools/call and arguments. A JSON-RPC id matches a response to a request. It cannot deduplicate a write.
4. Decode result.structuredContent. The text fallback contains the same serialized envelope. Handle transport, JSON-RPC, validation and domain failures separately. Never parse a successful HTTP response alone as evidence of an order.

## Golden path for intent 1

Use a fresh veg profile, Bengaluru, peanut exclusion, ₹500 default. The explicit request narrows the cart to ₹299. Each line below is the arguments object for the corresponding named tool. Replace angle-bracket values at runtime. The first four lines can run without purchase consent.

```json
[
  {"name":"search_restaurants","arguments":{"min_spice":4,"max_price":299,"max_eta":30,"diet":"veg","exclude":["peanut"]}},
  {"name":"get_menu","arguments":{"restaurant_id":"R085","min_spice":4,"max_price":299,"max_eta":30}},
  {"name":"add_to_cart","arguments":{"dish_id":"D2114","quantity":1,"expected_revision":0,"request_id":"demo-add-1","constraints":{"max_total":299,"max_eta":30,"diet":"veg","exclude":["peanut"],"min_spice":4}}},
  {"name":"view_cart","arguments":{}},
  {"name":"preview_order","arguments":{"expected_revision":1}},
  {"name":"place_order","arguments":{"confirmation_id":"<preview handle>"}},
  {"name":"track_order","arguments":{"order_id":"<receipt ID>"}},
  {"name":"cancel_order","arguments":{"order_id":"<receipt ID>"}}
]
```

This is a sequence for manual testing, never a batch. Stop after preview, display the quote and wait for approval. Cancel only on a separate explicit request during the permitted window. Test delivery on a different order. Search filters alone do not persist across a stateless MCP connection. Pass active request constraints into the first mutation. External clients must supply restrictions stated only in their own chat. Commerce always enforces the stored profile independently.

Expected initial cart and attempted edit failure, shown as separate structured responses.

```json
{"ok":true,"data":{"revision":0,"restaurant_id":null,"lines":[],"total":0,"eta_minutes":null,"constraints":{},"blocking_reasons":[]}}
```

```json
{"ok":false,"error":{"code":"OVER_BUDGET","message":"Two cost ₹544. Your limit is ₹299.","retryable":false}}
```

An empty result is successful search data with restaurants equal to an empty list. A missing menu is NOT_FOUND. An existing closed restaurant may expose a read-only menu marked is_open false. A known but ineligible dish must still fail by direct ID.

## Validation details

| Field | Proposed contract |
|---|---|
| IDs | Case-sensitive R plus three digits or D plus four digits, verify existence after format. Treat order IDs and handles as opaque strings |
| Money, minutes, quantity | Whole JSON numbers, no coercion of strings, nulls or booleans. Positive caps, quantity 1–99 per line after merging. Omit quantity for removal |
| Filters | Spice 1–5 inclusive, min ≤ max, rating 0–5. veg false removes only the search preference. Exclusions deduplicate after normalization |
| Text | Trim and Unicode-normalize lookup keys. Preserve original display names. Exact normalized restaurant name first, never equate a trailing number to the source ID |
| Paging | Opaque cursor bound to subject, filters and catalogue version. Stable final tie-breaker by restaurant ID. Restart search when cursor expires |
| Revision | Nonnegative integer. Require it on Genie writes. For compatibility, external calls may omit it and operate on the latest locked cart |
| request_id | Optional 1–128 printable ASCII characters scoped to subject and operation. Generate once per logical mutation. Reject reuse with different arguments |
| constraints | Optional diet, exclude, max_total, max_eta, min_spice, max_spice. Intersect with active restrictions. Reject empty intersections. Explicitly reset a basket before loosening hard limits |

For REST use snake_case keys, UTF-8 JSON for bodies and repeated query keys for exclusion lists. Route IDs come from path parameters only. Never accept a quoted price, user_id, computed total or status from a caller. Validate at both transport and domain boundaries. Publish schemas and compare them in CI using valid and invalid fixtures for all tools.

## Failure handling

| Observation | Client behavior |
|---|---|
| HTTP 401 | Stop and renew credentials. Never mint another eval user to recover an existing cart |
| HTTP 403 | Check origin and scope. Do not retry automatically |
| HTTP 429 | Honor Retry-After within the turn deadline. Preserve the write key |
| Protocol negotiation or malformed arguments | Surface a client error and inspect the advertised schema. Do not reinterpret as no food found |
| Closed, diet, allergen, price, ETA or different kitchen conflict | Show the reason, retain the cart, ask one relevant question |
| Stale cart or invalid preview | Read current state, show differences and obtain fresh consent. Never silently substitute another handle |
| Timeout after mutation | Reconcile with the original request key or owner receipt. If unknown, show pending and suppress another purchase |
| Cancel too late | Display current order status. Never claim a refund or cancellation |

REST should use 400 for malformed payloads, 404 for absent or foreign resources, 409 for state conflicts and 422 for well-formed policy violations. MCP domain failures set isError true with the error envelope. SECOND_CONFIRMATION_REQUIRED is a successful intermediate state with no order_id.

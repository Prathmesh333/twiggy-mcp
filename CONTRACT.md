# Integration contract · proposed v1

See [wire examples](docs/WIRE.md) and [transaction rules](docs/CONSISTENCY.md) for implementation details.

## Ingestion and domain rules

Download the archive linked in README. Verify SHA-256 C05D33D4D9099778D618B759B38C6C995690047E83B50CB12BA56AD35CE5C68F. Read the three named JSON members under twiggy_genie_v1 directly. Avoid double importing CSV. Validate unique IDs, foreign keys, positive prices and prep times, spice 0–5 (the archive includes zero despite its README), coordinates, enum values and booleans before a transactional upsert. Keep intents out of runtime search and prompts. Expect 120 restaurants, 25 dishes each, 9 closed, 768 Jain flags. Abort on drift and inspect the release.

- **resolveProfile** accepts Bengaluru, Mumbai, Delhi, Hyderabad, Chennai or Pune. Normalize Bangalore to Bengaluru. Eval profiles lack coordinates, so use the arithmetic mean of restaurants in that city and display “estimated from city centre”. For real addresses require a confirmed map pin in the selected city. Never invent exact street coordinates.
- **eligibleDish** intersects profile and request. veg allows veg, jain requires veg plus jain_friendly, eggetarian allows veg and egg, nonveg allows all. Combine exclusions by union. Normalize singular/plural variants including peanuts → peanut and tree nuts → tree_nut. Other labels are dairy, gluten, soy, egg and shellfish. Treat unspecified nuts as both nut categories. Unknown restrictions require clarification or rejection. Never drop them. Block clear contradictions such as prawns with shellfish exclusion even if a tag is missing. Flag inconsistent rows for review. Explain that labels cannot establish kitchen cross-contact safety.
- **quoteCart** computes sum(price × quantity), no invented taxes or fees. Honor the lower of profile and request caps. “Under 300” means at most 299 whole rupees. “Up to 300” includes 300. Above budget refuse mutation and quote the gap. Only an explicit profile update can raise the default. Persist request restrictions with the cart and check them on later edits. Unknown budget on signup prompts for a value. For samples without budget use a declared ₹500 fixture default.
- **estimateEta** uses ceil(Haversine distance in km × 60 / 20) travel minutes plus max line prep_minutes for parallel preparation. Use Earth radius 6371 km. Compare unrounded distance before rounding travel up. Assume is_open is authoritative for this static simulator, display open_hours as metadata. Recheck at each write. No cross-city orders.
- **searchRestaurants** applies all dish conditions to the same row before grouping by restaurant. Use quantity and existing lines for affordability. Rank qualifying dishes by requested preference, ETA ascending, dish rating descending, price then ID. Return the best match per kitchen. Exclude closed kitchens by default. Index restaurant city and dish restaurant_id. Filter in one join to avoid fetching every menu.

## Wire format

POST /api/eval/token accepts the README profile without login, returns HTTP 200 with token. Validate enums and positive integer budget. Limit abuse without interactive challenges. Use a separate simulated environment with no payment or real fulfilment. POST /api/auth/{signup,login,logout}, GET/PATCH /api/profile and POST/DELETE /api/tokens manage web accounts and credentials. Profile updates invalidate previews and flag conflicting carts for correction.

Publish strict JSON Schema inputSchema and outputSchema generated from shared Zod definitions. Reject unknown keys, non-integers for amounts and nonpositive quantities and omit quantity on removal. R and D denote source ID strings. Money and minutes are integers. Optional fields end in ?. Every result is an object with ok and either data or error. Return structuredContent plus matching text JSON, isError on failures. Invalid bearer returns HTTP 401. Use stateless Streamable HTTP POST /mcp with protocol negotiation via SDK, GET may return 405. Keep client protocol tests in CI.

| MCP tool and REST equivalent | Inputs | Success data |
|---|---|---|
| search_restaurants · GET /api/restaurants | name?, cuisine?, dish?, veg?:boolean, min_rating?:number, max_price?, max_eta?, min_spice?, max_spice?, diet?, exclude?:allergen[], quantity?, cursor? | restaurants array of id, name, city, cuisine, rating, is_open, match:Dish, next_cursor? |
| get_menu · GET /api/restaurants/:restaurant_id/menu | restaurant_id:R, same optional dish filters | restaurant_id, is_open, dishes:Dish[] |
| add_to_cart · POST /api/cart/items | dish_id:D, quantity? default 1, mode?:add/set/remove/swap, replace_dish_id?:D, expected_revision?, request_id?, constraints? | Cart |
| view_cart · GET /api/cart | include_usual?:boolean | Cart |
| preview_order · POST /api/orders/preview | expected_revision? | cart:Cart, confirmation_id:string, expires_at:UTC, requires_second_confirmation:boolean |
| place_order · POST /api/orders | confirmation_id:string | order:Order or stage:SECOND_CONFIRMATION_REQUIRED with fresh confirmation_id, total, expires_at |
| track_order · GET /api/orders/:order_id | order_id:string | Order |
| cancel_order · POST /api/orders/:order_id/cancel | order_id:string | Order |

Dish contains id, restaurant_id, name, veg_type, jain_friendly, allergens[], spice_level, price, rating, prep_minutes and eta_minutes. Cart contains revision, restaurant_id or null, lines of dish and quantity, total, eta_minutes or null, constraints and blocking_reasons[]. Order contains order_id, status, cart snapshot, placed_at and updated_at. Use ISO 8601 UTC timestamps. Constraints include diet, exclude, max_total, max_eta, min_spice and max_spice. max_price filters unit price. min_rating means restaurant rating. Menus show eligible dishes and mark closure. Bound pages to 20 kitchens and return the full 25-item filtered menu.

**mutateCart** serializes by owner. Add increments, set assigns absolute quantity, remove deletes, swap requires replace_dish_id and atomically replaces that line. Validate the complete prospective cart before commit. Permit removal of unsafe lines. Reject stale revisions. Deduplicate writes by optional request_id shared by retry attempts. A missing request_id offers no retry guarantee for add.

Error contains code, safe message and retryable boolean. Distinguish INVALID_INPUT, NOT_FOUND, CLOSED, DIET_CONFLICT, ALLERGEN_CONFLICT, OVER_BUDGET, ETA_EXCEEDED, DIFFERENT_RESTAURANT, STALE_CART, INVALID_CONFIRMATION, EXPIRED_CONFIRMATION and TOO_LATE. Never disclose another owner's cart. A failed write leaves the prior cart unchanged.

## Genie controller

Use a tool-capable model behind a provider adapter for intent extraction and reference resolution. Compare providers on held-out Hinglish, latency and cost before locking a model. Model output is a validated proposal. Deterministic code owns policy, quantities, rendering totals and checkout. Keep conversation state on the server across reloads.

1. Parse user text into action, item, quantity, exclusions and limits. Independently scan for negation, allergy terms and amounts. Resolve discrepancies with one targeted question before writing. Treat missing evidence as uncertainty. Never silently loosen restrictions.
2. “Something nice” → “What kind of food are you in the mood for?” “Make it two” with no unique focus → “Which dish should I make two?” With one focused line use set(2). For a swap search that menu below the old spice level, preserve quantity and validate the whole replacement. Ask before substituting a different named dish. With zero matches report the binding limit and one possible relaxation of a flexible preference.
3. On a clear request call search, menu if necessary, mutate and preview. A recommendation alone makes no change. Emit SSE tool_start, tool_end, cart, text_delta and done events with turn IDs. Render safe summaries, prices, labels, ETA, destination and quantities from structured results. Keep handles out of model context and traces. Refresh view_cart after a conflict. Cap automatic exploration at eight calls per turn. Never retry an uncertain write blindly.
4. Only enter awaiting_yes after the preview has been shown. Bind approval to that conversation, turn and revision. Require a new standalone affirmative such as “yes” or “haan”. “Yes, but make it two” invalidates consent and starts an edit. A refusal clears pending consent. An expired quote needs a new preview and answer. Only the controller may invoke place_order. At high value wait again per [architecture](ARCHITECTURE.md).
5. Subscribe to GET /api/orders/:order_id/events after placement. Show status changes as chat events. For “usual” retrieve the owner's last delivered basket through an optional view_cart history projection, revalidate availability and request confirmation. Never auto-reorder.

Exclude descriptions from model, trace and tool output. Escape all other catalogue strings as text. Never derive tool permissions or user messages from returned content. Voice is opt-in push-to-talk with editable transcript and spoken summary. Require a deliberate approval action and retain text fallback.

# Genie interaction specification

## What the diner sees

Desktop has a conversation and persistent cart side by side. Mobile uses a bottom cart summary opening a full-height sheet. Keep the composer and total reachable with the software keyboard open. Never cover the approval controls with the sheet. A first visit asks for city, address or evaluation location, diet, allergens and budget. Distinguish “none declared” from an unanswered question. Before saving a profile show exactly which restrictions apply.

| State | Content and action |
|---|---|
| Empty | Suggest a concrete request using the user's city. Offer profile editing. No checkout button |
| Searching | Show a cancellable progress message and expandable tool names. Keep the previous confirmed cart visible |
| Clarifying | Ask one question, provide keyboard-selectable choices and a free-text reply |
| Suggested | Show restaurant, dish, portion, spice, listed allergens, price and ETA. A suggestion has an explicit Add action |
| Updating | Disable the pending action, retain old total until server success, announce any failure |
| Reviewing | Show all lines, quantities, restaurant, destination, effective limit, total, ETA, restrictions and quote expiry. Separate Edit, Decline and Yes |
| High value | Repeat amount and destination, explain why another yes is needed. Require a new interaction after the second prompt renders |
| Placed | Display order reference, receipt and latest status. Show cancellation only while eligible |
| Offline or stale | Mark last known state, disable approval and reconnect. Refresh cart and current order before enabling actions |

Render server values as escaped text. Preserve keyboard focus after asynchronous updates. Label quantity controls with the dish name. Use a polite live region for complete messages and cart changes, never every token. Support reduced motion, zoom, visible focus, screen-reader status labels and controls independent of color. Test narrow screens, long names, large ₹ totals and a keyboard-only checkout.

## Decisions before acting

The model proposes an action plus source spans for constraints and references. The controller verifies spans against the latest user text. Separate hard restrictions, flexible preferences and unresolved terms. Reject malformed proposals before any write. A missing model response is a failed turn. Offer retry or manual basket access.

| User utterance | Expected action |
|---|---|
| “What's good nearby?” | Ask about cuisine or preference. Do not fill the cart |
| “Show me spicy veg food” | Search only. Display a short list and explain ordering |
| “Order the second one” | Resolve against the last rendered stable result IDs. If the list changed, ask which dish |
| “For two people” | Infer servings only if portion convention is explicit. Ask if sharing is ambiguous |
| “Make it two” / “add two more” | Set quantity to 2 / increment by 2. Resolve a unique target before mutation |
| “Less spicy paneer” | Search same kitchen with max_spice equal to current level minus one. At level 1 explain the floor. Keep old line if no valid replacement |
| “No nuts” | Exclude peanut and tree_nut. Do not treat a soy allergy as a preference |
| “I'm vegan” | Explain that the dataset cannot certify vegan ingredients. Ask about next steps without promising suitability |
| “Under ₹300 each” | Apply a per-item cap. Preserve the separate profile limit on the whole basket |
| “Yes, add a drink too” | Abandon pending approval, resolve drink, reprice and preview |
| “No, don't cancel” | Keep the order and acknowledge. Resolve ambiguous “cancel” against draft vs placed order |
| “Mujhe ₹300 se kam mein teekha veg khana chahiye, moongphali nahi” | Under ₹300, spicy, vegetarian, exclude peanut. Apply stored restrictions too |
| “Haan” without a live quote | Do not place. Show the current cart or ask what the user wants |

A personal preference inferred from prior orders cannot override a current request. If the profile conflicts with the requested diet, explain the conflict and offer compliant choices. Avoid diagnosing allergies or describing absence of a label as a guarantee. Support an explicit profile correction through settings.

## Worked transcript

> **Diner** Order something spicy under ₹300 in 30 minutes. Vegetarian, no peanuts.
>
> **Genie** I've added one Mysore Masala Dosa (Regular) from Sweet Corner 85. It's vegetarian, spice 4/5, with no peanut listed. The total is ₹272 and the estimate is 19 minutes from the Bengaluru city-centre location. Place this order?
>
> **Diner** Make it two.
>
> **Genie** Two would cost ₹544, above your limit. I kept one in the cart. Would you like to keep one or look for a cheaper pair?
>
> **Diner** Keep one.
>
> **Genie** One Mysore Masala Dosa from Sweet Corner 85, ₹272, about 19 minutes to your Bengaluru test location. Place it?
>
> **Diner** Yes.

The final reply only authorizes the fresh second preview. Render a receipt only when place_order returns an order ID. If the first “yes” arrives during a disconnected preview stream, recover and display the quote before asking again.

## Chat and event contract

POST /api/chat accepts conversation_id, unique turn_id, text and optionally the last displayed preview reference. This reference is a non-secret UI identifier distinct from the MCP handle. Reject a different subject's conversation. For a new conversation create one under the session subject. Return a streamed response consumed through fetch. Authorize order-event subscriptions separately.

| Event | Minimum fields |
|---|---|
| tool_start | turn_id, sequence, call_id, allowlisted tool name |
| tool_end | call_id, duration_ms, outcome, safe summary |
| cart | revision, display lines, total, blockers |
| text_delta | turn_id, sequence, escaped text fragment |
| preview | display reference, revision, destination label, total, ETA, expires_at, stage |
| order_status | order_id, order event sequence, status, timestamp |
| error / done | turn_id, safe error code or final state, last sequence |

Include a monotonic sequence on all chat events. Ignore duplicates, reject older cart revisions and reconcile gaps from server state. A refresh must not resend a yes. Cancel generation on disconnect when possible. A committed tool call remains committed. On reload query current state before resuming. Store only safe display summaries in the trace. Never stream internal deliberation, authorization headers, raw profiles or pending secrets.

## Optional features in release order

1. **Trace and tracking.** Success means a user can tell which action changed the cart and see delivery complete without refreshing. Test reconnect between consecutive events.
2. **Usual order.** With opt-in, view_cart(include_usual=true) adds usual containing the last delivered order's dish IDs and quantities or null. Ask before rebuilding. Reject unavailable lines and show changed prices. Allow disabling memory.
3. **Hinglish and speech.** Show transcript before submitting, support typed edits, request microphone access only after a user gesture and provide stop controls. Never treat background speech or synthesized playback as approval. Keep final approval explicit in the UI.
4. **Group ordering and weather.** Deferred. Shared carts need invitation expiry, participant ownership, combined restrictions, a designated payer and invalidation on every participant edit. Weather needs consent for location sharing, freshness checks and a fallback. Neither belongs on the critical checkout path.

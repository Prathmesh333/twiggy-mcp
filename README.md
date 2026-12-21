# Twiggy MCP · Genie

**Design stage.** This repository currently specifies the build. No live endpoint, MCP client certification or agent scores yet.

**New here?** [Run the catalogue audit and follow a single order](docs/START.md). This is the only runnable check in the repository today.

Genie helps a diner find one meal that fits their constraints and see exactly what they are about to order. The same cart should open in a third-party MCP assistant and in Twiggy. Every suggestion should explain the delivered total, estimated arrival and relevant dietary labels. A near miss should say which constraint failed and ask which flexible preference can change.

## First demo

Start with a Bengaluru vegetarian profile avoiding peanuts. Ask for spicy food under ₹300 within 30 minutes. Show the matching dish, price and ETA or explain why nothing qualifies. Ask for two. Recalculate the whole cart and preserve the original if the change exceeds the cap. Preview, edit, show that the old confirmation fails, approve the current preview and watch delivery progress. Repeat from an external MCP client with the same account.

## Evaluator entry point (planned)

Set BASE_URL to the deployed HTTPS origin. Run in a POSIX shell with curl and jq.

```sh
TOKEN=$(curl -fsS "$BASE_URL/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | jq -er .token)
```

Each POST must create a fresh isolated identity and return only `{"token":"..."}`. In MCP Inspector choose Streamable HTTP, URL `$BASE_URL/mcp` with the origin substituted, header `Authorization: Bearer <token>`. Initialize, list tools, call get_menu with `{"restaurant_id":"R001"}`, then add_to_cart with `{"dish_id":"D0001","quantity":1}` and view_cart with `{}`. Expect one ₹343 dosa for this fixture. Preview with `{}`. Only after approval call place_order with `{"confirmation_id":"<returned value>"}`. Use the returned order_id for tracking or early cancellation. Keep tokens and confirmations out of screenshots and Git.

[Tool schemas and Genie behavior](CONTRACT.md) · [Build sequence, tests and release gates](DELIVERY.md)

## Build decisions

See [Architecture](ARCHITECTURE.md) for the shared service and safety boundaries. Prioritize a complete Inspector purchase before polishing chat. Next prove edits and refusal in Genie, then measure all 40 requests. Add voice and Hinglish after core tests pass. Defer shared carts because another writer changes both consent and allergen handling. Defer weather because it adds an external dependency without improving safety.

[Official dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) · India AI Open Round 2. Keep the original identifiers. Repository created 2026-12-21 06:46:16 UTC. Compare with the official unlock timestamp before submission.

## Evaluation results

Pending implementation. Report successes / attempts, constraint violations, mean tool calls, latency and cost here with commit, model and run date. A catalogue audit alone cannot establish agent performance.

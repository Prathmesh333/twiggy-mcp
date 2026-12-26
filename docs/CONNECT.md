# Connect an assistant to Twiggy

Use **Streamable HTTP** at `https://twiggy-genie-mcp.shortlistd.workers.dev/mcp`. The assistant supplies the model. No local service, model key or tunnel is needed. Opening the MCP URL in a browser is not a connection test. Visit the [demo sign-in page](https://twiggy-genie-mcp.shortlistd.workers.dev/) for accounts and a manual token.

## Choose a client

- **ChatGPT**. In the web app, open Plugins → Add → Add custom MCP server. Set the name to Twiggy, select Server URL and paste the endpoint above. Choose OAuth. Review the risk notice, then select Create as a plugin → Continue to Twiggy. Verify the return host is chatgpt.com. Sign in with a demo pair, allow access and open Twiggy → Try in chat. Menu names and availability can vary by account. [OpenAI setup and plan restrictions](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
- **Claude**. Open Plugins → Explore → Add → Add custom connector. Paste the remote URL and select Continue. Replace the suggested name with Twiggy. Keep OAuth and automatic registration (DCR), then select Add. Verify the return host is claude.ai before signing in. Check that the plugin shows Connected and lists four read-only tools and four tools that can change state. Managed workspaces may require an owner to add it. Enable the connector for the conversation. [Anthropic setup](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
- **Other clients**. Use OAuth with dynamic registration and PKCE, or set the HTTP header `Authorization: Bearer <token>`. Obtain a token from the sign-in page or the README evaluator example. Never paste it into chat or put it in a URL. A client supporting only local stdio cannot connect directly.

On the Twiggy consent page verify the callback host before entering a public demo pair. Choose Allow access. Cancel if the host is unexpected. Every sign-in creates a new simulation, even with the same ID. Keep the same connection for multi-turn tests. Reconnect after 24 hours. A demo login is a profile selector, never proof of identity.

| ID | Public password | City | Diet | Exclude | Budget |
|---|---|---|---|---|---:|
| asha | veg123 | Bengaluru | veg | peanut | ₹500 |
| raj | jain123 | Mumbai | Jain | — | ₹700 |
| noor | egg123 | Delhi | eggetarian | soy | ₹600 |
| sam | food123 | Hyderabad | nonveg | — | ₹3,500 |
| kavi | veg456 | Chennai | veg | dairy | ₹450 |
| dev | food456 | Pune | nonveg | shellfish | ₹800 |

## Demonstrate a conversation

1. As Asha ask “Find a spicy vegetarian dish under ₹300 with no peanuts within 30 minutes. Show the ETA and price. Ask before changing my constraints.” A valid no-match is possible. Use max_total 299 for strictly under ₹300.
2. “Add the first option. Show me the basket.” Then “Make it two if it fits my original budget.” The server checks the full basket. Request-specific limits must be passed in add_to_cart.constraints. Search filters alone do not change a profile.
3. “Preview my order. Wait for my approval.” Check quantities, total, ETA and restaurant before saying yes. Check track_order. Try cancellation before 30 seconds.
4. As Sam, build a basket above ₹2,000 within ₹3,500. The first approved placement returns SECOND_CONFIRMATION_REQUIRED. Display the total again and obtain a separate yes before submitting the new ID.

Refresh the tool list after updating a connection. Search, menu, cart viewing and tracking are marked read-only. Cart edits, previews, placement and cancellation change state. A new preview invalidates the previous confirmation. These hints help clients decide when to prompt. They grant no permissions.

Keep tool approvals enabled, particularly for place_order and cancel_order. The server enforces five-minute, single-use, cart-bound confirmations. An external assistant controls the chat and can call both tools itself. The API cannot prove a human said yes. A production checkout should require independent approval on a trusted screen.

## Live client checks

**ChatGPT web passed.** A private OAuth plugin used the Asha demo profile. The request was to add the fastest spicy vegetarian dish under ₹300 without peanuts and within 30 minutes, preview it and wait. ChatGPT showed a regular Mysore Masala Dosa from Sweet Corner 85 at ₹272, 19 minutes and spice 4/5. It waited for a second message approving that basket. ChatGPT then showed Twiggy usage, a receipt ID and a tracked status of PLACED. A later read-only tracking request returned DELIVERED for the identical receipt ID. This was one simulated order. No chat links, credentials or receipt IDs are published.

**Claude web passed through delivery.** The Asha demo in Bengaluru returned one regular Mysore Masala Dosa from Sweet Corner 85 for ₹272, spice 4/5, ETA 19 minutes. Claude showed the preview and waited for a separate yes. After approval it returned PLACED, then ACCEPTED with the same receipt and a ₹0 cart. A final track_order call returned DELIVERED for that same receipt. If the client pauses after a menu lookup, check the ongoing conversation and cart before retrying an edit. The test account allowed one custom connector.

## Public deployment and verification

The Worker bundles a validated, description-free catalogue. A SQLite-backed Durable Object holds public demo templates. Separate objects hold each session's basket, quote and orders. A transaction serializes checkout. Order status is computed on read from placement time at 15, 30, 60 and 90 seconds. Cancellation is persisted. A storage alarm deletes session data after one day. OAuth metadata and grants use separate Cloudflare KV storage. See [Cloudflare authorization](https://developers.cloudflare.com/agents/model-context-protocol/protocol/authorization/).

To reproduce, use Node 24.22.1 or newer in the 24 series, Chrome, npm ci and the original ZIP at DATASET_PATH. Authenticate Wrangler. For a fork, create your own OAUTH_KV namespace, update wrangler.jsonc, and replace the deployed origin in edge/connect.ts and the edge test scripts. Review the target before deploying.

- npm run edge:build validates the dataset and type-checks the Worker.
- npm run edge:deploy rebuilds and publishes it. The generated catalogue stays out of Git.
- npm run edge:test uses the official Inspector CLI against the public endpoint. Allow several minutes including the 91-second delivery wait. It creates simulated orders.
- npm run edge:race checks duplicate edits, conflicting retries and stale previews, then races four placements against one confirmation. The live run produced one simulated order and three rejections. The script cancels the order.
- npm run edge:auth uses Chrome with an intercepted test callback and checks six accounts. No vendor account or live payment is involved.

Verified on the public service with all eight tools, schema discovery, missing auth, allergy, diet, budget, isolation, invalid and replayed confirmations, cancellation, high-value approval and delivery. Browser checks covered registration, denial, consent, PKCE exchange, immediate refresh and a cart read using the renewed access token. All three public suites passed. The browser initially rejected consent submissions because the referrer policy removed the origin. Sending the origin alone fixed the form without disabling validation. Refresh after natural access-token expiry remains unverified. The README's 40-intent model scores are separate local measurements.

## Scope and next steps

This public deployment covers the connector and its demo identities. The standalone Genie UI, persistent customer signup, address editing and full commerce REST API remain in the Node application. A submission requiring public Genie still needs those hosted. There are no live kitchens, courier locations, payments or allergy guarantees.

For a food-delivery product, prioritize a trusted checkout page with address, delivery fee, tax and price changes bound to the quote. Then add kitchen inventory reservations, merchant acceptance and refund handling, rider status events and a support timeline. Require verified customer accounts, explicit consent for retained addresses and a separate production environment before adding any real transactions. Keep the public evaluator and demo passwords out of that environment.

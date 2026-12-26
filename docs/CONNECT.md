# Connect an assistant to Twiggy

Use **Streamable HTTP** at `https://twiggy-genie-mcp.shortlistd.workers.dev/mcp`. The assistant supplies the model. No local service, model key or tunnel is needed. Opening the MCP URL in a browser is not a connection test. [Register](https://twiggy-genie-mcp.shortlistd.workers.dev/signup) with a unique username, password, delivery area, diet, budget and allergens. Use a neighbourhood for this simulation. ETA uses the city centre. There is no password recovery yet. Use a password manager.

Open the [storefront](https://twiggy-genie-mcp.shortlistd.workers.dev/) and sign into that account in each assistant. If you used the earlier demo profiles, disconnect the old Twiggy integration and reconnect. Old public sessions cannot be safely attributed to any individual. There is no need to disconnect other integrations.

## Why does it ask for permission?

Twiggy runs on a workers.dev address. The authorization page there belongs to Twiggy. Check the callback host and account before allowing access. Signing in and granting access serve separate purposes. A signed-in browser skips the password step. The client can refresh its one-hour access token for up to 30 days per grant configuration. Assistant tool approval prompts belong to the assistant. The order preview and approval remain separate from both.

Browser sessions last up to 14 days. Signing out ends that browser session. In Manage assistants, revoke all access to invalidate OAuth permissions and personal tokens together. Reconnect to grant access again.

## Choose a client

- **ChatGPT**. In the web app, open Plugins → Add → Add custom MCP server. Set the name to Twiggy, select Server URL and paste the endpoint above. Choose OAuth. Review the risk notice, then select Create as a plugin → Continue to Twiggy. Verify the return host is chatgpt.com. Sign in with your Twiggy credentials, allow access and open Twiggy → Try in chat. Menu names and availability can vary by account. [OpenAI setup and plan restrictions](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
- **Claude**. Open Plugins → Explore → Add → Add custom connector. Paste the remote URL and select Continue. Replace the suggested name with Twiggy. Keep OAuth and automatic registration (DCR), then select Add. Verify the return host is claude.ai before signing in. Check that the plugin shows Connected and lists four read-only tools and four tools that can change state. Managed workspaces may require an owner to add it. Enable the connector for the conversation. [Anthropic setup](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
- **Other clients**. Use OAuth with dynamic registration and PKCE, or set the HTTP header `Authorization: Bearer <token>`. Generate a [personal token](https://twiggy-genie-mcp.shortlistd.workers.dev/personal-token) after signing in. It expires in 30 days. Creating another replaces it. The evaluator endpoint creates a different isolated identity. Never paste it into chat or put it in a URL. A client supporting only local stdio cannot connect directly.

## Demonstrate a conversation

1. With a vegetarian Bengaluru profile excluding peanuts, ask “Find a spicy vegetarian dish under ₹300 with no peanuts within 30 minutes. Show the ETA and price. Ask before changing my constraints.” A valid no-match is possible. Use max_total 299 for strictly under ₹300.
2. “Add the first option. Show me the basket.” Then “Make it two if it fits my original budget.” The server checks the full basket. Request-specific limits must be passed in add_to_cart.constraints. Search filters alone do not change a profile.
3. “Preview my order. Wait for my approval.” Check quantities, total, ETA and restaurant before saying yes. Check track_order. Try cancellation before 30 seconds.
4. With a ₹3,500 budget, build a basket above ₹2,000 within ₹3,500. The first approved placement returns SECOND_CONFIRMATION_REQUIRED. Display the total again and obtain a separate yes before submitting the new ID.

Refresh the tool list after updating a connection. Search, menu, cart viewing and tracking are marked read-only. Cart edits, previews, placement and cancellation change state. A new preview invalidates the previous confirmation. These hints help clients decide when to prompt. They grant no permissions.

Keep tool approvals enabled, particularly for place_order and cancel_order. The server enforces five-minute, single-use, cart-bound confirmations. An external assistant controls the chat and can call both tools itself. The API cannot prove a human said yes. A production checkout should require independent approval on a trusted screen.

## Live client checks

These client conversations used the earlier isolated sessions. The registered-account tests below use a separate OAuth test client.

**ChatGPT web passed.** A private OAuth plugin used the vegetarian test profile. The request was to add the fastest spicy vegetarian dish under ₹300 without peanuts and within 30 minutes, preview it and wait. ChatGPT showed a regular Mysore Masala Dosa from Sweet Corner 85 at ₹272, 19 minutes and spice 4/5. It waited for a second message approving that basket. ChatGPT then showed Twiggy usage, a receipt ID and a tracked status of PLACED. A later read-only tracking request returned DELIVERED for the identical receipt ID. This was one simulated order. No chat links, credentials or receipt IDs are published.

**Claude web passed through delivery.** The vegetarian test profile in Bengaluru returned one regular Mysore Masala Dosa from Sweet Corner 85 for ₹272, spice 4/5, ETA 19 minutes. Claude showed the preview and waited for a separate yes. After approval it returned PLACED, then ACCEPTED with the same receipt and a ₹0 cart. A final track_order call returned DELIVERED for that same receipt. If the client pauses after a menu lookup, check the ongoing conversation and cart before retrying an edit. The test account allowed one custom connector.

## Public deployment and verification

The Worker hosts the React storefront and the eight MCP tools. A SQLite-backed Durable Object holds each account. Passwords use salted bcrypt hashes. The browser holds a Secure HttpOnly cookie. Assistant OAuth grants resolve to the same account. The public evaluator is separate and expires after 24 hours. The shared checkout transaction records whether an order came from MCP or the website. Orders shows the latest 25 receipts and polls while visible every 4.5 seconds. The simulator derives status from elapsed time at 15, 30, 60 and 90 seconds. Cancellation closes at 30 seconds. [Photo credits](../storefront/PHOTOS.md).

To reproduce, use Node 24.22.1 or newer in the 24 series, Chrome, npm ci and the original ZIP at DATASET_PATH. Authenticate Wrangler. For a fork, create your own OAUTH_KV namespace, update wrangler.jsonc, and replace the deployed origin in edge/connect.ts and the edge test scripts. Review the target before deploying.

- npm run edge:build validates the dataset and type-checks the Worker.
- npm run edge:deploy rebuilds and publishes it. The generated catalogue stays out of Git.
- npm run edge:test uses the official Inspector CLI against the public endpoint. Allow several minutes including the 91-second delivery wait. It creates simulated orders.
- npm run edge:race checks duplicate edits, conflicting retries and stale previews, then races four placements against one confirmation. The live run produced one simulated order and three rejections. The script cancels the order.
- npm run edge:auth checks OAuth registration, consent, denial, refresh, account sign-in, logout, profile changes and personal token revocation.
- npm run shop:test exercises search, exact dish selection, checkout, cancellation and reload at 390 and 1360 pixels.
- npm run shop:sync registers an account and uses independent browser contexts for the website and OAuth client. It checks a cart edit in each direction, matching receipts, isolation and delivery. The scripts create random test accounts, never publish their passwords and do not use paid orders.

## Scope

The public site uses the supplied catalogue. Its photos illustrate cuisines. There are no actual payments, courier dispatches or allergy guarantees. The separate Genie chat, PostgreSQL implementation and full REST API remain local. Before production use, add verified account recovery, a data retention policy, inventory reservation, delivery pricing, real address validation and an independent payment confirmation screen.

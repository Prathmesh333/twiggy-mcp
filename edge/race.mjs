import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const origin = "https://twiggy-genie-mcp.shortlistd.workers.dev";
const response = await fetch(origin + "/api/eval/token", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    city: "Bengaluru",
    budget: 1500,
    diet: "veg",
    allergens: ["peanut"],
  }),
});
assert.equal(response.status, 200);
const { token } = await response.json();
const client = new Client({ name: "checkout-race", version: "1" });
await client.connect(
  new StreamableHTTPClientTransport(new URL(origin + "/mcp"), {
    requestInit: { headers: { Authorization: "Bearer " + token } },
  }),
);
async function invoke(name, args = {}) {
  return (await client.callTool({ name, arguments: args })).structuredContent;
}
async function ok(name, args) {
  const r = await invoke(name, args);
  assert.equal(r.ok, true, r.error?.code);
  return r.data;
}
try {
  const dish_id = (await ok("search_restaurants", { max_price: 300 }))
    .restaurants[0].match.id;
  const edit = {
    dish_id,
    request_id: crypto.randomUUID(),
    expected_revision: 0,
  };
  const [a, b] = await Promise.all([
    ok("add_to_cart", edit),
    ok("add_to_cart", edit),
  ]);
  assert.deepEqual(a, b);
  assert.equal(a.lines[0].quantity, 1);
  assert.equal(
    (await invoke("add_to_cart", { ...edit, quantity: 2 })).error.code,
    "IDEMPOTENCY_CONFLICT",
  );
  const old = await ok("preview_order");
  await ok("add_to_cart", {
    dish_id,
    mode: "set",
    quantity: 2,
    expected_revision: a.revision,
  });
  assert.equal(
    (await invoke("place_order", { confirmation_id: old.confirmation_id }))
      .error.code,
    "INVALID_CONFIRMATION",
  );
  assert.equal(
    (await invoke("preview_order", { expected_revision: a.revision })).error
      .code,
    "STALE_CART",
  );
  const { confirmation_id } = await ok("preview_order");
  const results = await Promise.all(
    Array.from({ length: 4 }, () => invoke("place_order", { confirmation_id })),
  );
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(
    results.filter((r) => r.error?.code === "INVALID_CONFIRMATION").length,
    3,
  );
  assert.equal((await ok("view_cart")).lines.length, 0);
  const { order_id } = results.find((r) => r.ok).data.order;
  assert.equal((await ok("cancel_order", { order_id })).status, "CANCELLED");
  console.log(
    "Duplicate edit, stale cart, invalidated preview and four concurrent placements passed",
  );
} finally {
  await client.close();
}

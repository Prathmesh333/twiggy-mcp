import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
const origin = "https://twiggy-genie-mcp.shortlistd.workers.dev";
const endpoint = origin + "/mcp";
async function issue(budget = 500) {
  const r = await fetch(origin + "/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      budget,
      diet: "veg",
      city: "Bengaluru",
      allergens: ["peanut"],
    }),
  });
  assert.equal(r.status, 200);
  return (await r.json()).token;
}
function inspector(token) {
  return (name, args = {}, error) => {
    const result = spawnSync(
      process.execPath,
      [
        "node_modules/@modelcontextprotocol/inspector/clients/launcher/build/index.js",
        "--cli",
        endpoint,
        "--transport",
        "http",
        "--header",
        "Authorization: Bearer " + token,
        "--method",
        ...(name ? ["tools/call", "--tool-name", name] : ["tools/list"]),
        ...Object.entries(args).flatMap(([k, v]) => [
          "--tool-arg",
          k + "=" + v,
        ]),
      ],
      { encoding: "utf8", timeout: 45000, maxBuffer: 4000000 },
    );
    if (!result.stdout.trim().startsWith("{"))
      throw Error(result.stderr.replaceAll(token, "[token]").slice(-320));
    const r = JSON.parse(result.stdout);
    if (!name) {
      assert.equal(r.tools.length, 8);
      for (const { name, annotations } of r.tools) {
        const read = [
          "search_restaurants",
          "get_menu",
          "view_cart",
          "track_order",
        ].includes(name);
        assert.equal(annotations.readOnlyHint, read, name);
        assert.equal(annotations.destructiveHint, !read, name);
        assert.equal(annotations.openWorldHint, false, name);
      }
      assert.ok(r.tools.every((t) => t.inputSchema && t.outputSchema));
      return;
    }
    const s = r.structuredContent;
    assert.equal(s.error?.code, error, name + " " + JSON.stringify(s.error));
    assert.equal(s.ok, !error);
    console.log(name, error ?? "OK");
    return s.data;
  };
}
assert.equal(
  (
    await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    })
  ).status,
  401,
);
const call = inspector(await issue()),
  other = inspector(await issue(5000));
call();
const { match, id } = call("search_restaurants", { max_total: 300 })
  .restaurants[0];
assert.ok(
  match.price <= 300 &&
    match.veg_type === "veg" &&
    !match.allergens.includes("peanut"),
);
assert.ok(
  call("get_menu", { restaurant_id: id }).dishes.some((d) => d.id === match.id),
);
call("add_to_cart", { dish_id: "D0010" }, "ALLERGEN_CONFLICT");
call("add_to_cart", { dish_id: "D0002" }, "DIET_CONFLICT");
const dish_id = match.id;
call("add_to_cart", { dish_id, quantity: 99 }, "OVER_BUDGET");
call("add_to_cart", { dish_id });
assert.equal(other("view_cart").total, 0);
call("place_order", { confirmation_id: "invalid" }, "INVALID_CONFIRMATION");
const { confirmation_id } = call("preview_order");
const {
  order: { order_id },
} = call("place_order", { confirmation_id });
assert.ok(
  ["PLACED", "ACCEPTED"].includes(call("track_order", { order_id }).status),
);
assert.equal(call("cancel_order", { order_id }).status, "CANCELLED");
other("track_order", { order_id }, "NOT_FOUND");
call("place_order", { confirmation_id }, "INVALID_CONFIRMATION");
other("add_to_cart", { dish_id, quantity: Math.floor(2000 / match.price) + 1 });
const quote = other("preview_order");
assert.equal(quote.requires_second_confirmation, true);
const second = other("place_order", { confirmation_id: quote.confirmation_id });
assert.equal(second.stage, "SECOND_CONFIRMATION_REQUIRED");
const placed = other("place_order", {
  confirmation_id: second.confirmation_id,
});
await new Promise((resolve) => setTimeout(resolve, 91000));
assert.equal(
  other("track_order", { order_id: placed.order.order_id }).status,
  "DELIVERED",
);
console.log("Public Inspector checks passed");

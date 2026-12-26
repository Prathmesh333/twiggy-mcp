import assert from "node:assert/strict";
const origin = "https://twiggy-genie-mcp.shortlistd.workers.dev";
async function login(id, password, status = 200) {
  const r = await fetch(origin + "/api/demo/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, password }),
  });
  assert.equal(r.status, status, id);
  if (r.ok) return (await r.json()).token;
}
async function tool(token, name, args = {}) {
  const r = await fetch(origin + "/mcp", {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  assert.equal(r.status, 200);
  const result = (await r.json()).result.structuredContent;
  assert.ok(result.ok, name);
  return result.data;
}
await login("asha", "invalid", 401);
for (const [id, password, city] of [
  ["asha", "veg123", "Bengaluru"],
  ["raj", "jain123", "Mumbai"],
  ["noor", "egg123", "Delhi"],
  ["sam", "food123", "Hyderabad"],
  ["kavi", "veg456", "Chennai"],
  ["dev", "food456", "Pune"],
]) {
  const t = await login(id, password);
  const { restaurants } = await tool(t, "search_restaurants");
  assert.ok(
    restaurants.length && restaurants.every((r) => r.city === city),
    city,
  );
  if (id === "asha") {
    await tool(t, "add_to_cart", { dish_id: restaurants[0].match.id });
    assert.equal((await tool(t, "view_cart")).lines.length, 1);
    const fresh = await login(id, password);
    assert.equal((await tool(fresh, "view_cart")).lines.length, 0);
  }
  console.log(city, "passed");
}

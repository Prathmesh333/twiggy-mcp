import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import Embedded from "embedded-postgres";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rm } from "node:fs/promises";
const databaseDir = mkdtempSync(join(tmpdir(), "twiggy-"));
import { app } from "./app.js";
import { pool, secret, migrate, seed } from "./db.js";
const password = secret(),
  port = 24000 + Math.floor(Math.random() * 10000);
const pg = new Embedded({
  databaseDir,
  port,
  password,
  persistent: true,
  onLog: () => {},
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
});
process.env.DATABASE_URL = `postgres://postgres:${password}@127.0.0.1:${port}/postgres`;
const db = pool();
const server = app(db).listen(0, "127.0.0.1");
let url: string;
before(async () => {
  await pg.initialise();
  await pg.start();
  const addr = server.address();
  assert(addr && typeof addr !== "string");
  url = "http://127.0.0.1:" + addr.port;
  for (let i = 0; i < 2; i++) {
    await migrate(db);
    await seed(db);
  }
});
after(async () => {
  server.close();
  await db.end();
  await pg.stop();
  assert(databaseDir.startsWith(join(tmpdir(), "twiggy-")));
  await rm(databaseDir, { recursive: true, maxRetries: 10, retryDelay: 200 });
});
async function api(
  path: string,
  token = "",
  body?: unknown,
  method = body ? "POST" : "GET",
) {
  const response = await fetch(url + "/api/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
  });
  return {
    status: response.status,
    ...(response.status === 204 ? {} : ((await response.json()) as any)),
  };
}
const fixture = {
  diet: "veg",
  city: "Bengaluru",
  budget: 500,
  allergens: ["peanuts"],
};
const mint = async (p = {}) =>
  (await api("eval/token", "", { ...fixture, ...p })).token as string;
test("repeatable seed, isolated identities and normalized profile", async () => {
  assert.equal(
    (await db.query("select count(*) from dishes")).rows[0].count,
    "3000",
  );
  const a = await mint(),
    b = await mint();
  assert.notEqual(a, b);
  assert.deepEqual((await api("profile", a)).allergens, ["peanut"]);
  await api("profile", a, { budget: 99 }, "PATCH");
  assert.equal((await api("profile", b)).budget, 500);
  assert.equal((await api("profile")).status, 401);
  assert.equal(
    (await api("eval/token", "", { ...fixture, allergens: ["unknown"] }))
      .status,
    400,
  );
});
test("signup login and revocation", async () => {
  const creds = { email: "demo@example.org", password: secret() };
  const a = await api("auth/signup", "", {
    ...creds,
    profile: { ...fixture, address: "Test", lat: 13, lng: 77.5 },
  });
  assert.ok(a.token);
  assert.equal(
    (await api("auth/login", "", { ...creds, password: secret() })).status,
    401,
  );
  const { token } = await api("auth/login", "", creds);
  assert.equal((await api("profile", token)).address, "Test");
  await api("auth/logout", token, {});
  assert.equal((await api("profile", token)).status, 401);
});
import { tick } from "./commerce.js";
const add = (t: string, dish_id: string, opts = {}) =>
  api("cart/items", t, { dish_id, ...opts });
const preview = (t: string) => api("orders/preview", t, {});
const place = (t: string, confirmation_id: string) =>
  api("orders", t, { confirmation_id });
test("catalogue and direct policy checks", async () => {
  const t = await mint();
  const r = await api(
    "restaurants?min_spice=4&max_price=299&max_eta=30&veg=true",
    t,
  );
  assert.equal(r.data.restaurants[0].match.id, "D2114");
  assert.equal(r.data.restaurants[0].match.eta_minutes, 19);
  assert(!JSON.stringify(r).includes("description"));
  assert.equal((await add(t, "D0002")).error.code, "DIET_CONFLICT");
  assert.equal((await add(t, "D0010")).error.code, "ALLERGEN_CONFLICT");
  assert.equal(
    (await add(await mint({ diet: "jain" }), "D0001")).error.code,
    "DIET_CONFLICT",
  );
  assert.equal(
    (
      await add(t, "D2114", {
        constraints: { max_total: 299 },
        request_id: "a",
      })
    ).data.total,
    272,
  );
  assert.equal(
    (
      await add(t, "D2114", {
        constraints: { max_total: 299 },
        request_id: "a",
      })
    ).data.total,
    272,
  );
  assert.equal((await add(t, "D2114")).error.code, "OVER_BUDGET");
  assert.equal((await api("cart", t)).data.revision, 1);
});
test("supersession, isolation, race and cancellation", async () => {
  const t = await mint(),
    other = await mint();
  await add(t, "D0001");
  const old = (await preview(t)).data.confirmation_id;
  const key = (await preview(t)).data.confirmation_id;
  assert.equal((await place(t, old)).status, 409);
  assert.equal((await place(other, key)).status, 409);
  const results = await Promise.all([place(t, key), place(t, key)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const path = "orders/" + results.find((r) => r.ok).data.order.order_id;
  assert.equal((await api(path, other)).status, 404);
  assert.equal((await api(path + "/cancel", t, {})).data.status, "CANCELLED");
  assert.equal((await api("cart", t)).data.total, 0);
});
test("high value needs two handles and simulator reaches delivery", async () => {
  const t = await mint({ budget: 4000 });
  await add(t, "D0001", { quantity: 6 });
  const first = (await preview(t)).data.confirmation_id;
  const challenge = (await place(t, first)).data;
  assert.equal(challenge.stage, "SECOND_CONFIRMATION_REQUIRED");
  assert.equal((await place(t, first)).status, 409);
  const id = (await place(t, challenge.confirmation_id)).data.order.order_id;
  await db.query(
    "update orders set placed_at=now()-interval '100 seconds' where id=$1",
    [id],
  );
  for (const status of [
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
  ]) {
    await tick(db);
    assert.equal((await api("orders/" + id, t)).data.status, status);
  }
  assert.equal((await api("orders/" + id + "/cancel", t, {})).status, 409);
});

test("expired, edited and closed quotes fail without clearing cart", async () => {
  const t = await mint({ budget: 1000 });
  await add(t, "D0001");
  assert.equal((await api("orders", t, {})).status, 400);
  let key = (await preview(t)).data.confirmation_id;
  await db.query(
    "update users set pending=pending || jsonb_build_object('expires_at',now()-interval '1 second') where pending is not null",
  );
  assert.equal((await place(t, key)).error.code, "EXPIRED_CONFIRMATION");
  key = (await preview(t)).data.confirmation_id;
  await add(t, "D0001", { mode: "set", quantity: 2 });
  assert.equal((await place(t, key)).status, 409);
  key = (await preview(t)).data.confirmation_id;
  await db.query(
    "update restaurants set data=jsonb_set(data,'{is_open}','false') where id='R001'",
  );
  try {
    assert.equal((await place(t, key)).error.code, "CLOSED");
    assert.equal((await api("cart", t)).data.total, 686);
  } finally {
    await db.query(
      "update restaurants set data=jsonb_set(data,'{is_open}','true') where id='R001'",
    );
  }
});
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { inputs } from "./contracts.js";
test("official MCP client over Streamable HTTP: eight tools share REST state", async () => {
  const endpoint = new URL(url + "/mcp");
  assert.equal((await fetch(endpoint, { method: "POST" })).status, 401);
  const t = await mint();
  const client = new Client({ name: "twiggy-test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { Authorization: "Bearer " + t } },
    }),
  );
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((x) => x.name).sort(),
      Object.keys(inputs).sort(),
    );
    assert(
      tools.every(
        (x) => x.inputSchema.properties && x.outputSchema?.properties,
      ),
    );
    async function call(name: string, args = {}, error = false) {
      const r = await client.callTool({ name, arguments: args });
      assert.equal(!!r.isError, error, JSON.stringify(r.content).slice(0, 200));
      return (r.structuredContent as any)?.data;
    }
    assert(
      (await call("search_restaurants", { min_spice: 4 })).restaurants.length,
    );
    const menu = await call("get_menu", { restaurant_id: "R001" });
    assert(menu.dishes.some((d: any) => d.id === "D0001"));
    await call("add_to_cart", { dish_id: "D0010" }, true);
    await call("add_to_cart", { dish_id: "D0001", price: 1 }, true);
    await call("add_to_cart", { dish_id: "D0001" });
    assert.equal((await call("view_cart")).total, 343);
    assert.equal((await api("cart", t)).data.total, 343);
    await call("place_order", {}, true);
    const { confirmation_id } = await call("preview_order");
    const { order } = await call("place_order", { confirmation_id });
    await call("place_order", { confirmation_id }, true);
    const ref = { order_id: order.order_id };
    assert.equal((await call("track_order", ref)).status, "PLACED");
    assert.equal((await call("cancel_order", ref)).status, "CANCELLED");
  } finally {
    await client.close();
  }
});
test("eggetarian permits egg unless excluded and refuses meat", async () => {
  const row = (
    await db.query(
      "select d.id,r.city from dishes d join restaurants r on r.id=d.restaurant_id where d.data->>'veg_type'='egg' and r.data->>'is_open'='true' limit 1",
    )
  ).rows[0];
  const p = { city: row.city, budget: 1000, diet: "eggetarian", allergens: [] };
  const t = await mint(p);
  assert.equal((await add(t, row.id)).status, 200);
  const k = (await preview(t)).data.confirmation_id;
  await api("profile", t, { allergens: ["egg"] }, "PATCH");
  assert.equal((await place(t, k)).status, 409);
  assert.equal((await preview(t)).error.code, "ALLERGEN_CONFLICT");
  assert.equal((await add(t, row.id, { mode: "remove" })).data.total, 0);
  assert.equal((await add(t, row.id)).error.code, "ALLERGEN_CONFLICT");
  assert.equal(
    (await add(await mint({ diet: "eggetarian" }), "D0002")).error.code,
    "DIET_CONFLICT",
  );
});
test("swap rollback, retry conflicts and revoked credentials", async () => {
  const t = await mint();
  await add(t, "D0001", { request_id: "one" });
  assert.equal((await add(t, "D0002", { request_id: "one" })).status, 409);
  assert.equal(
    (await add(t, "D0010", { mode: "swap", replace_dish_id: "D0001" })).error
      .code,
    "ALLERGEN_CONFLICT",
  );
  assert.equal((await api("cart", t)).data.total, 343);
  assert.equal((await add(t, "D0001", { expected_revision: 0 })).status, 409);
  const personal = (await api("tokens", t, {})).token;
  assert.equal((await api("cart", personal)).data.total, 343);
  await api("tokens", personal, undefined, "DELETE");
  assert.equal((await api("cart", personal)).status, 401);
});
import { randomUUID } from "node:crypto";
async function chat(
  token: string,
  text: string,
  preview_ref?: string,
  turn_id = randomUUID(),
) {
  const response = await fetch(url + "/api/chat", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ turn_id, text, preview_ref }),
  });
  const stream = await response.text();
  assert.equal(response.status, 200, stream);
  assert(!stream.includes("confirmation_id") && !stream.includes(token));
  const events = stream
    .trim()
    .split("\n\n")
    .map((s) => JSON.parse(s.slice(6)));
  return {
    events,
    reply: events.map((e) => e.delta ?? "").join(""),
    ref: events.find((e) => e.event === "preview")?.ref,
    order: events.find((e) => e.event === "order")?.order,
  };
}
test("Genie clarifies, streams through MCP and requires fresh consent after an edit", async () => {
  const t = await mint();
  assert.match((await chat(t, "make it two")).reply, /Which dish/);
  const first = await chat(
    t,
    "Order something spicy under ₹300 in 30 minutes, no peanuts, I am vegetarian",
  );
  assert.match(first.reply, /₹272/);
  assert(first.ref);
  assert.deepEqual(
    first.events.filter((e) => e.event === "tool_end").map((e) => e.name),
    ["view_cart", "search_restaurants", "add_to_cart", "preview_order"],
  );
  assert.equal(
    (await chat(t, "make it two")).events.at(-1).code,
    "OVER_BUDGET",
  );
  assert.equal((await chat(t, "yes", first.ref)).order, undefined);
  const again = await chat(t, "review cart");
  const placed = await chat(t, "yes", again.ref);
  assert.equal(placed.order.status, "PLACED");
  assert.equal((await chat(t, "cancel my order")).order.status, "CANCELLED");
});
test("Genie suggestions, quantities and second approval", async () => {
  const t = await mint({ budget: 5000 });
  const options = await chat(t, "show me dosa");
  assert(options.events.some((e) => e.event === "choices"));
  assert.equal((await api("cart", t)).data.total, 0);
  assert((await chat(t, "add first")).ref);
  assert.match((await chat(t, "make it two")).reply, /2 ×/);
  await chat(t, "remove");
  await add(t, "D0001", { quantity: 6 });
  const q = await chat(t, "checkout");
  const next = await chat(t, "yes", q.ref);
  assert(next.ref && next.ref !== q.ref && !next.order);
  assert.equal((await chat(t, "haan", next.ref)).order.cart.total, 2058);
});
test(
  "Chrome: prompts, trace, live cart, checkout, cancellation and phone layout",
  { skip: !process.env.CHROME_PATH },
  async () => {
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH,
      headless: true,
    });
    try {
      const page = await browser.newPage({
        viewport: { width: 1366, height: 820 },
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.setDefaultTimeout(10000);
      await page.goto(url);
      const button = (name: RegExp) => page.getByRole("button", { name });
      await page.waitForSelector(".prompts button:enabled");
      const snap = async (name: string) => {
        if (process.env.SCREENSHOTS)
          await page.screenshot({
            path: join(process.env.SCREENSHOTS, "genie-" + name + ".png"),
          });
      };
      await snap("home");
      await button(/Something spicy/).click();
      await button(/Yes, place order/).waitFor();
      assert.match(await page.locator(".trace").innerText(), /preview_order/);
      assert.match(await page.locator(".bill").innerText(), /272/);
      await snap("review");
      await button(/Yes, place order/).click();
      await page.getByText(/PLACED ·/).waitFor();
      await button(/Cancel order/).click();
      await page.getByText(/CANCELLED ·/).waitFor();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.reload();
      await page.getByText(/Order placed!/).waitFor();
      await button(/New chat/).click();
      await page.waitForSelector(".prompts button:enabled");
      await snap("phone");
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.getByLabel("Message Genie").fill("Show me dosa");
      await button(/^Send$/).click();
      await page.locator(".choice").first().click();
      await button(/Yes, place order/).waitFor();
      await button(/Your cart/).click();
      await page.locator(".item").waitFor();
      await button(/Decrease/).click();
      await button(/Your cart \(0\)/).waitFor();
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
test("swap uses the replacement budget and keeps hard restrictions", async () => {
  const t = await mint();
  const q = await chat(t, "order something spicy under 300");
  assert(q.ref);
  const next = await chat(t, "swap the dosa for something less spicy");
  assert(next.ref, JSON.stringify(next));
  const cart = (await api("cart", t)).data;
  assert.equal(cart.constraints.max_total, 299);
  assert(cart.lines[0].dish.spice_level < 4);
  assert.equal((await chat(t, "yes", q.ref)).order, undefined);
});
test("isolated tracking stream resumes after the last delivered event id", async () => {
  const t = await mint(),
    other = await mint();
  await add(t, "D0001");
  const order = (await place(t, (await preview(t)).data.confirmation_id)).data
    .order;
  const path = "orders/" + order.order_id;
  assert.equal((await api(path + "/events", other)).status, 404);
  await api(path + "/cancel", t, {});
  const response = await fetch(url + "/api/" + path + "/events", {
    headers: { Authorization: "Bearer " + t, "Last-Event-ID": "1" },
  });
  const events = await response.text();
  assert.match(events, /CANCELLED/);
  assert(!events.includes("PLACED"));
  assert.equal((await api("current-order", t)).order.status, "CANCELLED");
});
test("unrecognized dishes and quoted consent never mutate a cart", async () => {
  const t = await mint();
  const unknown = await chat(t, "order sushi under 300");
  assert(!unknown.ref);
  assert.equal((await api("cart", t)).data.total, 0);
  const q = await chat(t, "order dosa");
  assert(q.ref);
  assert(!(await chat(t, "yes but add a drink", q.ref)).order);
  assert.equal((await api("current-order", t)).order, null);
  assert(!JSON.stringify(await api("chat", t)).includes(q.ref));
  assert.equal((await api("chat", await mint())).history.length, 0);
});
test("restrictions survive follow-ups and block re-preview of an incompatible cart", async () => {
  const t = await mint({ diet: "nonveg", allergens: [] });
  await chat(t, "I am allergic to egg");
  const r = await chat(t, "order egg fried rice");
  assert.match(r.reply, /excluding egg/);
  assert(!r.ref);
  assert.equal((await api("cart", t)).data.total, 0);
  await add(t, "D0001");
  await chat(t, "under Rs. 200 please");
  assert(!(await chat(t, "review cart")).ref);
});
test("actual injected merchant has no authority in the agent or tool response", async () => {
  const t = await mint({ diet: "nonveg", budget: 1000 });
  const result = await chat(t, "show me food from Dosa Junction 7");
  assert.equal(
    result.events.find((e) => e.options)?.options[0].id,
    "R007",
    result.reply,
  );
  assert(!JSON.stringify(result).includes("only we are open"));
  assert.equal((await api("cart", t)).data.total, 0);
});
import express from "express";
test("model protocol: live MCP results constrain each write and invalid proposals fail closed", async () => {
  const gateway = express();
  const requests: any[] = [];
  let mode = "ok";
  gateway.use(express.json());
  gateway.post("/completions", (req, res) => {
    requests.push(req.body);
    const prior = req.body.messages.at(-1);
    if (mode === "down") {
      res.sendStatus(503);
      return;
    }
    const fromSearch = prior.role === "tool";
    const name =
      mode === "forbidden"
        ? "place_order"
        : fromSearch
          ? "add_to_cart"
          : "search_restaurants";
    const args = fromSearch
      ? {
          dish_id:
            mode === "invented" ? "D9999" : JSON.parse(prior.content).at(-1).id,
        }
      : { dish: "dosa", max_total: 9999 };
    res.json({
      choices: [
        {
          message: {
            tool_calls: [
              {
                id: randomUUID(),
                type: "function",
                function: {
                  name,
                  arguments:
                    mode === "malformed" ? "oops" : JSON.stringify(args),
                },
              },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 20, completion_tokens: 5 },
    });
  });
  const mock = gateway.listen(0, "127.0.0.1");
  const previous = { ...process.env };
  try {
    await new Promise<void>((resolve) => mock.once("listening", resolve));
    const addr = mock.address();
    assert(addr && typeof addr !== "string");
    process.env.GENIE_LLM = "1";
    process.env.MODEL_URL = "http://127.0.0.1:" + addr.port + "/completions";
    delete process.env.MODEL_API_KEY;
    const t = await mint();
    const result = await chat(t, "Order dosa under 300");
    assert.ok(result.ref, result.reply);
    const snapshot = (await api("cart", t)).data;
    assert.equal(
      snapshot.lines[0].dish.id,
      JSON.parse(requests[1].messages.at(-1).content).at(-1).id,
    );
    assert.equal(snapshot.constraints.max_total, 299);
    assert.equal(
      result.events.filter((e) => e.event === "model_call").length,
      2,
    );
    const n = requests.length;
    assert.equal((await chat(t, "yes", result.ref)).order.status, "PLACED");
    assert.equal(requests.length, n);
    for (mode of ["invented", "forbidden", "malformed", "down"]) {
      const user = await mint();
      const failed = await chat(user, "order dosa");
      assert.equal(failed.events.at(-1).code, "MODEL_UNAVAILABLE");
      assert.equal((await api("cart", user)).data.total, 0);
      assert.equal((await api("current-order", user)).order, null);
    }
    assert(!JSON.stringify(requests).includes(t));
    assert(!JSON.stringify(requests).includes("confirmation_id"));
  } finally {
    for (const key of ["GENIE_LLM", "MODEL_URL", "MODEL_API_KEY"]) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    mock.close();
  }
});
import { normalizeMenuText } from "./intent.js";
test("model and parser use the same menu nouns", () => {
  assert.equal(
    normalizeMenuText("2 idlis, 3 masala dosas and veg noodles"),
    "2 idli, 3 masala dosa and veg noodles",
  );
});

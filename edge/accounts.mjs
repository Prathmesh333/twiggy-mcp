import { chromium } from "playwright-core";
import { register } from "./test-account.mjs";
import assert from "node:assert/strict";
const origin =
  process.argv[2] || "https://twiggy-genie-mcp.shortlistd.workers.dev";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  const { username, password } = await register(page, origin);
  const post = (path, body = {}) =>
    page.request.post(origin + path, {
      headers: { Origin: origin },
      data: body,
    });
  const state = async () => {
    const r = await post("/shop/state");
    assert.equal(r.status(), 200);
    return r.json();
  };
  const { session, data } = await state();
  assert.equal(data.username, username);
  assert.deepEqual(data.profile.allergens, ["peanut"]);
  assert.equal((await post("/api/demo/login")).status(), 404);
  const login = async (pass) => {
    await page.goto(origin + "/signin");
    await page.fill("[name=username]", username);
    await page.fill("[name=password]", pass);
    await page.click("form button");
  };
  const logout = async () => {
    await page.request.post(origin + "/signout", {
      headers: { Origin: origin },
      form: {},
    });
    assert.equal((await post("/shop/state")).status(), 401);
  };
  const issue = async () => {
    await page.goto(origin + "/personal-token");
    await page.click("form button");
    const text = await page.locator("code").innerText();
    assert.ok(text.startsWith("Authorization: Bearer tw_"));
    return text.slice("Authorization: ".length);
  };
  const call = (token, name = "view_cart", args = {}) =>
    fetch(origin + "/mcp", {
      method: "POST",
      headers: {
        Authorization: token,
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
  const first = await issue(),
    token = await issue();
  assert.equal((await call(first)).status, 401);
  const added = await call(token, "add_to_cart", { dish_id: "D2114" });
  assert.equal((await added.json()).result.structuredContent.data.total, 272);
  assert.equal((await state()).data.cart.total, 272);
  await logout();
  await login(password + "x");
  await page.getByRole("alert").waitFor();
  await login(password);
  await page.waitForURL(origin + "/");
  assert.equal((await state()).data.cart.total, 272);
  await page.goto(origin + "/preferences");
  await page.selectOption("[name=city]", "Pune");
  await page.click("form button");
  const updated = await state();
  assert.equal(updated.data.profile.city, "Pune");
  assert.equal(updated.data.cart.total, 0);
  await page.request.post(origin + "/revoke", {
    headers: { Origin: origin },
    form: {},
  });
  assert.equal((await call(token)).status, 401);
  console.log(
    "Registered account, wrong password, logout, retained cart, profile, token rotation and revocation passed",
  );
} finally {
  await browser.close();
}

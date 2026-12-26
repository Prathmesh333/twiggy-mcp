import { chromium } from "playwright-core";
import { randomBytes, createHash } from "node:crypto";
import assert from "node:assert/strict";
const origin = "https://twiggy-genie-mcp.shortlistd.workers.dev",
  resource = origin + "/mcp",
  redirect_uri = "http://127.0.0.1:38439/callback";
const metadata = await (
  await fetch(origin + "/.well-known/oauth-authorization-server")
).json();
assert.equal(metadata.issuer, origin);
const reg = await fetch(metadata.registration_endpoint, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    client_name: "Twiggy smoke test",
    redirect_uris: [redirect_uri],
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  }),
});
assert.ok(reg.ok, "registration " + reg.status);
const { client_id } = await reg.json();
const code_verifier = randomBytes(48).toString("base64url"),
  code_challenge = createHash("sha256")
    .update(code_verifier)
    .digest("base64url");
const url =
  metadata.authorization_endpoint +
  "?" +
  new URLSearchParams({
    client_id,
    redirect_uri,
    code_challenge,
    code_challenge_method: "S256",
    resource,
    response_type: "code",
    state: "twiggy-check",
    scope: "mcp offline_access",
  });
const shared = process.argv.includes("--share");
import { register } from "./test-account.mjs";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext();
  const storefront = await context.newPage();
  const account = await register(storefront, origin);
  const assistant = await browser.newContext();
  if (shared) {
    await storefront.locator(".card").first().waitFor();
  }
  for (const allow of [false, true]) {
    const page = await assistant.newPage();
    page.on("response", (r) =>
      console.log(new URL(r.url()).pathname, r.status()),
    );
    await page.route(redirect_uri + "**", (r) =>
      r.fulfill({ body: "done", contentType: "text/plain" }),
    );
    const response = await page.goto(url);
    assert.equal(response.status(), 200, "authorization page");
    if (new URL(page.url()).pathname === "/signin") {
      await page.fill("[name=username]", account.username);
      await page.fill("[name=password]", account.password);
      await page.click("form button");
      await page.waitForURL((u) => u.pathname === "/authorize");
    }
    console.log("allow", allow);
    const callback = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        new URL(r.url()).pathname === "/authorize",
    );
    await page.click(allow ? "[value=allow]" : "[value=deny]");
    const redirect = await callback;
    assert.equal(redirect.status(), 303);
    const dest = new URL(await redirect.headerValue("location"));
    assert.equal(dest.origin + dest.pathname, redirect_uri);
    await page.close();
    const params = dest.searchParams;
    assert.equal(params.get("state"), "twiggy-check");
    if (!allow) {
      assert.equal(params.get("error"), "access_denied");
      continue;
    }
    const token = await fetch(metadata.token_endpoint, {
      method: "POST",
      body: new URLSearchParams({
        client_id,
        redirect_uri,
        code_verifier,
        code: params.get("code"),
        resource,
        grant_type: "authorization_code",
      }),
    });
    assert.equal(token.status, 200, "token");
    const grant = await token.json();
    assert.ok(grant.refresh_token);
    const refreshed = await fetch(metadata.token_endpoint, {
      method: "POST",
      body: new URLSearchParams({
        client_id,
        resource,
        grant_type: "refresh_token",
        refresh_token: grant.refresh_token,
      }),
    });
    assert.equal(refreshed.status, 200, "refresh");
    const { access_token } = await refreshed.json();
    assert.ok(access_token);
    console.log("Refresh grant passed");
    async function call(name, args = {}) {
      const tool = await fetch(resource, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: "Bearer " + access_token,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      });
      assert.equal(tool.status, 200, "cart");
      const result = (await tool.json()).result.structuredContent;
      assert.equal(result.ok, true, result.error?.code);
      return result.data;
    }
    assert.equal((await call("view_cart")).total, 0);
    if (shared) {
      const dish_id = "D2114";
      await call("add_to_cart", { dish_id });
      await storefront.locator(".bag").filter({ hasText: "1" }).click();
      await storefront
        .getByText(/Mysore Masala Dosa/)
        .last()
        .waitFor();
      await storefront
        .getByRole("button", { name: /Remove one Mysore/ })
        .click();
      await storefront.getByText("Your cart is empty").waitFor();
      assert.equal((await call("view_cart")).total, 0);
      await storefront
        .getByRole("button", { name: "Close", exact: true })
        .click();
      await call("add_to_cart", { dish_id });
      const { confirmation_id } = await call("preview_order");
      const { order } = await call("place_order", { confirmation_id });
      const receipt = storefront
        .locator(".receipt")
        .filter({ hasText: order.order_id });
      await receipt.waitFor({ timeout: 18000 });
      assert.match(await receipt.innerText(), /AI ASSISTANT/i);
      const other = await browser.newPage();
      await register(other, origin);
      await other.locator(".card").first().waitFor();
      await other.getByRole("button", { name: "Orders", exact: true }).click();
      await other.getByText("No orders yet").waitFor();
      assert.equal(await other.getByText(order.order_id).count(), 0);
      await other.close();
      await receipt
        .getByText("Delivered", { exact: true })
        .waitFor({ timeout: 105000 });
      assert.equal(
        (await call("track_order", { order_id: order.order_id })).status,
        "DELIVERED",
      );
      console.log(
        "MCP to web, web to MCP, separate browser isolation and live delivery passed",
      );
    }

    const revoked = await storefront.request.post(origin + "/revoke", {
      headers: { Origin: origin },
      form: {},
    });
    assert.ok(revoked.ok());
    const rejected = await fetch(resource, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + access_token,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    });
    assert.equal(rejected.status, 401, "revoked OAuth grant");
    console.log("OAuth revocation passed");
    console.log(
      "OAuth discovery, registration, denial, consent, PKCE and cart passed",
    );
  }
} finally {
  await browser.close();
}

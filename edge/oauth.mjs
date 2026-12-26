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
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage();
  page.on("response", (r) =>
    console.log(new URL(r.url()).pathname, r.status()),
  );
  await page.route(redirect_uri + "**", (r) =>
    r.fulfill({ body: "done", contentType: "text/plain" }),
  );
  for (const allow of [false, true]) {
    const response = await page.goto(url);
    assert.equal(response.status(), 200, "authorization page");
    if (allow) {
      await page.fill("[name=id]", "asha");
      await page.fill("[name=password]", "veg123");
    }
    console.log("allow", allow);
    await page.click(allow ? "[value=allow]" : "[value=deny]");
    await page.waitForURL(redirect_uri + "**", { timeout: 8000 }).catch(() => {
      throw Error("Callback failed " + new URL(page.url()).pathname);
    });
    const params = new URL(page.url()).searchParams;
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
        params: { name: "view_cart", arguments: {} },
      }),
    });
    assert.equal(tool.status, 200, "cart");
    assert.equal((await tool.json()).result.structuredContent.data.total, 0);
    console.log(
      "OAuth discovery, registration, denial, consent, PKCE and cart passed",
    );
  }
} finally {
  await browser.close();
}

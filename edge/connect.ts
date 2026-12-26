import OAuthProvider, {
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import { secret, digest, base, type Profile } from "../domain.js";
import type { Env } from "./worker.js";
export const demos = [
  {
    id: "asha",
    password: "veg123",
    city: "Bengaluru",
    diet: "veg",
    allergens: ["peanut"],
    budget: 500,
  },
  {
    id: "raj",
    password: "jain123",
    city: "Mumbai",
    diet: "jain",
    allergens: [],
    budget: 700,
  },
  {
    id: "noor",
    password: "egg123",
    city: "Delhi",
    diet: "eggetarian",
    allergens: ["soy"],
    budget: 600,
  },
  {
    id: "sam",
    password: "food123",
    city: "Hyderabad",
    diet: "nonveg",
    allergens: [],
    budget: 3500,
  },
  {
    id: "kavi",
    password: "veg456",
    city: "Chennai",
    diet: "veg",
    allergens: ["dairy"],
    budget: 450,
  },
  {
    id: "dev",
    password: "food456",
    city: "Pune",
    diet: "nonveg",
    allergens: ["shellfish"],
    budget: 800,
  },
];
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const origin = "https://twiggy-genie-mcp.shortlistd.workers.dev";
export const browserToken = (req: Request) =>
  req.headers
    .get("Cookie")
    ?.match(/(?:^|; *)__Host-twiggy=([a-zA-Z0-9_-]{43})(?:;|$)/)?.[1];
export const sessionCookie = (token: string) =>
  "__Host-twiggy=" +
  token +
  "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=86400";
function page(content: string, headers = new Headers()) {
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  );
  headers.set("Referrer-Policy", "origin");
  return new Response(
    `<!doctype html><html lang=en><meta name=viewport content="width=device-width,initial-scale=1"><title>Twiggy · Connect</title>
<style>body{margin:5vh auto;padding:0 5%;max-width:700px;background:#fffbf1;color:#22372c;font:16px/1.55 system-ui}h1{font: bold 2.6rem Georgia;margin:12px 0}strong{color:#ae3911}code,b{overflow-wrap:anywhere}table{width:100%;text-align:left;font-size:clamp(12px,2vw,15px)}td,th{padding:7px 1px;border-bottom:1px solid #dfddcc}button,input{font:inherit;padding:9px;border:1px solid #acae9f;border-radius:8px;max-width:100%}label{display:grid}form{display:grid;gap:12px;margin:24px 0}button{background:#194d38;color:white;cursor:pointer}button+button{color:#194d38;background:transparent}a{color:inherit}</style>
<strong>TWIGGY &nbsp; / &nbsp; MCP DEMO</strong>
${content}</html>`,
    { headers },
  );
}
const accounts = `<table><tr><th>ID<th>Password<th>City · Diet<th>Exclude<th>Budget${demos.map((d) => `<tr><td>${d.id}<td>${d.password}<td>${d.city} · ${d.diet}<td>${d.allergens.join(", ") || "—"}<td>₹${d.budget}`).join("")}</table>`;
type Bound = Env & { OAUTH_PROVIDER: OAuthHelpers };
async function handle(req: Request, env: Bound) {
  const path = new URL(req.url).pathname,
    oauth = path === "/authorize",
    helpers = env.OAUTH_PROVIDER;
  if (!oauth && path !== "/connect" && path !== "/api/demo/login")
    return new Response(null, { status: 404 });
  if (req.method === "GET") {
    let info = `<h1>Connect your assistant</h1>Use this URL in your assistant’s remote MCP settings and select OAuth.<p><code>${origin}/mcp</code></p>For clients with custom headers, sign in below to get a bearer token.`,
      hidden = "",
      headers = new Headers();
    if (oauth) {
      const auth = await helpers.parseAuthRequest(req);
      const client = await helpers.describeConsent(auth);
      const tx = await helpers.beginConsent(auth);
      headers = tx.headers;
      info = `<h1>Allow demo orders?</h1>Client name (self-reported) <b>${escape(client.clientName)}</b><p>Return to <b>${escape(client.redirectHost)}</b></p>${client.redirectIsLoopback ? "Any local app may receive the code." : ""} Only allow a client you recognize. It can search, edit your cart, preview, place, track and cancel simulated orders.`;
      hidden = `<input type=hidden name=handle value="${escape(tx.handle)}">`;
      const existing = browserToken(req);
      const active =
        existing &&
        (await env.USERS.get(env.USERS.idFromName(digest(existing))).current());
      if (active)
        hidden += `<input type=hidden name=expected value="${digest(existing!).slice(0, 16)}"><button formnovalidate name=decision value=share>Share my ${active.city} cart and orders</button><small>Share this browser’s current demo with this assistant. Or sign in below to start a new cart in both.</small>`;
    }
    return page(
      `${info}<p>Pick a public demo account. New demo sessions last 24 hours. No payments or real deliveries.</p>${accounts}
 <form method=post action="${oauth ? "/authorize" : "/api/demo/login"}">${hidden}<label>Demo ID<input name=id autocomplete=off required></label><label>Demo password<input name=password autocomplete=off required></label><button name=decision value=allow>${oauth ? "Allow access" : "Get demo token"}</button>${oauth ? "<button formnovalidate name=decision value=deny>Decline</button>" : ""}</form><a href="https://github.com/Prathmesh333/twiggy-mcp">Setup guide on GitHub</a>`,
      headers,
    );
  }
  if (req.method !== "POST" || path === "/connect")
    return new Response(null, { status: 405 });
  const json =
    req.headers.get("Content-Type")?.startsWith("application/json") && !oauth;
  if (!json && req.headers.get("Origin") !== origin)
    return new Response(null, { status: 403 });
  const body = json
    ? await req.json<Record<string, string>>()
    : Object.fromEntries(await req.formData());
  const handle = String(body.handle);
  if (oauth && body.decision !== "allow" && body.decision !== "share") {
    const { redirectTo, headers } = await helpers.denyConsent(req, handle);
    headers.set("Location", redirectTo);
    return new Response(null, { status: 303, headers });
  }
  const share = oauth && body.decision === "share";
  const token = share ? browserToken(req) : secret();
  if (!token) return new Response("Session expired", { status: 401 });
  const key = digest(token),
    diner = env.USERS.get(env.USERS.idFromName(key));
  if (share && (body.expected !== key.slice(0, 16) || !(await diner.current())))
    return new Response("Session changed. Start again.", { status: 409 });
  const row = share
    ? null
    : await env.USERS.get(env.USERS.idFromName("public-demos")).login(
        String(body.id),
        String(body.password),
      );
  if (!share && !row)
    return new Response("Check your demo ID and password.", { status: 401 });
  const approval = oauth ? await helpers.approveConsent(req, handle) : null;
  if (row)
    await diner.init({ ...base.parse(row), address: "City centre" } as Profile);
  if (!approval)
    return json
      ? Response.json({ token }, { headers: { "Cache-Control": "no-store" } })
      : page(
          `<h1>Your demo session</h1>Keep this header private. It expires in 24 hours.<p><code>Authorization: Bearer ${token}</code></p><code>${origin}/mcp</code>`,
        );
  const { request, headers } = approval;
  const { redirectTo } = await helpers.completeAuthorization({
    request,
    userId: key,
    scope: request.scope,
    props: { key },
    metadata: { demo: true },
  });
  await diner.linked(new URL(request.redirectUri).hostname || "MCP");
  headers.append("Set-Cookie", sessionCookie(token));
  headers.set("Location", redirectTo);
  return new Response(null, { status: 303, headers });
}
export const provider = new OAuthProvider<Env>({
  apiRoute: "/mcp",
  apiHandler: {
    async fetch(req, env, ctx) {
      const { key } = ctx.props as { key: string };
      return env.USERS.get(env.USERS.idFromName(key)).fetch(req);
    },
  },
  defaultHandler: {
    async fetch(req, env) {
      try {
        return await handle(req, env as Bound);
      } catch {
        return new Response(
          "Invalid or expired connection. Start again from your assistant.",
          { status: 400 },
        );
      }
    },
  },
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/oauth/token",
  clientRegistrationEndpoint: "/register",
  resourceMetadata: {
    resource: origin + "/mcp",
    authorization_servers: [origin],
  },
  scopesSupported: ["mcp", "offline_access"],
  accessTokenTTL: 3600,
  refreshTokenTTL: 86400,
  clientRegistrationTTL: 604800,
});

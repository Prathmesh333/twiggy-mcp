import OAuthProvider, {
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import {
  base,
  profile,
  cities,
  diet,
  labels,
  digest,
  type Profile,
} from "../domain.js";
import type { Env } from "./worker.js";
const origin = "https://twiggy-genie-mcp.shortlistd.workers.dev";
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function browserToken(req: Request) {
  const m = req.headers
    .get("Cookie")
    ?.match(/(?:^|; *)__Host-twiggy=([a-f0-9]{64})\.([\w-]{43})(?:;|$)/);
  return m ? [m[1], m[2]] : null;
}
export const sessionCookie = (value: string) =>
  `__Host-twiggy=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${value ? 1209600 : 0}`;
function page(content: string, headers = new Headers()) {
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set(
    "Content-Security-Policy",
    "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  );
  headers.set("Referrer-Policy", "origin");
  return new Response(
    `<!doctype html><html lang=en><meta name=viewport content="width=device-width,initial-scale=1"><title>Account · Twiggy</title>
 <style>*{box-sizing:border-box}body{background:#fff5e9;color:#252521;font:16px/1.45 system-ui;margin:0;padding:4vh 12px}main{background:white;max-width:490px;border-radius:24px;overflow:hidden;margin:auto;box-shadow:0 20px 60px #6c311011}section{padding:26px 8%}a{color:#bd3c10;font-weight:650}header{font-weight:900;font-size:27px;letter-spacing:-1px;padding:20px 8%;background:linear-gradient(90deg,#ffead6 38%,transparent 85%),url(/food/indian-food2.webp) right center/cover}header a{text-decoration:none}input,button,select{border:1px solid #dbd8d4;border-radius:11px;padding:11px;font:inherit;max-width:100%;background:white;color:inherit}button{cursor:pointer;font-weight:bold;border:none;background:#d8430f;color:white;width:100%}button.alt{background:#f6f5f2;color:#383733}form,label{display:grid;gap:6px}form{gap:16px;margin:15px 0}label{font-weight:600;font-size:15px}h1{margin:0 0 10px;font: bold 30px Georgia}p{color:#655e59;overflow-wrap:anywhere}fieldset{border:0;padding:0;display:grid;grid-template-columns:1fr 1fr}fieldset label{display:block;font-weight:400}small{color:#615f58}code{overflow-wrap:anywhere}</style>
 <main><header><a href="/">Twiggy</a></header><section>${content}</section></main></html>`,
    { headers },
  );
}
function redirect(location: string, cookie?: string) {
  const headers = new Headers({ location, "Cache-Control": "no-store" });
  if (cookie !== undefined) headers.append("Set-Cookie", sessionCookie(cookie));
  return new Response(null, { status: 303, headers });
}
const options = (items: string[], value?: string) =>
  items
    .map(
      (x) =>
        `<option ${value === x ? "selected" : ""} value="${x}">${x}</option>`,
    )
    .join("");
function fields(p?: Profile) {
  return `<label>Delivery city<select name=city>${options(cities.options, p?.city)}</select></label>
 <label>Delivery area or address<input name=address required maxlength=500 value="${escape(p?.address ?? "")}" placeholder="Neighbourhood or landmark"></label>
 <small>Use an area for this simulation. ETA uses the city centre.</small>
 <label>Diet<select name=diet>${options(diet.options, p?.diet)}</select></label>
 <label>Budget in rupees<input name=budget type=number min=1 max=100000 required value="${p?.budget ?? 500}"></label>
 <fieldset><legend>Exclude allergens</legend>${labels.options.map((x) => `<label><input type=checkbox name=allergens value="${x}" ${p?.allergens.includes(x) ? "checked" : ""}> ${x.replace("_", " ")}</label>`).join("")}</fieldset>`;
}
async function handle(
  req: Request,
  env: Env & { OAUTH_PROVIDER: OAuthHelpers },
) {
  const url = new URL(req.url),
    path = url.pathname,
    post = req.method === "POST";
  if (
    ![
      "/signin",
      "/signup",
      "/preferences",
      "/signout",
      "/revoke",
      "/personal-token",
      "/authorize",
      "/connect",
    ].includes(path)
  )
    return new Response(null, { status: 404 });
  if (!post && req.method !== "GET") return new Response(null, { status: 405 });
  if (
    post &&
    (req.headers.get("Origin") !== url.origin ||
      Number(req.headers.get("Content-Length") ?? Infinity) > 16384)
  )
    return new Response(null, { status: 403 });
  const form = post ? await req.formData() : new FormData();
  const str = (key: string) => String(form.get(key) ?? "");
  const auth = browserToken(req),
    user = (key: string) => env.USERS.get(env.USERS.idFromName(key));
  const me = auth ? await user(auth[0]).identity(auth[1]) : null;
  if (path === "/personal-token") {
    if (!me || !auth) return redirect("/signin");
    if (!post)
      return page(
        `<h1>Personal MCP token</h1><p>For clients with custom Authorization headers. A token can read and change your basket and orders. Generating a token replaces the previous one. It expires after 30 days.</p><form method=post><input type=hidden name=expected value="${digest(auth[1])}"><button>Generate token</button></form>`,
      );
    if (str("expected") !== digest(auth[1])) return redirect("/");
    const token = await user(auth[0]).issuePersonalToken(auth[1]);
    if (!token) return redirect("/signin");
    return page(
      `<h1>Save your token</h1><p>Shown once. Keep it out of chat, screenshots and public files. Send this header only to Twiggy.</p><code>Authorization: Bearer tw_${auth[0]}.${token}</code><p>Revoke it from Manage assistants.</p><a href="/">Return to Twiggy</a>`,
    );
  }
  if (path === "/connect")
    return page(
      `<h1>Link your assistant</h1><p>Choose OAuth when adding this custom MCP server in ChatGPT or Claude.</p><code>${origin}/mcp</code><p>Sign in with the same Twiggy account and review access. Your orders and cart will stay in sync.</p><a href="/">Open Twiggy</a>`,
    );
  if (path === "/authorize") {
    if (!me || !auth)
      return redirect("/signin?oauth=" + encodeURIComponent(url.search));
    const helpers = env.OAUTH_PROVIDER;
    if (!post) {
      const request = await helpers.parseAuthRequest(req);
      const client = await helpers.describeConsent(request);
      const { handle, headers } = await helpers.beginConsent(request);
      return page(
        `<h1>Connect to Twiggy?</h1><p>Signed in as <b>${escape(me.username)}</b> · ${me.profile.city}</p>
 <p>Client name (self-reported) <b>${escape(client.clientName)}</b><br>Return to <b>${escape(client.redirectHost)}</b></p>
 <p>${client.redirectIsLoopback ? "Any local application could receive this code. " : ""}Allow this assistant to search menus, read and change your cart, preview, place, track and cancel simulated orders. Only approve a client you recognize.</p>
 <form method=post action="/authorize"><input type=hidden name=handle value="${escape(handle)}"><input type=hidden name=expected value="${digest(auth[1])}"><button name=decision value=allow>Connect to Twiggy</button><button name=decision class=alt value=deny>Decline</button></form><a href="/signin?oauth=${encodeURIComponent(url.search)}">Use a different account</a>`,
        headers,
      );
    }
    if (str("expected") !== digest(auth[1]))
      return new Response("Account changed. Restart the connection.", {
        status: 409,
      });
    if (str("decision") !== "allow") {
      const { redirectTo, headers } = await helpers.denyConsent(
        req,
        str("handle"),
      );
      headers.set("Location", redirectTo);
      return new Response(null, { status: 303, headers });
    }
    const { request, headers } = await helpers.approveConsent(
      req,
      str("handle"),
    );
    const { redirectTo } = await helpers.completeAuthorization({
      request,
      userId: auth[0],
      scope: request.scope,
      metadata: {},
      props: { key: auth[0], version: me.version },
    });
    await user(auth[0]).linked(new URL(request.redirectUri).hostname || "MCP");
    headers.set("Location", redirectTo);
    return new Response(null, { status: 303, headers });
  }
  if (path === "/signout" || path === "/revoke") {
    if (!post || !auth) return new Response(null, { status: 403 });
    await user(auth[0]).settings(
      auth[1],
      path === "/signout" ? "logout" : "revoke",
    );
    return redirect("/", path === "/signout" ? "" : undefined);
  }
  const oauth = url.searchParams.get("oauth");
  const next = oauth?.startsWith("?") ? "/authorize" + oauth : "/";
  const suffix = next === "/" ? "" : "?oauth=" + encodeURIComponent(oauth!);
  const signup = path === "/signup",
    edit = path === "/preferences";
  if (edit && !me) return redirect("/signin");
  let error = "";
  if (post) {
    const username = str("username").trim().toLowerCase(),
      password = str("password");
    const parsed = base.extend({ address: profile.shape.address }).safeParse({
      city: str("city"),
      diet: str("diet"),
      address: str("address"),
      budget: Number(str("budget")),
      allergens: form.getAll("allergens"),
    });
    if ((signup || edit) && !parsed.success)
      error = "Check your delivery preferences.";
    else if (edit && auth && parsed.success) {
      if (str("expected") !== digest(auth[1])) return redirect("/");
      await user(auth[0]).settings(auth[1], "profile", parsed.data as Profile);
      return redirect("/");
    } else if (
      !/^[a-z0-9._-]{3,40}$/.test(username) ||
      password.length < 12 ||
      new TextEncoder().encode(password).length > 72
    )
      error = "Use a valid username and a password of 12–72 bytes.";
    else {
      const key = digest("user:" + username);
      if (!(await env.ISSUE.limit({ key: "login:" + key })).success)
        return new Response("Please try again in a minute.", { status: 429 });
      const token = await user(key).authenticate(
        username,
        password,
        signup ? (parsed.data as Profile) : undefined,
      );
      if (token) return redirect(next, key + "." + token);
      error = signup
        ? "Username unavailable. Choose another."
        : "Incorrect username or password.";
    }
  }
  if (edit && me && auth)
    return page(
      `<h1>Delivery preferences</h1><p>${escape(error)}</p><form method=post><input type=hidden name=expected value="${digest(auth[1])}">${fields(me.profile)}<small>Saving resets your cart and checkout preview on all connected devices.</small><button>Save and clear cart</button></form>`,
    );
  return page(`<h1>${signup ? "Create your account" : "Welcome back"}</h1><p>One account for your cart and orders across Twiggy, ChatGPT and Claude.</p>${error ? "<p role=alert>" + error + "</p>" : ""}<form method=post><label>Username<input name=username autocomplete=username required pattern="[A-Za-z0-9._\\-]{3,40}" maxlength=40 placeholder="Your username"></label><small>3–40 letters, numbers, dots, underscores or hyphens</small>
 <label>Password<input type=password name=password autocomplete="${signup ? "new-password" : "current-password"}" minlength=12 maxlength=72 required placeholder="12 or more characters"></label>${signup ? fields() : ""}
 <button>${signup ? "Create account" : "Sign in"}</button></form><a href="${signup ? "/signin" : "/signup"}${suffix}">${signup ? "Sign in instead" : "Create account"}</a>`);
}
export const provider = new OAuthProvider<Env>({
  apiRoute: "/mcp",
  apiHandler: {
    async fetch(req, env, ctx) {
      const { key, version } = ctx.props as { key: string; version?: number };
      if (typeof version !== "number")
        return new Response("Reconnect to your Twiggy account", {
          status: 401,
          headers: { "WWW-Authenticate": 'Bearer error="invalid_token"' },
        });
      const forwarded = new Request(req);
      forwarded.headers.set("X-Twiggy-Version", String(version));
      return env.USERS.get(env.USERS.idFromName(key)).fetch(forwarded);
    },
  },
  defaultHandler: {
    async fetch(req, env) {
      try {
        return await handle(req, env as Env & { OAUTH_PROVIDER: OAuthHelpers });
      } catch {
        return new Response("Unable to complete sign-in. Please start again.", {
          status: 400,
        });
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
  refreshTokenTTL: 2592000,
  clientRegistrationTTL: 2592000,
});

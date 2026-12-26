import { DurableObject } from "cloudflare:workers";
import { WebStandardStreamableHTTPServerTransport as Transport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcp } from "../protocol.js";
import { executeTool, type Account, type Store } from "../engine.js";
import {
  base,
  digest,
  secret,
  type Dish,
  type Restaurant,
  type Profile,
} from "../domain.js";
import { inputs, type Tool, Problem } from "../contracts.js";
import catalogue from "./catalogue.json";

import { provider, demos, sessionCookie, browserToken } from "./connect.js";
export interface Env {
  OAUTH_KV: KVNamespace;
  USERS: DurableObjectNamespace<Diner>;
  ISSUE: RateLimit;
}
const restaurants = catalogue.rs as Restaurant[],
  dishes = catalogue.ds as Dish[];
type Receipt = {
  snapshot: Parameters<Store["create"]>[1];
  placed: number;
  cancelled?: number;
  source?: string;
};
const ttl = 86400000;
const unauthorized = () =>
  new Response("Bearer token required", {
    status: 401,
    headers: { "WWW-Authenticate": "Bearer" },
  });
export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const { origin, pathname } = new URL(req.url);
    if (pathname.startsWith("/shop/")) {
      const json = (data: unknown, status = 200, cookie?: string) =>
        Response.json(data, {
          status,
          headers: {
            "Cache-Control": "private, no-store",
            ...(cookie ? { "Set-Cookie": cookie } : {}),
          },
        });
      if (
        req.method !== "POST" ||
        req.headers.get("Origin") !== origin ||
        req.headers.get("Content-Type") !== "application/json"
      )
        return json({ error: "Forbidden" }, 403);
      if (Number(req.headers.get("Content-Length") ?? Infinity) > 8192)
        return json({ error: "Too large" }, 413);
      const body = await req.json<Record<string, unknown>>().catch(() => null);
      if (!body || typeof body !== "object")
        return json({ error: "Invalid input" }, 400);
      if (pathname === "/shop/start") {
        if (
          !(
            await env.ISSUE.limit({
              key: "shop:" + req.headers.get("CF-Connecting-IP"),
            })
          ).success
        )
          return json({ error: "Try again in a minute" }, 429);
        const demo = demos.find((d) => d.id === body.id);
        if (!demo) return json({ error: "Unknown demo" }, 400);
        const { city, diet, allergens, budget } = demo;
        const token = secret();
        await env.USERS.get(env.USERS.idFromName(digest(token))).init({
          ...base.parse({ city, diet, allergens, budget }),
          address: "City centre",
        } as Profile);
        return json({ ok: true }, 200, sessionCookie(token));
      }
      const token = browserToken(req);
      if (!token) return json({ error: "Sign in" }, 401);
      const key = digest(token);
      if (body.session && body.session !== key.slice(0, 16))
        return json({ error: "Session changed. Refresh this page." }, 409);
      if (pathname !== "/shop/state" && !body.session)
        return json({ error: "Missing session" }, 400);
      const stub = env.USERS.get(env.USERS.idFromName(key));
      const result = JSON.parse(
        await stub.shop(pathname.slice(6), JSON.stringify(body.args ?? {})),
      );
      return json(
        { ...result, session: key.slice(0, 16) },
        result.error === "EXPIRED" ? 401 : result.error ? 400 : 200,
      );
    }
    if (pathname !== "/api/eval/token" && pathname !== "/mcp") {
      if (
        req.method === "POST" &&
        !(
          await env.ISSUE.limit({
            key:
              pathname + ":" + (req.headers.get("CF-Connecting-IP") ?? "local"),
          })
        ).success
      )
        return new Response(null, { status: 429 });
      return provider.fetch(req, env, ctx);
    }
    if (
      pathname === "/mcp" &&
      !/^Bearer [\w-]{43}$/i.test(req.headers.get("Authorization") ?? "")
    ) {
      if (req.headers.has("Origin") && req.headers.get("Origin") !== origin)
        return new Response(null, { status: 403 });
      return provider.fetch(req, env, ctx);
    }
    if (req.headers.has("Origin") && req.headers.get("Origin") !== origin)
      return new Response(null, { status: 403 });
    if (req.method !== "POST")
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    if (
      !req.headers
        .get("Content-Type")
        ?.toLowerCase()
        .startsWith("application/json")
    )
      return new Response(null, { status: 415 });
    if (Number(req.headers.get("Content-Length") ?? Infinity) > 65536)
      return new Response(null, { status: 413 });
    const issue = pathname === "/api/eval/token";
    if (
      issue &&
      !(
        await env.ISSUE.limit({
          key: req.headers.get("CF-Connecting-IP") ?? "local",
        })
      ).success
    )
      return new Response(null, { status: 429 });
    const token = issue
      ? secret()
      : req.headers.get("Authorization")?.match(/^Bearer ([\w-]{43})$/i)?.[1];
    if (!token) return unauthorized();
    const stub = env.USERS.get(env.USERS.idFromName(digest(token)));
    if (!issue) return stub.fetch(req);
    const parsed = base.safeParse(await req.json().catch(() => null));
    if (!parsed.success)
      return Response.json({ error: "INVALID_PROFILE" }, { status: 400 });
    await stub.init({ ...parsed.data, address: "City centre" } as Profile);
    return Response.json(
      { token },
      { headers: { "Cache-Control": "no-store" } },
    );
  },
};
export class Diner extends DurableObject<Env> {
  async login(id: string, password: string) {
    const saved = await this.ctx.storage.get<typeof demos>("demos-v1");
    if (!saved) await this.ctx.storage.put("demos-v1", demos);
    const row = (saved ?? demos).find(
      (d) => d.id === id && d.password === password,
    );
    if (row) {
      const { city, diet, budget, allergens } = row;
      return { city, diet, budget, allergens };
    }
  }
  async init(profile: Profile) {
    const expires = Date.now() + ttl;
    await this.ctx.storage.put({
      account: { profile, basket: { items: {}, constraints: {} }, revision: 0 },
      expires,
    });
    await this.ctx.storage.setAlarm(expires);
  }
  async current() {
    const expires = await this.ctx.storage.get<number>("expires");
    if (!expires || expires <= Date.now()) return null;
    return (await this.ctx.storage.get<Account>("account"))?.profile ?? null;
  }
  async linked(host: string) {
    const links = (await this.ctx.storage.get<string[]>("links")) ?? [];
    await this.ctx.storage.put(
      "links",
      [...new Set([...links, host])].slice(-6),
    );
  }
  async shop(action: string, payload: string) {
    return JSON.stringify(await this.shopData(action, JSON.parse(payload)));
  }
  private async shopData(
    action: string,
    args: unknown,
  ): Promise<{ data?: unknown; error?: string }> {
    try {
      return await this.ctx.storage.transaction(async (t) => {
        const account = await t.get<Account>("account");
        if (!account || ((await t.get<number>("expires")) ?? 0) <= Date.now())
          return { error: "EXPIRED" };
        const store = makeStore(t, account, "Website");
        if (action === "state") {
          const cart = await executeTool(store, "view_cart", {});
          const ids = await t.list<string>({
            prefix: "history:",
            reverse: true,
            limit: 25,
          });
          const orders = await Promise.all(
            [...ids.values()].map(async (id) => ({
              ...(await store.order(id, false)),
              source: (await t.get<Receipt>("order:" + id))?.source ?? "MCP",
            })),
          );
          return {
            data: {
              cart,
              orders,
              profile: account.profile,
              links: (await t.get<string[]>("links")) ?? [],
            },
          };
        }
        if (!Object.hasOwn(inputs, action)) return { error: "Unknown action" };
        // Browsing stays available even when the existing basket uses the full budget.
        if (action === "search_restaurants" || action === "get_menu")
          store.user.basket = { items: {}, constraints: {} };
        return { data: await executeTool(store, action as Tool, args) };
      });
    } catch (e) {
      return { error: e instanceof Problem ? e.code : "INVALID_REQUEST" };
    }
  }
  async alarm() {
    await this.ctx.storage.deleteAll();
  }
  async fetch(req: Request) {
    if (((await this.ctx.storage.get<number>("expires")) ?? 0) <= Date.now())
      return unauthorized();
    const server = createMcp((name, args) =>
      this.ctx.storage.transaction(async (t) => {
        const account = await t.get<Account>("account");
        if (!account) throw new Problem("EXPIRED");
        return executeTool(makeStore(t, account), name, args);
      }),
    );
    const transport = new Transport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    try {
      return await transport.handleRequest(req);
    } finally {
      await server.close();
    }
  }
}
function makeStore(
  t: DurableObjectTransaction,
  account: Account,
  source = "MCP",
): Store {
  return {
    user: structuredClone(account),
    async kitchens(city, ids) {
      const extra = dishes
        .filter((d) => ids.includes(d.id))
        .map((d) => d.restaurant_id);
      return restaurants.filter((r) => r.city === city || extra.includes(r.id));
    },
    async menu(ids, local) {
      return dishes.filter(
        (d) => ids.includes(d.id) || local.includes(d.restaurant_id),
      );
    },
    async save(basket) {
      await t.put("account", {
        ...account,
        basket,
        pending: undefined,
        revision: account.revision + 1,
      });
    },
    async preview(pending) {
      await t.put("account", { ...account, pending });
    },
    async now() {
      return Date.now();
    },
    async operation(key, args) {
      const op = await t.get<{
        payload: string;
        result: Parameters<Store["record"]>[2];
      }>("op:" + key);
      if (op)
        return { same: op.payload === JSON.stringify(args), result: op.result };
    },
    async record(key, args, result) {
      await t.put("op:" + key, { payload: JSON.stringify(args), result });
    },
    async create(_, snapshot) {
      const id = crypto.randomUUID(),
        placed = Date.now();
      await t.put("order:" + id, { snapshot, placed, source });
      await t.put("history:" + placed + ":" + id, id);
      return this.order(id, false);
    },
    async last() {
      const rows = await t.list<string>({
        prefix: "history:",
        reverse: true,
        end: "history:" + (Date.now() - 90000) + ";",
      });
      for (const id of rows.values()) {
        const row = await t.get<Receipt>("order:" + id);
        if (row && !row.cancelled) return row;
      }
    },
    async order(order_id, cancel) {
      const key = "order:" + order_id,
        row = await t.get<Receipt>(key);
      if (!row) throw new Problem("NOT_FOUND", 404);
      const now = Date.now(),
        age = now - row.placed;
      const stage = [90000, 60000, 30000, 15000, 0].find((x) => age >= x) ?? 0;
      if (cancel && !row.cancelled) {
        if (stage >= 30000) throw new Problem("TOO_LATE", 409);
        row.cancelled = now;
        await t.put(key, row);
      }
      const status = row.cancelled
        ? "CANCELLED"
        : stage === 90000
          ? "DELIVERED"
          : stage === 60000
            ? "OUT_FOR_DELIVERY"
            : stage === 30000
              ? "PREPARING"
              : stage === 15000
                ? "ACCEPTED"
                : "PLACED";
      return {
        order_id,
        status,
        cart: row.snapshot.cart,
        placed_at: new Date(row.placed).toISOString(),
        updated_at: new Date(row.cancelled ?? row.placed + stage).toISOString(),
      };
    },
  };
}

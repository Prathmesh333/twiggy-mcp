import type { Express } from "express";
import type pg from "pg";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { outputs, Problem, type Tool, type Limits } from "./contracts.js";
import { intersect, policy } from "./commerce.js";
import type { Profile } from "./db.js";
import { Planner, enabled } from "./model.js";
import { numbers, parseRequest } from "./intent.js";

type Cart = z.infer<typeof outputs.view_cart>;
type Choice = z.infer<typeof outputs.search_restaurants>["restaurants"][number];
type Session = {
  history?: Array<{
    text: string;
    reply: string;
    calls: Record<string, unknown>[];
  }>;
  options?: Choice[];
  limits?: Limits;
  quantity?: number;
  revision?: number;
  order?: string;
  pending?: { ref: string; key: string; expires: string; revision: number };
  restrictions?: Limits;
  touched: number;
};
const request = z.strictObject({
  turn_id: z.uuid(),
  text: z.string().trim().min(1).max(600),
  preview_ref: z.uuid().optional(),
});
type Send = (event: string, data: Record<string, unknown>) => void;
type Call = <K extends Tool>(
  name: K,
  args?: Record<string, unknown>,
) => Promise<z.infer<(typeof outputs)[K]>>;
const summary = (cart: Cart) =>
  (cart.restaurant_name ? cart.restaurant_name + " · " : "") +
  cart.lines.map((l) => l.quantity + " × " + l.dish.name).join(", ") +
  " · ₹" +
  cart.total +
  " · " +
  cart.eta_minutes +
  " min";
const guidance: Record<string, string> = {
  MODEL_UNAVAILABLE:
    "The language model could not complete this turn. Check your cart before retrying.",
  OVER_BUDGET:
    "That would exceed your spending limit. I kept your cart unchanged. Would you like a cheaper option?",
  ALLERGEN_CONFLICT:
    "That conflicts with your allergen exclusions. Would you like another option?",
  DIET_CONFLICT:
    "That doesn’t match your diet. Would you like a different dish?",
  STALE_CART: "Your cart changed. Review it again before ordering.",
  INVALID_CONFIRMATION:
    "That preview is no longer valid. Please review the cart again.",
  EXPIRED_CONFIRMATION: "That preview expired. Please review the cart again.",
  TOO_LATE:
    "The kitchen has started preparing this order. It can no longer be cancelled.",
};
async function respond(
  state: Session,
  body: z.infer<typeof request>,
  call: Call,
  send: Send,
  profile: Profile,
) {
  const destination = profile.address ?? profile.city + " city centre";
  const text = body.text
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .trim();
  const pending = state.pending;
  state.pending = undefined;
  const cart = await call("view_cart");
  send("cart", { cart });
  const emitQuote = (key: string, expires: string, second = false) => {
    const ref = randomUUID();
    state.pending = { ref, key, expires, revision: cart.revision };
    send("preview", {
      ref,
      expires,
      second,
      revision: cart.revision,
      destination,
    });
    return (
      (second ? "One more confirmation for this high-value order. " : "") +
      summary(cart) +
      " to " +
      destination +
      ". " +
      (second ? "Confirm again" : "Place this order") +
      "?"
    );
  };
  async function review(current: Cart) {
    if (!current.lines.length)
      return "Your cart is empty. What would you like to eat?";
    const restrictions = state.restrictions ?? {};
    for (const { dish } of current.lines) {
      if (policy(dish, profile, restrictions))
        return "Your cart conflicts with your latest restrictions. Which item should I remove?";
    }
    if (
      current.total > (restrictions.max_total ?? Infinity) ||
      (current.eta_minutes ?? 0) > (restrictions.max_eta ?? Infinity)
    )
      return "Your cart exceeds the latest price or time limit. Which item should I change?";
    const quote = await call("preview_order", {
      expected_revision: current.revision,
    });
    Object.assign(cart, quote.cart);
    return emitQuote(quote.confirmation_id, quote.expires_at);
  }
  if (/^(yes|haan|confirm)$/.test(text)) {
    if (
      !pending ||
      body.preview_ref !== pending.ref ||
      pending.revision !== cart.revision ||
      Date.parse(pending.expires) <= Date.now()
    )
      return "I need a fresh cart review before I can place an order.";
    const placed = await call("place_order", { confirmation_id: pending.key });
    if ("stage" in placed)
      return emitQuote(placed.confirmation_id, placed.expires_at, true);
    state.restrictions = undefined;
    state.order = placed.order.order_id;
    send("order", { order: placed.order });
    send("cart", { cart: await call("view_cart") });
    return (
      "Order placed! " + summary(placed.order.cart) + ". I’ll keep you updated."
    );
  }
  if (/^(no|decline|stop|never mind|cancel)$/.test(text))
    return "I haven’t placed an order. Your cart is unchanged.";
  if (/^(track( my)? order|status|cancel (my )?order)$/.test(text)) {
    if (!state.order) return "I can’t find a recent order in this chat.";
    const order = await call(
      text.startsWith("cancel") ? "cancel_order" : "track_order",
      { order_id: state.order },
    );
    send("order", { order });
    return (
      "Your order is " + order.status.toLowerCase().replaceAll("_", " ") + "."
    );
  }
  if (/^(review( cart)?|checkout|preview|keep one|place order)$/.test(text))
    return review(cart);
  const change = async (args: Record<string, unknown>) => {
    const next = await call("add_to_cart", {
      ...args,
      constraints: intersect(
        state.restrictions ?? {},
        (args.constraints ?? {}) as Limits,
      ),
      request_id: body.turn_id,
      expected_revision: cart.revision,
    });
    state.options = undefined;
    if (!next.lines.length) state.restrictions = undefined;
    send("cart", { cart: next });
    return next.lines.length ? review(next) : "Your cart is now empty.";
  };
  const planner = enabled()
    ? new Planner(
        text,
        cart,
        profile,
        state.restrictions ?? {},
        state.history ?? [],
        state.options ?? [],
        send,
      )
    : undefined;
  const ask = async (q: string) => (planner ? planner.clarify(q) : q);
  const choose = text.match(
    /^(?:add|order|choose) (?:the )?(first|second|third|[123])(?: one)?$/,
  );
  if (choose && state.options) {
    const index =
      ({ first: 1, second: 2, third: 3 } as Record<string, number>)[
        choose[1]
      ] ?? Number(choose[1]);
    const option = state.options[index - 1];
    if (!option || state.revision !== cart.revision)
      return "Those choices changed. What should I search for again?";
    return change({
      dish_id: option.match.id,
      quantity: state.quantity,
      constraints: state.limits,
    });
  }
  if (
    planner &&
    state.options &&
    state.revision === cart.revision &&
    /^(?:i.ll take|go with|put|add|order|choose) (?:the )?(?:cheapest|fastest|last|middle|top|other|second|first|third)(?: one| option)?$/.test(
      text,
    )
  ) {
    const choice = await planner.followup(state.options);
    if (!choice) return "Which of the displayed dishes should I add?";
    return change({
      dish_id: choice.match.id,
      quantity: state.quantity,
      constraints: state.limits,
    });
  }
  const edit = text.match(
    /^(?:yes,? but )?(make it|add|set|remove) ?(one|two|three|four|five|six|\d+)?(?: more)?(?: (d\d{4}))?$/,
  );
  const swap = /^(swap|replace) .*(milder|less spicy)$/.test(text);
  const restaurant = text.match(/\bfrom ([a-z ]+\d+)\b/)?.[1];
  const parsed = parseRequest(
    restaurant ? text.replace("from " + restaurant, "") : text,
  );
  if (parsed.unsupported)
    return "I can’t verify all those restrictions from the menu. Which ingredients should I check with you?";
  const { min_spice, max_spice, ...hard } = parsed.limits;
  if (!edit) state.restrictions = intersect(state.restrictions ?? {}, hard);

  if (edit || swap) {
    const candidates = cart.lines.filter((l) =>
      edit?.[3]
        ? l.dish.id === edit[3].toUpperCase()
        : !swap ||
          !text.includes("paneer") ||
          l.dish.name.toLowerCase().includes("paneer"),
    );
    if (candidates.length !== 1)
      return ask("Which dish would you like to change?");
    const { dish, quantity } = candidates[0];
    if (swap) {
      if (!dish.spice_level)
        return "That dish is already at the lowest spice level.";
      const menu = await call("get_menu", {
        restaurant_id: dish.restaurant_id,
        replace_dish_id: dish.id,
        max_spice: dish.spice_level - 1,
        quantity,
      });
      const replacement = menu.dishes[0];
      if (!replacement)
        return "I couldn’t find a milder match in this kitchen within your limits.";
      return change({
        mode: "swap",
        constraints: { max_spice: dish.spice_level - 1 },
        replace_dish_id: dish.id,
        dish_id: replacement.id,
        quantity,
      });
    }
    if (edit?.[1] === "remove")
      return change({ mode: "remove", dish_id: dish.id });
    const n = edit?.[2];
    if (!n) return "How many portions would you like?";
    return change({
      dish_id: dish.id,
      mode: edit?.[1] === "add" ? "add" : "set",
      quantity: numbers[n] ?? Number(n),
    });
  }
  state.options = undefined;
  if (/^(something nice|anything|surprise me|hi|hello)$/.test(text))
    return ask("What kind of food are you in the mood for?");

  if (/^(order|add|get me) (something|anything)( nice)?$/.test(text))
    return "Which cuisine would you like?";
  if (/^(order|add) (the )?(first|second|third)( one)?$/.test(text))
    return "Which menu should I look at first?";
  const { cuisine, quantity } = parsed;
  const limits = intersect(state.restrictions ?? {}, parsed.limits);
  if ((limits.max_total ?? 1) < 1 || (limits.max_eta ?? 1) < 1)
    return "No meal fits that limit. Could you choose a higher limit in a new chat?";
  if (/^(?:yes|haan)\b/.test(text))
    return "I paused checkout. What would you like to change?";

  const browse =
    !/^(?:please )?(order|get me|add|i want|bring me|i.d like to order|can you order|could you order)\b/.test(
      text,
    ) ||
    /\b(?:show|suggest|recommendations|options|browse|compare|don.t|not yet)\b/.test(
      text,
    );
  const known = { dish: parsed.dish, cuisine, name: restaurant, quantity };
  const plan = await planner?.search(known, limits);
  if (plan?.question) return plan.question;
  const filters = plan?.filters ?? { ...known, ...limits };
  const dish = filters.dish;
  if (
    !planner &&
    !restaurant &&
    !dish &&
    !cuisine &&
    (!Object.keys(parsed.limits).length ||
      !/\b(something|anything|food|meal|lunch|dinner|breakfast|snack|khana)\b/.test(
        text,
      ))
  )
    return "What kind of food are you in the mood for?";
  const lighter =
    /\blight\b/.test(text) && !filters.cuisine
      ? await call("search_restaurants", { ...filters, cuisine: "Healthy" })
      : undefined;
  const list = lighter?.restaurants.length
    ? lighter
    : await call("search_restaurants", filters);
  if (/cheapest|least expensive|lowest price/.test(text))
    list.restaurants.sort((a, b) => a.match.price - b.match.price);
  if (/best rated|highest rated/.test(text))
    list.restaurants.sort((a, b) => b.match.rating - a.match.rating);
  let options = list.restaurants.slice(0, 3);
  if (!options.length) {
    const exclusions = [
      ...new Set([...profile.allergens, ...(limits.exclude ?? [])]),
    ];
    const cap = Math.min(profile.budget, limits.max_total ?? Infinity);
    const target = restaurant
      ? "at " + restaurant
      : "for " +
        (quantity > 1 ? quantity + " portions of " : "") +
        (dish ?? cuisine ?? "this request");
    const details = [
      profile.city,
      "₹" + cap + " total",
      ...(limits.max_eta ? [limits.max_eta + " minutes"] : []),
      ...(exclusions.length
        ? ["excluding " + exclusions.join(", ").replaceAll("_", " ")]
        : []),
    ];
    return (
      "I found no match " +
      target +
      " in " +
      details.join(" · ") +
      ". Would you like to try another " +
      (restaurant ? "restaurant" : "dish") +
      "?"
    );
  }

  if (planner && plan?.id) {
    const selected = await planner.select(plan.id, options, !browse, quantity);
    options = [selected, ...options.filter((o) => o !== selected)];
  }
  if (!browse)
    return change({
      dish_id: options[0].match.id,
      quantity,
      constraints: limits,
    });
  Object.assign(state, { options, quantity, limits, revision: cart.revision });
  send("choices", { options, quantity });
  const lead = options[0].match;
  return planner
    ? "I’d suggest " +
        lead.name +
        " from " +
        options[0].name +
        " for ₹" +
        lead.price * quantity +
        " in about " +
        lead.eta_minutes +
        " minutes. Which would you like to add?"
    : "Here’s what fits. Which would you like to add?";
}
export function genie(app: Express, db: pg.Pool) {
  const sessions = new Map<string, Session>();
  const active = new Set<string>();
  app.get("/api/chat", (_, res) => {
    const session = sessions.get(res.locals.digest);
    res.json({
      history:
        session && Date.now() - session.touched < 3600000
          ? (session.history ?? [])
          : [],
    });
  });
  app.post("/api/chat/reset", (_, res) => {
    const state = sessions.get(res.locals.digest);
    if (active.has(res.locals.owner)) throw new Problem("BUSY", 409);
    if (state) {
      state.pending = undefined;
      state.options = undefined;
      state.history = [];
      state.restrictions = undefined;
    }
    res.sendStatus(204);
  });
  app.post("/api/chat", async (req, res) => {
    const body = request.parse(req.body);
    const { owner, digest } = res.locals;
    if (active.has(owner)) throw new Problem("BUSY", 409);
    active.add(owner);
    const client = new Client({ name: "genie", version: "1" });
    const calls: Record<string, unknown>[] = [];
    let sequence = 0;
    const send: Send = (event, data) => {
      if (event === "tool_end") calls.push(data);
      if (event === "model_call")
        calls.push({
          name: "Model → " + data.name,
          call_id: randomUUID(),
          duration_ms: data.duration_ms,
        });
      if (!res.destroyed)
        res.write(
          "data: " +
            JSON.stringify({
              event,
              turn_id: body.turn_id,
              sequence: ++sequence,
              ...data,
            }) +
            "\n\n",
        );
    };
    try {
      const inserted = await db.query(
        "insert into chat_turns(owner,id) values($1,$2) on conflict do nothing",
        [owner, body.turn_id],
      );
      if (!inserted.rowCount) throw new Problem("DUPLICATE_TURN", 409);
      const p = (
        await db.query("select profile from users where id=$1", [owner])
      ).rows[0].profile;
      for (const [key, s] of sessions)
        if (Date.now() - s.touched > 3600000) sessions.delete(key);
      const state: Session = sessions.get(digest) ?? { touched: Date.now() };
      state.touched = Date.now();
      sessions.set(digest, state);
      res.set({
        "Content-Type": "text/event-stream",
        "X-Accel-Buffering": "no",
      });
      res.flushHeaders();
      const endpoint = new URL(
        process.env.INTERNAL_MCP_URL ??
          "http://127.0.0.1:" + req.socket.localPort + "/mcp",
      );
      await client.connect(
        new StreamableHTTPClientTransport(endpoint, {
          requestInit: {
            headers: { Authorization: res.locals.authorization },
            redirect: "error",
          },
        }),
      );
      const call: Call = async <K extends Tool>(
        name: K,
        args: Record<string, unknown> = {},
      ) => {
        const start = Date.now(),
          call_id = randomUUID();
        send("tool_start", { name, call_id });
        if (res.destroyed) throw new Problem("DISCONNECTED");
        const result = await client.callTool({ name, arguments: args });
        const code = result.isError
          ? ((result.structuredContent as { error?: { code: string } })?.error
              ?.code ?? "FAILED")
          : null;
        send("tool_end", {
          name,
          call_id,
          duration_ms: Date.now() - start,
          code,
        });
        if (code) throw new Problem(code);
        return outputs[name].parse(
          (result.structuredContent as { data: unknown }).data,
        ) as z.infer<(typeof outputs)[K]>;
      };
      const reply = await respond(state, body, call, send, p);
      for (const delta of reply.match(/\S+\s*/g) ?? []) {
        if (res.destroyed) break;
        send("text_delta", { delta });
        await pause(16);
      }
      state.history = [
        ...(state.history ?? []),
        { text: body.text, reply, calls },
      ].slice(-24);
      send("done", {});
      res.end();
    } catch (e) {
      if (!res.headersSent) throw e;
      const state = sessions.get(digest);
      if (state) state.pending = undefined;
      const code = e instanceof Problem ? e.code : "UNAVAILABLE";
      send("error", {
        code,
        message:
          guidance[code] ??
          "I couldn’t complete that request. Check the current cart before trying again.",
      });
      res.end();
    } finally {
      active.delete(owner);
      await client.close();
    }
  });
}

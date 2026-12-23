import type pg from "pg";
import { isDeepStrictEqual } from "node:util";
import {
  type Profile,
  type Dish,
  type Restaurant,
  tx,
  digest,
  secret,
  allergens,
} from "./db.js";
import {
  inputs,
  outputs,
  Problem,
  type Tool,
  type Limits,
} from "./contracts.js";

type Basket = { items: Record<string, number>; constraints: Limits };
const empty = (): Basket => ({ items: {}, constraints: {} });
function travel(r: Restaurant, p: Profile) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((p.lat - r.lat) * rad) / 2) ** 2 +
    Math.cos(p.lat * rad) *
      Math.cos(r.lat * rad) *
      Math.sin(((p.lng - r.lng) * rad) / 2) ** 2;
  return Math.ceil(3 * 12742 * Math.asin(Math.sqrt(Math.min(1, h))));
}
export function intersect(a: Limits, b: Limits): Limits {
  const diet = ([a.diet, b.diet].filter(Boolean) as Profile["diet"][]).sort(
    (a, b) =>
      ["jain", "veg", "eggetarian", "nonveg"].indexOf(a) -
      ["jain", "veg", "eggetarian", "nonveg"].indexOf(b),
  )[0];
  const out: Limits = {
    ...a,
    ...b,
    exclude: allergens.parse([...(a.exclude ?? []), ...(b.exclude ?? [])]),
  };
  if (diet) out.diet = diet;
  for (const k of ["max_total", "max_eta", "max_spice"] as const)
    if (a[k] != null && b[k] != null) out[k] = Math.min(a[k], b[k]);
  if (a.min_spice != null && b.min_spice != null)
    out.min_spice = Math.max(a.min_spice, b.min_spice);
  if ((out.min_spice ?? 0) > (out.max_spice ?? 5))
    throw new Problem("INVALID_SPICE");
  return out;
}
export function policy(d: Dish, p: Profile, l: Limits) {
  for (const diet of [p.diet, l.diet]) {
    if (
      (diet === "jain" && !d.jain_friendly) ||
      ((diet === "veg" || diet === "jain") && d.veg_type !== "veg") ||
      (diet === "eggetarian" && d.veg_type === "nonveg")
    )
      return "DIET_CONFLICT";
  }
  const excluded = [...p.allergens, ...(l.exclude ?? [])];
  if (
    d.allergens.some((x) => excluded.includes(x)) ||
    (d.veg_type === "egg" && excluded.includes("egg")) ||
    (/prawn/i.test(d.name) && excluded.includes("shellfish"))
  )
    return "ALLERGEN_CONFLICT";
  if (d.spice_level < (l.min_spice ?? 0) || d.spice_level > (l.max_spice ?? 5))
    return "SPICE_CONFLICT";
}
async function readOrder(
  c: pg.PoolClient,
  owner: string,
  id: string,
  cancel = false,
) {
  const row = (
    await c.query("select * from orders where id=$1 and owner=$2 for update", [
      id,
      owner,
    ])
  ).rows[0];
  if (!row) throw new Problem("NOT_FOUND", 404);
  if (cancel && row.status !== "CANCELLED") {
    if (!["PLACED", "ACCEPTED"].includes(row.status))
      throw new Problem("TOO_LATE", 409);
    await transition(c, id, "CANCELLED");
    row.status = "CANCELLED";
  }
  const event = (
    await c.query("select at from events where order_id=$1 and status=$2", [
      id,
      row.status,
    ])
  ).rows[0];
  return {
    order_id: id,
    status: row.status,
    cart: row.snapshot.cart,
    placed_at: row.placed_at.toISOString(),
    updated_at: event.at.toISOString(),
  };
}
async function transition(c: pg.PoolClient, id: string, status: string) {
  await c.query("update orders set status=$2 where id=$1", [id, status]);
  await c.query("insert into events(order_id,status) values($1,$2)", [
    id,
    status,
  ]);
}
export async function tick(db: pg.Pool) {
  await tx(db, async (c) => {
    const due = await c.query(
      `select o.id,s.next from orders o join (values ('PLACED','ACCEPTED',15),('ACCEPTED','PREPARING',30),('PREPARING','OUT_FOR_DELIVERY',60),('OUT_FOR_DELIVERY','DELIVERED',90)) s(current_state,next,seconds) on o.status=s.current_state where placed_at+s.seconds*interval '1 second'<=now() order by placed_at limit 100 for update of o skip locked`,
    );
    for (const r of due.rows) await transition(c, r.id, r.next);
  });
}
export async function run(
  db: pg.Pool,
  owner: string,
  name: Tool,
  raw: unknown,
) {
  const args = inputs[name].parse(raw);
  return tx(db, async (c) => {
    const u = (
      await c.query("select * from users where id=$1 for update", [owner])
    ).rows[0];
    const p: Profile = u.profile;
    let basket: Basket = u.basket;
    const execute = async () => {
      if ("order_id" in args)
        return readOrder(c, owner, args.order_id, name === "cancel_order");
      const edit =
        name === "add_to_cart" ? inputs.add_to_cart.parse(args) : null;
      if (edit?.request_id) {
        const op = (
          await c.query(
            "select *, payload=$3::jsonb as same from operations where owner=$1 and key=$2",
            [owner, edit.request_id, args],
          )
        ).rows[0];
        if (op) {
          if (!op.same) throw new Problem("IDEMPOTENCY_CONFLICT", 409);
          return op.result;
        }
      }
      if (
        "expected_revision" in args &&
        args.expected_revision !== undefined &&
        args.expected_revision !== u.revision
      )
        throw new Problem("STALE_CART", 409);
      const original = structuredClone(basket);
      if (edit) {
        const {
          mode = "add",
          dish_id: id,
          replace_dish_id: old,
          quantity: q,
        } = edit;
        const items = basket.items;
        if (
          (mode === "swap") !== !!old ||
          (mode === "remove" && q !== undefined)
        )
          throw new Problem("INVALID_INPUT", 400);
        if (mode === "remove" || mode === "swap") {
          const target = old ?? id;
          if (!items[target]) throw new Problem("NOT_FOUND", 404);
          const count = items[target];
          // A replacement may revise spice preferences, never safety or spending limits.
          if (
            mode === "swap" &&
            Object.keys(items).length === 1 &&
            edit.constraints?.max_spice !== undefined
          )
            delete basket.constraints.min_spice;
          delete items[target];
          if (mode === "swap") items[id] = (items[id] ?? 0) + (q ?? count);
        } else items[id] = (mode === "add" ? (items[id] ?? 0) : 0) + (q ?? 1);
        if (items[id] > 99) throw new Problem("QUANTITY");
        if (!Object.keys(items).length) basket = empty();
        else
          basket.constraints = intersect(
            basket.constraints,
            edit.constraints ?? {},
          );
      }
      const browsing = name === "search_restaurants" || name === "get_menu";
      const ids = Object.keys(basket.items);
      const kitchens: Restaurant[] = (
        await c.query(
          "select data from restaurants where city=$1 or id in(select restaurant_id from dishes where id=any($2)) order by id for share",
          [p.city, ids],
        )
      ).rows.map((r) => r.data);
      const local = kitchens.filter((r) => r.city === p.city);
      if (p.lat == null)
        for (const k of ["lat", "lng"] as const)
          p[k] = local.reduce((s, r) => s + r[k], 0) / local.length;
      const dishes: Dish[] = (
        await c.query(
          "select data from dishes where id=any($1) or restaurant_id=any($2) order by id for share",
          [ids, browsing ? local.map((r) => r.id) : []],
        )
      ).rows.map((r) => r.data);
      const meal = (d: Dish) => ({
        ...d,
        eta_minutes:
          d.prep_minutes +
          travel(
            kitchens.find((r) => r.id === d.restaurant_id)!,
            p,
          ),
      });
      const lines = ids.sort().map((id) => {
        const d = dishes.find((x) => x.id === id);
        if (!d) throw new Problem("NOT_FOUND", 404);
        return { dish: meal(d), quantity: basket.items[id] };
      });
      const total = lines.reduce((s, l) => s + l.dish.price * l.quantity, 0);
      const eta = Math.max(0, ...lines.map((l) => l.dish.eta_minutes));
      const kitchen = lines[0]?.dish.restaurant_id ?? null;
      const limits = basket.constraints;
      const blockers = new Set<string>();
      for (const { dish } of lines) {
        const r = kitchens.find((r) => r.id === dish.restaurant_id)!;
        if (r.city !== p.city) blockers.add("WRONG_CITY");
        if (!r.is_open) blockers.add("CLOSED");
        if (r.id !== kitchen) blockers.add("DIFFERENT_RESTAURANT");
        const issue = policy(dish, p, limits);
        if (issue) blockers.add(issue);
      }
      if (total > Math.min(p.budget, limits.max_total ?? Infinity))
        blockers.add("OVER_BUDGET");
      if (eta > (limits.max_eta ?? Infinity)) blockers.add("ETA_EXCEEDED");
      const cart = {
        revision: u.revision,
        restaurant_id: kitchen,
        restaurant_name: kitchens.find((r) => r.id === kitchen)?.name ?? null,
        lines,
        total,
        eta_minutes: eta || null,
        constraints: limits,
        blocking_reasons: [...blockers],
      };
      if (browsing) {
        const {
          min_spice,
          max_spice,
          max_total,
          max_eta,
          diet,
          exclude,
          ...f
        } =
          name === "get_menu"
            ? inputs.get_menu.parse(args)
            : inputs.search_restaurants.parse(args);
        const replaced =
          "replace_dish_id" in f
            ? lines.find((line) => line.dish.id === f.replace_dish_id)
            : undefined;
        const baseCost =
          total - (replaced ? replaced.quantity * replaced.dish.price : 0);
        const preferences = { ...limits };
        if (replaced && lines.length === 1) delete preferences.min_spice;
        const l = intersect(
          preferences,
          JSON.parse(
            JSON.stringify({
              min_spice,
              max_spice,
              max_total,
              max_eta,
              diet,
              exclude,
            }),
          ),
        );
        const matches = (r: Restaurant) =>
          dishes
            .filter(
              (d) =>
                d.restaurant_id === r.id &&
                (!f.veg || d.veg_type === "veg") &&
                !policy(d, p, l) &&
                d.price <= (f.max_price ?? Infinity) &&
                r.rating >= (f.min_rating ?? 0) &&
                d.name.toLowerCase().includes(f.dish?.toLowerCase() ?? "") &&
                baseCost + d.price * (f.quantity ?? 1) <=
                  Math.min(p.budget, l.max_total ?? Infinity),
            )
            .map(meal)
            .filter(
              (d) =>
                Math.max(
                  replaced && lines.length === 1 ? 0 : eta,
                  d.eta_minutes,
                ) <= (l.max_eta ?? Infinity),
            )
            .sort(rank);
        if ("restaurant_id" in f) {
          const r = local.find((r) => r.id === f.restaurant_id);
          if (!r) throw new Problem("NOT_FOUND", 404);
          return {
            restaurant_id: r.id,
            is_open: r.is_open,
            dishes: matches(r),
          };
        }
        return {
          restaurants: local
            .filter(
              (r) =>
                r.is_open &&
                (!kitchen || kitchen === r.id) &&
                r.name.toLowerCase().includes(f.name?.toLowerCase() ?? "") &&
                (!f.cuisine ||
                  r.cuisine.toLowerCase() === f.cuisine.toLowerCase()),
            )
            .map((r) => ({ ...r, match: matches(r)[0] }))
            .filter((r) => r.match)
            .sort((a, b) => rank(a.match, b.match)),
        };
      }
      if (name === "view_cart") {
        if ("include_usual" in args && args.include_usual) {
          const last = (
            await c.query(
              "select snapshot from orders where owner=$1 and status='DELIVERED' order by placed_at desc limit 1",
              [owner],
            )
          ).rows[0];
          return {
            ...cart,
            usual:
              last?.snapshot.cart.lines.map(
                (x: { dish: Dish; quantity: number }) => ({
                  dish_id: x.dish.id,
                  quantity: x.quantity,
                }),
              ) ?? null,
          };
        }
        return cart;
      }
      if (
        name === "place_order" &&
        (!("confirmation_id" in args) ||
          u.pending?.digest !== digest(args.confirmation_id))
      )
        throw new Problem("INVALID_CONFIRMATION", 409);
      if (blockers.size && edit?.mode !== "remove")
        throw new Problem(cart.blocking_reasons[0]);
      async function save(value: Basket) {
        await c.query(
          "update users set basket=$1, revision=revision+1,pending=null where id=$2",
          [value, owner],
        );
      }
      if (edit) {
        if (!isDeepStrictEqual(original, basket)) {
          await save(basket);
          cart.revision++;
        }
        if (edit.request_id)
          await c.query("insert into operations values($1,$2,$3,$4)", [
            owner,
            edit.request_id,
            args,
            cart,
          ]);
        return cart;
      }
      if (!lines.length) throw new Problem("EMPTY_CART");
      const now = (
        await c.query("select clock_timestamp() as t")
      ).rows[0].t.getTime();
      const snapshot = { cart, profile: p };
      async function preview(second: boolean) {
        const confirmation_id = secret(),
          expires_at = second
            ? u.pending.expires_at
            : new Date(now + 300000).toISOString();
        await c.query("update users set pending=$1 where id=$2", [
          { digest: digest(confirmation_id), expires_at, snapshot, second },
          owner,
        ]);
        return { confirmation_id, expires_at };
      }
      if (name === "preview_order")
        return {
          ...(await preview(false)),
          cart,
          requires_second_confirmation: total > 2000,
        };
      if (Date.parse(u.pending.expires_at) <= now)
        throw new Problem("EXPIRED_CONFIRMATION", 409);
      if (!isDeepStrictEqual(snapshot, u.pending.snapshot))
        throw new Problem("STALE_CART", 409);
      if (total > 2000 && !u.pending.second)
        return {
          ...(await preview(true)),
          stage: "SECOND_CONFIRMATION_REQUIRED",
          total,
        };
      const id = (
        await c.query(
          "insert into orders(owner,digest,snapshot) values($1,$2,$3) returning id",
          [owner, u.pending.digest, snapshot],
        )
      ).rows[0].id;
      await transition(c, id, "PLACED");
      await save(empty());
      return { order: await readOrder(c, owner, id) };
    };
    return outputs[name].parse(await execute());
  });
}
function rank(a: Dish & { eta_minutes: number }, b: typeof a) {
  return (
    a.eta_minutes - b.eta_minutes ||
    b.rating - a.rating ||
    a.price - b.price ||
    a.id.localeCompare(b.id)
  );
}

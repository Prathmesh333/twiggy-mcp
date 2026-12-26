import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Search,
  ShoppingBag,
  ChevronDown,
  MapPin,
  Clock3,
  Star,
  ReceiptText,
  Plus,
  Minus,
  X,
  ArrowRight,
  ArrowLeft,
  Link2,
  Utensils,
  Heart,
  Leaf,
  Flame,
  Check,
  RefreshCw,
  SlidersHorizontal,
  ChevronRight,
  UserRound,
  Bike,
} from "lucide-react";
import "@fontsource-variable/dm-sans";
import "@fontsource/fraunces/latin-600.css";
import "@fontsource/fraunces/latin-600-italic.css";
import "./style.css";
import type { outputs, Tool } from "../contracts";
import type { Profile } from "../domain";
import type { z } from "zod";
type Out<K extends Tool> = z.infer<(typeof outputs)[K]>;
type Shop = {
  cart: Out<"view_cart">;
  orders: (Out<"track_order"> & { source: string })[];
  profile: Profile;
  username?: string;
  links: string[];
};
type Kitchen = Out<"search_restaurants">["restaurants"][number];
type Dish = Kitchen["match"];
type Panel = "cart" | "orders" | "account" | "menu" | "link" | "";
const pictures: Record<string, string[]> = {
  "South Indian": ["masala-dosa0", "masala-dosa1", "masala-dosa2"],
  "North Indian": ["paneer1", "indian-food0", "paneer0", "indian-food1"],
  "Street Food": ["chaat1", "chaat2", "chaat0"],
  Chinese: ["noodles1", "noodles2", "noodles0"],
  Desserts: ["ice-cream0", "indian-dessert1", "ice-cream1"],
  Healthy: ["salad0", "salad1"],
  Biryani: ["biryani0", "biryani1"],
  Seafood: ["fish-curry0", "fish-curry1"],
};
function photo(c: string, i = 0) {
  const list = pictures[c] || ["indian-food2"];
  return "/food/" + list[i % list.length] + ".webp";
}
const steps = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];
const status = (s: string) =>
  s[0] + s.slice(1).toLowerCase().replaceAll("_", " ");
const currency = (n: number) => "₹" + n.toLocaleString("en-IN");
const messages: Record<string, string> = {
  DIFFERENT_RESTAURANT:
    "Your bag already contains another restaurant. Remove those items first.",
  OVER_BUDGET: "That exceeds your budget. Try a smaller quantity.",
  STALE_CART: "Your bag changed. Review it again.",
  INVALID_CONFIRMATION: "The preview changed. Please review the bag again.",
  TOO_LATE: "Preparation has started. Cancellation is closed.",
  EXPIRED_CONFIRMATION: "Your preview expired. Review again.",
};
let session = "";
async function api<T>(path: string, args: unknown = {}): Promise<T> {
  const response = await fetch("/shop/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(path === "start" ? args : { session, args }),
  });
  if (response.status === 401) throw Error("EXPIRED");
  if (response.status === 409) {
    location.reload();
    throw Error("Refreshing session");
  }
  const result = await response.json();
  if (!response.ok)
    throw Error(
      messages[result.error] ||
        result.error?.replaceAll("_", " ") ||
        "Please try again",
    );
  if (result.session) session = result.session;
  return result.data;
}
function App() {
  const [state, set] = useState<Shop>(),
    [restaurants, list] = useState<Kitchen[]>([]),
    [panel, open] = useState<Panel>(""),
    [menu, show] = useState<Kitchen>(),
    [items, fill] = useState<Dish[]>([]),
    [search, query] = useState(""),
    [cuisine, filter] = useState(""),
    [quick, fast] = useState(false),
    [rating, top] = useState(false),
    [sort, orderBy] = useState("Recommended"),
    [liked, like] = useState<string[]>(() => []),
    [saved, save] = useState(false),
    [busy, lock] = useState(false),
    [notice, say] = useState(""),
    [offline, warn] = useState(""),
    [quote, preview] = useState<{
      confirmation_id: string;
      revision: number;
      second?: boolean;
    }>(),
    [ready, loaded] = useState(false);
  const seq = useRef(0),
    last = useRef(""),
    dialog = useRef<HTMLDialogElement>(null);
  async function refresh(initial = false) {
    const n = ++seq.current;
    try {
      let data: Shop;
      try {
        data = await api<Shop>("state");
      } catch (e) {
        if (initial && (e as Error).message === "EXPIRED") {
          await api("start");
          data = await api<Shop>("state");
        } else throw e;
      }
      if (n !== seq.current) return;
      const newest = data.orders[0];
      if (
        last.current &&
        newest &&
        newest.order_id !== last.current &&
        newest.source === "MCP"
      ) {
        say("New assistant order · " + currency(newest.cart.total));
        open("orders");
      }
      last.current = newest?.order_id || "empty";
      if (initial) like(JSON.parse(localStorage["twiggy:" + session] || "[]"));
      set(data);
      warn("");
      preview((q) => (q?.revision === data.cart.revision ? q : undefined));
    } catch (e) {
      if ((e as Error).message === "EXPIRED" && session) {
        location.reload();
        return;
      }
      warn(
        (e as Error).message === "EXPIRED"
          ? "Session expired. Reload to start again."
          : "Connection interrupted. Retrying…",
      );
    }
  }
  useEffect(() => {
    void refresh(true);
    const id = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 4500);
    const visible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);
  useEffect(() => {
    if (!state) return;
    loaded(false);
    let active = true;
    const t = setTimeout(
      async () => {
        try {
          const q = search.trim();
          const [result, extra] = await Promise.all([
            api<Out<"search_restaurants">>(
              "search_restaurants",
              q ? { dish: q } : {},
            ),
            q ? api<Out<"search_restaurants">>("search_restaurants") : null,
          ]);
          if (!active) return;
          const matches =
            extra?.restaurants.filter((r) =>
              (r.name + " " + r.cuisine)
                .toLowerCase()
                .includes(q.toLowerCase()),
            ) || [];
          list([
            ...new Map(
              [...matches, ...result.restaurants].map((r) => [r.id, r]),
            ).values(),
          ]);
          loaded(true);
        } catch {
          if (active) say("Unable to load restaurants. Please refresh.");
        }
      },
      search ? 250 : 0,
    );
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [state?.profile.city, search]);
  useEffect(() => {
    if (panel) {
      dialog.current?.showModal();
      document.body.style.overflow = "hidden";
    } else {
      dialog.current?.close();
      document.body.style.overflow = "";
      preview(undefined);
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [panel]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => say(""), 4500);
      return () => clearTimeout(t);
    }
  }, [notice]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    lock(true);
    try {
      await fn();
    } catch (e) {
      say((e as Error).message);
      preview(undefined);
    } finally {
      await refresh();
      lock(false);
    }
  }
  const cart = state?.cart,
    total = cart?.total || 0,
    count = cart?.lines.reduce((n, l) => n + l.quantity, 0) || 0,
    city = state?.profile.city || "Bengaluru";
  const activeOrder = state?.orders.find(
    (o) => !["CANCELLED", "DELIVERED"].includes(o.status),
  );
  const choices = restaurants.filter(
    (r) =>
      (!cuisine || cuisine === r.cuisine) &&
      (!quick || r.match.eta_minutes <= 30) &&
      (!rating || r.rating >= 4) &&
      (!saved || liked.includes(r.id)),
  );
  if (sort !== "Recommended")
    choices.sort((a, b) =>
      sort === "Rating"
        ? b.rating - a.rating
        : sort === "Price"
          ? a.match.price - b.match.price
          : a.match.eta_minutes - b.match.eta_minutes,
    );
  const edit = (d: Dish, q: number) =>
    run(async () => {
      await api("add_to_cart", {
        dish_id: d.id,
        mode: q ? "set" : "remove",
        ...(q ? { quantity: q } : {}),
        expected_revision: cart?.revision,
        request_id: crypto.randomUUID(),
      });
      preview(undefined);
    });
  function controls(d: Dish) {
    if (!state?.username)
      return (
        <a className="add" href="/signin">
          Sign in
        </a>
      );
    const n = cart?.lines.find((l) => l.dish.id === d.id)?.quantity || 0;
    return n ? (
      <div className="step">
        <button
          aria-label={"Remove one " + d.name}
          disabled={busy}
          onClick={() => edit(d, n - 1)}
        >
          <Minus />
        </button>
        {n}
        <button
          aria-label={"Add one " + d.name}
          disabled={busy}
          onClick={() => edit(d, n + 1)}
        >
          <Plus />
        </button>
      </div>
    ) : (
      <button className="add" disabled={busy} onClick={() => edit(d, 1)}>
        Add <Plus />
      </button>
    );
  }
  const checkout = () =>
    run(async () => {
      if (!quote) {
        const q = await api<Out<"preview_order">>("preview_order", {
          expected_revision: cart!.revision,
        });
        preview({ ...q, revision: q.cart.revision });
        return;
      }
      const placed = await api<Out<"place_order">>("place_order", {
        confirmation_id: quote.confirmation_id,
      });
      if ("order" in placed) {
        preview(undefined);
        open("orders");
      } else preview({ ...placed, revision: quote.revision, second: true });
    });
  const reset = () => {
    filter("");
    fast(false);
    top(false);
    save(false);
    query("");
    orderBy("Recommended");
  };
  const go = (r: Kitchen) => {
    show(r);
    open("menu");
    fill([]);
    void run(async () => {
      const m = await api<Out<"get_menu">>("get_menu", { restaurant_id: r.id });
      fill(
        m.dishes.sort(
          (a, b) => Number(b.id === r.match.id) - Number(a.id === r.match.id),
        ),
      );
    });
  };
  const alert = (
    <div role="status" className="alert">
      {notice || offline}
      {offline && <button onClick={() => location.reload()}>Reload</button>}
    </div>
  );
  return (
    <>
      <header>
        <nav>
          <button
            className="brand"
            onClick={() => {
              reset();
              window.scrollTo(0, 0);
            }}
          >
            <span>
              <Utensils />
            </span>
            Twiggy
          </button>
          <button className="city" onClick={() => open("account")}>
            <MapPin />
            {city}
            <ChevronDown />
          </button>
          <label className="search">
            <Search />
            <input
              aria-label="Search restaurants or dishes"
              placeholder="Search for a dish or restaurant"
              value={search}
              onChange={(e) => {
                loaded(false);
                query(e.target.value);
              }}
            />
            {search && (
              <button onClick={() => query("")} aria-label="Clear search">
                <X />
              </button>
            )}
          </label>
          <button className="navlink" onClick={() => open("orders")}>
            <ReceiptText />
            Orders{activeOrder && <i />}
          </button>
          <button className="bag" onClick={() => open("cart")}>
            <ShoppingBag />
            Cart <b>{count}</b>
          </button>
          {!state?.username ? (
            <a className="sign" href="/signin">
              Sign in
            </a>
          ) : (
            <button
              className="avatar"
              aria-label="Account and preferences"
              onClick={() => open("account")}
            >
              <UserRound />
            </button>
          )}
        </nav>
      </header>
      <main>
        {activeOrder && (
          <button className="live" onClick={() => open("orders")}>
            <Bike /> {activeOrder.cart.restaurant_name} ·{" "}
            {status(activeOrder.status)} <ChevronRight />
          </button>
        )}
        {!search && (
          <>
            <section className="hero">
              <div>
                <small>TWIGGY × AI ASSISTANTS</small>
                <h1>
                  Cravings, <em>delivered.</em>
                </h1>
                <p>
                  Order here or ask ChatGPT and Claude.
                  <br />
                  One cart, wherever you start.
                </p>
                <button onClick={() => open("link")}>
                  <Link2 />
                  {state?.links.length
                    ? "Manage assistants"
                    : "Connect an assistant"}
                  <ArrowRight />
                </button>
              </div>
            </section>
            <section className="categories">
              <h2>What’s on your mind?</h2>
              <div>
                {Object.keys(pictures)
                  .filter((k) => restaurants.some((r) => r.cuisine === k))
                  .map((k) => (
                    <button
                      key={k}
                      className={cuisine === k ? "selected" : ""}
                      onClick={() => filter(cuisine === k ? "" : k)}
                    >
                      <img src={photo(k)} alt="" />
                      {k}
                    </button>
                  ))}
                <button
                  onClick={() => {
                    fast(!quick);
                  }}
                  className={quick ? "selected" : ""}
                >
                  <span>
                    <Clock3 />
                  </span>
                  Under 30 min
                </button>
                <button
                  onClick={() => save(!saved)}
                  className={saved ? "selected" : ""}
                >
                  <span>
                    <Heart />
                  </span>
                  Favourites
                </button>
              </div>
            </section>
          </>
        )}
        <section className="catalog">
          <div className="row">
            <h2>
              {search
                ? "Search results"
                : saved
                  ? "Your favourites"
                  : (cuisine || "Restaurants") + " in " + city}
            </h2>
            <button className="diet" onClick={() => open("account")}>
              <Leaf />
              {state?.username
                ? state.profile.diet +
                  " · " +
                  currency(state.profile.budget) +
                  " limit"
                : "Set preferences"}
            </button>
          </div>
          <div className="filters">
            <label>
              <SlidersHorizontal />
              <select
                aria-label="Sort restaurants"
                value={sort}
                onChange={(e) => orderBy(e.target.value)}
              >
                {["Recommended", "Fastest", "Rating", "Price"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <button
              className={rating ? "selected" : ""}
              onClick={() => top(!rating)}
            >
              Rating 4.0+
            </button>
            <button
              className={quick ? "selected" : ""}
              onClick={() => fast(!quick)}
            >
              30 min or less
            </button>
            {(quick || rating || search || cuisine || saved) && (
              <button onClick={reset}>Clear filters</button>
            )}
          </div>
          {!ready ? (
            <p>Finding open kitchens…</p>
          ) : !choices.length ? (
            <p>
              No matches for these preferences.{" "}
              <button onClick={reset}>Reset filters</button>
            </p>
          ) : (
            <div className="grid">
              {choices.map((r) => {
                const fav = liked.includes(r.id),
                  index = restaurants
                    .filter((x) => x.cuisine === r.cuisine)
                    .findIndex((x) => x.id === r.id);
                return (
                  <article key={r.id}>
                    <button className="card" onClick={() => go(r)}>
                      <div className="cover">
                        <img src={photo(r.cuisine, index)} alt="" />
                        <span>
                          <Clock3 />
                          {r.match.eta_minutes} min
                        </span>
                      </div>
                      <div className="row">
                        <h3>{r.name}</h3>
                        <b className="rating">
                          {r.rating.toFixed(1)} <Star />
                        </b>
                      </div>
                      <p>
                        {r.cuisine} · {currency(r.match.price)} for{" "}
                        {r.match.name}
                      </p>
                    </button>
                    <button
                      className="heart"
                      aria-label={"Favourite " + r.name}
                      aria-pressed={fav}
                      onClick={() => {
                        const next = fav
                          ? liked.filter((id) => id !== r.id)
                          : [...liked, r.id];
                        like(next);
                        localStorage["twiggy:" + session] =
                          JSON.stringify(next);
                      }}
                    >
                      <Heart fill={fav ? "#ed5826" : "none"} />
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
        <footer>
          Simulated delivery · Illustrative photos · No real payments{" "}
          <a href="/connect">MCP setup</a>
        </footer>
      </main>
      {!panel && (notice || offline) && alert}
      <dialog
        ref={dialog}
        onCancel={() => open("")}
        onClick={(e) => {
          if (e.target === dialog.current) open("");
        }}
      >
        <div className="sheet" key={panel}>
          <div className="title">
            <h2>
              {
                {
                  cart: "Your cart",
                  orders: "Your orders",
                  account: "Delivery profile",
                  menu: menu?.name,
                  link: "Connect an assistant",
                  "": "",
                }[panel]
              }
            </h2>
            <button aria-label="Close" onClick={() => open("")}>
              <X />
            </button>
          </div>
          {(notice || offline) && alert}
          {panel === "menu" && menu && (
            <>
              <img className="banner" src={photo(menu.cuisine)} alt="" />
              <p>
                {menu.cuisine} · ★ {menu.rating} · {city}
              </p>
              <p>
                Filtered by your diet, allergens and budget. Check cross-contact
                with the restaurant.
              </p>
              {busy && !items.length && "Loading menu…"}
              {items.map((d) => (
                <div key={d.id} className="line">
                  <div>
                    <small>
                      {d.veg_type}{" "}
                      {d.spice_level >= 3 && (
                        <>
                          <Flame /> {d.spice_level}/5
                        </>
                      )}
                    </small>
                    <h3>{d.name}</h3>
                    {currency(d.price)} · {d.eta_minutes} min
                    <p>
                      {d.allergens.length
                        ? "Contains " + d.allergens.join(", ")
                        : "No allergens listed"}
                    </p>
                  </div>
                  {controls(d)}
                </div>
              ))}
              {count > 0 && (
                <button className="primary sticky" onClick={() => open("cart")}>
                  View cart · {count} <span>{currency(total)} →</span>
                </button>
              )}
            </>
          )}
          {panel === "cart" &&
            (!count ? (
              <>
                <h3>Your cart is empty</h3>
                <p>Choose a restaurant or ask a linked assistant.</p>
                <button className="primary" onClick={() => open("")}>
                  Browse restaurants
                </button>
              </>
            ) : (
              <>
                <h3>{cart?.restaurant_name}</h3>
                {cart?.lines.map(({ dish, quantity }) => (
                  <div className="line" key={dish.id}>
                    <div>
                      <h3>{dish.name}</h3>
                      {quantity} × {currency(dish.price)}
                    </div>
                    {controls(dish)}
                  </div>
                ))}
                <p>
                  Deliver to {city} · {cart?.eta_minutes} min
                </p>
                <h2>Total {currency(total)}</h2>
                <p>Simulated order. No charge or actual delivery.</p>
                {quote && (
                  <p className="review">
                    {quote.second
                      ? "Above ₹2,000. Confirm again to place this order."
                      : "Check your items and total. This preview expires in five minutes."}
                  </p>
                )}
                <button
                  disabled={busy || !!offline}
                  className="primary"
                  onClick={checkout}
                >
                  {quote
                    ? quote.second
                      ? "Confirm again"
                      : "Place order"
                    : "Review order"}{" "}
                  · {currency(total)} <ArrowRight />
                </button>
              </>
            ))}
          {panel === "orders" && (
            <>
              <p>Recent orders · Refreshes automatically</p>
              {!state?.orders.length && (
                <>
                  <h3>No orders yet</h3>
                  <p>
                    Sign into the same Twiggy account in your assistant to see
                    orders here.
                  </p>
                  <button className="primary" onClick={() => open("link")}>
                    Connect an assistant
                  </button>
                </>
              )}
              {state?.orders.map((o) => (
                <section className="receipt" key={o.order_id}>
                  <div className="row">
                    <small>
                      {o.source === "MCP" ? "AI assistant · MCP" : "Twiggy web"}
                    </small>
                    <strong>{status(o.status)}</strong>
                  </div>
                  <h3>{o.cart.restaurant_name}</h3>
                  {o.cart.lines.map((l) => (
                    <p key={l.dish.id}>
                      {l.quantity} × {l.dish.name}
                    </p>
                  ))}
                  <b>{currency(o.cart.total)}</b> ·{" "}
                  {new Date(o.placed_at).toLocaleString()}
                  <p className="id">{o.order_id}</p>
                  {o.status !== "CANCELLED" && (
                    <div className="progress">
                      {steps.map((s, i) => (
                        <span
                          className={i <= steps.indexOf(o.status) ? "done" : ""}
                          key={s}
                        />
                      ))}
                    </div>
                  )}
                  {steps.slice(0, 2).includes(o.status) && (
                    <button
                      className="cancel"
                      disabled={busy}
                      onClick={() => {
                        if (confirm("Cancel this order?"))
                          void run(async () => {
                            await api("cancel_order", { order_id: o.order_id });
                          });
                      }}
                    >
                      Cancel order
                    </button>
                  )}
                </section>
              ))}
            </>
          )}
          {panel === "account" &&
            (state?.username ? (
              <>
                <h3>
                  {state.username} · {city}
                </h3>
                <p>{state.profile.address}</p>
                <p>
                  {state.profile.diet} · {currency(state.profile.budget)} limit
                </p>
                <p>
                  Excluded allergens:{" "}
                  {state.profile.allergens.join(", ") || "None"}
                </p>
                <a href="/preferences">Edit delivery preferences</a>
                <button className="primary" onClick={() => open("link")}>
                  <Link2 /> Assistants ({state.links.length})
                </button>
                <form action="/signout" method="post">
                  <button>Sign out</button>
                </form>
              </>
            ) : (
              <>
                <h3>Sign in to Twiggy</h3>
                <p>
                  Choose your delivery city, diet, allergies and budget. Use one
                  account on the web and in your assistant.
                </p>
                <a className="primary" href="/signin">
                  Sign in
                </a>
                <a href="/signup">Create account</a>
              </>
            ))}
          {panel === "link" && (
            <>
              <h3>One cart for {city}</h3>
              {state?.links.map((h) => (
                <p key={h}>✓ Authorized · {h}</p>
              ))}
              <p>
                In ChatGPT or Claude, add a custom MCP connector with OAuth.
                Already connected before the storefront launched? Reconnect once
                with your account.
              </p>
              <code>{location.origin}/mcp</code>
              <button
                className="primary"
                onClick={() =>
                  navigator.clipboard
                    .writeText(location.origin + "/mcp")
                    .then(() => say("Copied connector URL"))
                    .catch(() => say("Select the URL to copy it"))
                }
              >
                Copy connector URL
              </button>
              <h3>Use the same Twiggy account</h3>
              <p>
                Sign in and approve access in each assistant. Return to Orders
                to follow deliveries. You can connect across devices.
              </p>
              {state?.username && (
                <p>
                  <a href="/personal-token">
                    Personal token for other MCP clients
                  </a>
                </p>
              )}
              {!state?.username ? (
                <a className="primary" href="/signup">
                  Create account
                </a>
              ) : (
                !!state.links.length && (
                  <form
                    method="post"
                    action="/revoke"
                    onSubmit={(e) => {
                      if (!confirm("Revoke all assistant connections?"))
                        e.preventDefault();
                    }}
                  >
                    <button className="cancel">
                      Revoke all assistant access
                    </button>
                  </form>
                )
              )}
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

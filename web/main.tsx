import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp,
  ArrowUpRight,
  MapPin,
  ChevronDown,
  ShoppingBag,
  UserRound,
  Sparkles,
  Leaf,
  Flame,
  Clock3,
  Plus,
  Minus,
  X,
  Check,
  LoaderCircle,
  Settings2,
  ShieldCheck,
  Utensils,
  ReceiptText,
} from "lucide-react";
import type { z } from "zod";
import type { outputs } from "../contracts";
import { Bag, Genie } from "./art";
import "@fontsource-variable/dm-sans";
import "@fontsource/fraunces/latin-600.css";
import "@fontsource/fraunces/latin-600-italic.css";
import "./style.css";
type Cart = z.infer<typeof outputs.view_cart>;
type Choice = z.infer<typeof outputs.search_restaurants>["restaurants"][number];
type Order = z.infer<typeof outputs.track_order>;
type Profile = {
  city: string;
  diet: string;
  budget: number;
  allergens: string[];
};
type Message = {
  text: string;
  reply: string;
  calls: {
    name: string;
    call_id: string;
    duration_ms?: number;
    code?: string;
  }[];
  options?: Choice[];
  quantity?: number;
};
type Preview = {
  ref: string;
  second: boolean;
  expires: string;
  destination: string;
  revision: number;
};
const demo: Profile = {
  city: "Bengaluru",
  diet: "veg",
  budget: 500,
  allergens: ["peanut"],
};
const prompts = [
  {
    icon: Flame,
    title: "Something spicy",
    text: "Order something spicy under ₹300 in 30 minutes, no peanuts",
  },
  {
    icon: Leaf,
    title: "Light & vegetarian",
    text: "Show me mild vegetarian dishes under ₹250",
  },
  { icon: Clock3, title: "Quick bites", text: "Find me a meal in 25 minutes" },
];
async function api(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
  token?: string,
) {
  const r = await fetch("/api/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error("Request failed");
  if (r.status !== 204) return r.json();
}
async function session(profile: Profile) {
  const { token } = await api("eval/token", profile);
  await api("browser", {}, "POST", token);
}
function App() {
  const [profile, setProfile] = useState<Profile>(demo),
    [cart, setCart] = useState<Cart>(),
    [preview, setPreview] = useState<Preview>(),
    [order, setOrder] = useState<Order>();
  const [feed, setFeed] = useState<Message[]>([]),
    [text, setText] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [sheet, setSheet] = useState(false),
    [online, setOnline] = useState(true);
  const dialog = useRef<HTMLDialogElement>(null),
    box = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const total = cart?.total ?? 0;
  const count = cart?.lines.reduce((s, l) => s + l.quantity, 0) ?? 0;
  function update(next: Cart) {
    setCart((old) => (old && old.revision > next.revision ? old : next));
    setPreview((p) => (p && p.revision < next.revision ? undefined : p));
  }
  async function sync() {
    try {
      const data = await api("cart");
      update(data.data);
      setOnline(true);
    } catch {
      setOnline(false);
      setPreview(undefined);
    }
  }
  useEffect(() => {
    async function init() {
      const r = await fetch("/api/profile");
      if (r.status === 401) await session(demo);
      else if (r.ok) setProfile(await r.json());
      else throw Error();
      const { history } = await api("chat");
      setFeed(history);
      await sync();
      setOrder((await api("current-order")).order ?? undefined);
    }
    init().catch(() => setError("Unable to connect. Refresh to retry."));
  }, []);
  useEffect(() => {
    if (busy || !cart) return;
    const timer = setInterval(sync, 4000);
    return () => clearInterval(timer);
  }, [busy, cart?.revision]);
  useEffect(() => {
    if (!preview) return;
    const timer = setTimeout(
      () => setPreview(undefined),
      Math.max(0, Date.parse(preview.expires) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [preview]);
  useEffect(() => {
    if (!order || ["DELIVERED", "CANCELLED"].includes(order.status)) return;
    const stream = new EventSource("/api/orders/" + order.order_id + "/events");
    stream.onmessage = (e) => {
      const next = JSON.parse(e.data);
      setOrder((old) =>
        old &&
        old.order_id === next.order_id &&
        Date.parse(next.updated_at) >= Date.parse(old.updated_at)
          ? { ...old, ...next }
          : old,
      );
    };
    stream.onerror = () => {
      void api("orders/" + order.order_id)
        .then((r) =>
          setOrder((old) => (old?.order_id === r.data.order_id ? r.data : old)),
        )
        .catch(() => setOnline(false));
    };
    return () => stream.close();
  }, [order?.order_id, order?.status]);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [feed, preview, order?.status]);
  async function send(value: string, label = value) {
    if (!cart || !online || busy || !value.trim()) return;
    setBusy(true);
    setSheet(false);
    setError("");
    setText("");
    setPreview(undefined);
    const turn: Message = { text: label, reply: "", calls: [] };
    setFeed((f) => [...f, turn]);
    const abort = new AbortController();
    controller.current = abort;
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abort.signal,
        body: JSON.stringify({
          turn_id: crypto.randomUUID(),
          text: value,
          preview_ref: preview?.ref,
        }),
      });
      if (!response.ok) throw Error();
      const reader = response
        .body!.pipeThrough(new TextDecoderStream())
        .getReader();
      let buffer = "",
        done = false,
        quote: Preview | undefined;
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        buffer += part.value;
        const events = buffer.split("\n\n");
        buffer = events.pop()!;
        for (const frame of events) {
          const event = JSON.parse(frame.slice(6));
          switch (event.event) {
            case "cart":
              update(event.cart);
              break;
            case "model_call":
              turn.calls = [
                ...turn.calls,
                {
                  ...event,
                  call_id: "model-" + event.sequence,
                  name: "Model → " + event.name,
                },
              ];
              break;
            case "tool_start":
              turn.calls = [...turn.calls, event];
              break;
            case "tool_end":
              turn.calls = turn.calls.map((c) =>
                c.call_id === event.call_id ? event : c,
              );
              break;
            case "choices":
              turn.options = event.options;
              turn.quantity = event.quantity;
              break;
            case "text_delta":
              turn.reply += event.delta;
              break;
            case "preview":
              quote = event;
              break;
            case "order":
              setOrder(event.order);
              break;
            case "error":
              turn.reply = event.message;
              done = true;
              break;
            case "done":
              done = true;
              setPreview(quote);
              break;
          }
          setFeed((f) => [...f.slice(0, -1), { ...turn }]);
        }
      }
      if (!done) throw Error();
    } catch {
      setError(
        "Chat interrupted. Check your cart and order status before retrying.",
      );
    } finally {
      await sync();
      setBusy(false);
      controller.current = null;
    }
  }
  const ready = !!cart && online && !busy;
  return (
    <>
      <header>
        <div className="brand">
          <span className="logo">
            <Utensils size={21} />
          </span>
          Twiggy <i /> <span>Genie</span>
        </div>
        <div className="row">
          <button
            className="location"
            onClick={() => dialog.current?.showModal()}
          >
            <MapPin size={17} />
            {profile.city}
            <ChevronDown size={15} />
          </button>
          <button
            aria-label="Profile settings"
            className="avatar"
            onClick={() => dialog.current?.showModal()}
          >
            <UserRound size={20} />
          </button>
        </div>
      </header>
      <main>
        <section className="chat">
          <div className="toolbar">
            <b>
              <Sparkles size={17} /> Genie chat
            </b>
            <button
              disabled={busy}
              onClick={async () => {
                try {
                  await api("chat/reset", {});
                } catch {
                  setError("Could not reset conversation.");
                  return;
                }
                setFeed([]);
                setPreview(undefined);
                setError("");
                setText("");
                input.current?.focus();
              }}
            >
              <Plus size={16} /> New chat
            </button>
          </div>
          <div className="scroll" ref={box}>
            {!feed.length ? (
              <div className="welcome">
                <Genie />
                <h1>
                  What are you <em>craving?</em>
                </h1>
                <p>
                  Tell me your mood, budget or delivery time. I’ll find a match.
                </p>
                <div className="prompts">
                  {prompts.map(({ icon: Icon, title, text }) => (
                    <button
                      key={title}
                      disabled={!ready}
                      onClick={() => send(text)}
                    >
                      <span>
                        <Icon size={21} />
                      </span>
                      <ArrowUpRight size={16} />
                      <strong>{title}</strong>
                      <small>{text}</small>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="history">
                {feed.map((m, i) => (
                  <article key={i}>
                    <div className="user">{m.text}</div>
                    <b className="bot">
                      <Sparkles size={16} /> Genie
                    </b>
                    <div className="trace">
                      {m.calls.map((c) => (
                        <span key={c.call_id}>
                          {c.duration_ms === undefined ? (
                            <LoaderCircle size={13} />
                          ) : c.code ? (
                            <X size={13} />
                          ) : (
                            <Check size={13} />
                          )}
                          {c.name}{" "}
                          {c.code ||
                            (c.duration_ms !== undefined
                              ? c.duration_ms + "ms"
                              : "")}
                        </span>
                      ))}
                    </div>
                    <p aria-live={busy ? "off" : "polite"}>
                      {m.reply || (busy ? "Looking into that…" : "")}
                    </p>
                    {m.options?.map((r, j) => (
                      <button
                        className="choice"
                        key={r.id}
                        disabled={!ready || i !== feed.length - 1}
                        onClick={() =>
                          send("add " + (j + 1), "Add " + r.match.name)
                        }
                      >
                        <div>
                          <strong>
                            {r.match.name} × {m.quantity}
                          </strong>
                          <small>
                            {r.name} · {r.match.eta_minutes} min · Spice{" "}
                            {r.match.spice_level}/5
                          </small>
                          <small>
                            {r.match.veg_type} ·{" "}
                            {r.match.allergens.join(", ") ||
                              "No listed allergens"}
                          </small>
                        </div>
                        ₹{r.match.price * (m.quantity ?? 1)} <Plus size={16} />
                      </button>
                    ))}
                  </article>
                ))}
                {preview && cart?.revision === preview.revision && (
                  <div className="approval">
                    <small>
                      {preview.destination} · Valid until{" "}
                      {new Date(preview.expires).toLocaleTimeString()}
                    </small>
                    <button
                      className="primary"
                      disabled={!ready}
                      onClick={() => send("yes")}
                    >
                      {preview.second ? "Confirm again" : "Yes, place order"} ·
                      ₹{total}
                    </button>
                    <button disabled={!ready} onClick={() => send("no")}>
                      Decline
                    </button>
                  </div>
                )}
              </div>
            )}
            {order && (
              <div className="tracking" role="status">
                <ReceiptText size={18} /> #{order.order_id.slice(0, 8)} ·{" "}
                {order.status.replaceAll("_", " ")} · ₹{order.cart.total}
                {["PLACED", "ACCEPTED"].includes(order.status) && (
                  <button
                    disabled={!ready}
                    onClick={() => send("cancel my order")}
                  >
                    Cancel order
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="composer">
            {(error || !online) && (
              <p role="alert">{!online ? "Offline. Reconnecting…" : error}</p>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(text);
              }}
            >
              <input
                ref={input}
                aria-label="Message Genie"
                maxLength={600}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Ask Genie for anything delicious…"
              />
              {busy ? (
                <button
                  type="button"
                  onClick={() => controller.current?.abort()}
                  aria-label="Stop"
                >
                  <X />
                </button>
              ) : (
                <button disabled={!ready || !text.trim()} aria-label="Send">
                  <ArrowUp />
                </button>
              )}
            </form>
            <small>
              <ShieldCheck size={15} /> You’ll always review your cart before
              ordering.
            </small>
          </div>
        </section>
        <button className="mobile primary" onClick={() => setSheet(true)}>
          <ShoppingBag size={19} />
          Your cart ({count}) · ₹{total}
        </button>
        {sheet && (
          <button
            className="overlay"
            aria-label="Close cart"
            onClick={() => setSheet(false)}
          />
        )}
        <aside className={sheet ? "open" : ""}>
          <div className="asideTitle">
            <ShoppingBag size={21} />
            <strong>Your cart</strong>
            <span>{count}</span>
            <button onClick={() => setSheet(false)} aria-label="Hide cart">
              <X />
            </button>
          </div>
          <div className="items">
            {cart?.restaurant_name && (
              <strong style={{ marginTop: 20 }}>{cart.restaurant_name}</strong>
            )}
            {count ? (
              cart!.lines.map(({ dish: d, quantity: q }) => (
                <div className="item" key={d.id}>
                  <strong>{d.name}</strong>
                  <small>
                    {d.veg_type} · Spice {d.spice_level}/5 ·{" "}
                    {d.allergens.join(", ") || "No listed allergens"}
                  </small>
                  <div className="row">
                    <button
                      aria-label={"Decrease " + d.name}
                      disabled={!ready}
                      onClick={() =>
                        send(
                          q === 1
                            ? "remove " + d.id
                            : "set " + (q - 1) + " " + d.id,
                          q === 1 ? "Remove " + d.name : "One less " + d.name,
                        )
                      }
                    >
                      <Minus size={14} />
                    </button>
                    {q}
                    <button
                      aria-label={"Increase " + d.name}
                      disabled={!ready}
                      onClick={() =>
                        send(
                          "set " + (q + 1) + " " + d.id,
                          "One more " + d.name,
                        )
                      }
                    >
                      <Plus size={14} />
                    </button>
                    <b>₹{d.price * q}</b>
                  </div>
                </div>
              ))
            ) : (
              <div className="empty">
                <Bag />
                <strong>Your cart is empty</strong>
                <p>
                  Ask Genie to find a meal, and your picks will show up here.
                </p>
              </div>
            )}
          </div>
          {count > 0 && (
            <div className="bill">
              <small>Estimated delivery · {cart!.eta_minutes} min</small>
              <h3>
                Total <span>₹{total}</span>
              </h3>
              {cart!.blocking_reasons.join(", ")}
              <button
                className="primary"
                disabled={!ready || !!cart!.blocking_reasons.length}
                onClick={() => send("review cart")}
              >
                Review cart
              </button>
            </div>
          )}
          <div className="prefs">
            <div className="row">
              <strong>Food preferences</strong>
              <button
                aria-label="Edit preferences"
                onClick={() => dialog.current?.showModal()}
              >
                <Settings2 size={17} />
              </button>
            </div>
            <div className="tags">
              <span>
                <Leaf size={14} />
                {profile.diet === "veg" ? "Vegetarian" : profile.diet}
              </span>
              {profile.allergens.map((a) => (
                <span key={a}>No {a.replace("_", " ")}</span>
              ))}
              <span>₹{profile.budget} limit</span>
            </div>
          </div>
        </aside>
      </main>
      <dialog ref={dialog}>
        <form
          key={JSON.stringify(profile)}
          onSubmit={async (e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            try {
              const p = await api(
                "profile",
                {
                  city: data.get("city"),
                  budget: Number(data.get("budget")),
                  diet: data.get("diet"),
                  allergens: data.getAll("allergens"),
                },
                "PATCH",
              );
              setProfile(p);
              setPreview(undefined);
              await sync();
              dialog.current?.close();
            } catch {
              setError("Could not save settings.");
            }
          }}
        >
          <div className="row">
            <strong>Delivery preferences</strong>
            <button
              type="button"
              aria-label="Close"
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
          </div>
          <label>
            City · estimated from centre
            <select name="city" defaultValue={profile.city}>
              {[
                "Bengaluru",
                "Mumbai",
                "Delhi",
                "Chennai",
                "Hyderabad",
                "Pune",
              ].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Diet
            <select name="diet" defaultValue={profile.diet}>
              {["veg", "jain", "eggetarian", "nonveg"].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label>
            Budget (₹)
            <input
              type="number"
              name="budget"
              min={1}
              required
              defaultValue={profile.budget}
            />
          </label>
          <fieldset>
            <legend>Exclude allergens</legend>
            {[
              "peanut",
              "tree_nut",
              "egg",
              "dairy",
              "gluten",
              "soy",
              "shellfish",
            ].map((a) => (
              <label key={a}>
                <input
                  name="allergens"
                  type="checkbox"
                  value={a}
                  defaultChecked={profile.allergens.includes(a)}
                />
                {a.replace("_", " ")}
              </label>
            ))}
          </fieldset>
          <small>
            Demo profile · Simulated delivery only. Menu labels can’t guarantee
            absence of cross-contact.
          </small>
          <button className="primary" disabled={busy}>
            Save preferences
          </button>
        </form>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

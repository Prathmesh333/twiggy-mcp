import type { Express } from "express";
import type pg from "pg";
import { routes, type Tool, Problem } from "./contracts.js";
import { run } from "./commerce.js";
export function rest(app: Express, db: pg.Pool) {
  for (const name of Object.keys(routes) as Tool[]) {
    const read = [
      "search_restaurants",
      "get_menu",
      "view_cart",
      "track_order",
    ].includes(name);
    app[read ? "get" : "post"]("/api/" + routes[name], async (req, res) => {
      const body = read ? { ...req.query } : (req.body ?? {});
      if (read)
        for (const [key, v] of Object.entries(body)) {
          if (key === "exclude") body[key] = Array.isArray(v) ? v : [v];
          else if (
            typeof v === "string" &&
            ["veg", "include_usual"].includes(key) &&
            ["true", "false"].includes(v)
          )
            body[key] = v === "true";
          else if (
            typeof v === "string" &&
            /^[0-9]+(\.[0-9]+)?$/.test(v) &&
            !["name", "dish", "cuisine"].includes(key)
          )
            body[key] = Number(v);
        }
      if (Object.keys(req.params).some((k) => k in body))
        throw new Problem("INVALID_INPUT", 400);
      const data = await run(db, res.locals.owner, name, {
        ...body,
        ...req.params,
      });
      res.json({ ok: true, data });
    });
  }
}

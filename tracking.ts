import type { Express } from "express";
import type pg from "pg";
import { z } from "zod";
import { setTimeout as pause } from "node:timers/promises";
import { Problem } from "./contracts.js";
import { run } from "./commerce.js";

export function tracking(app: Express, db: pg.Pool) {
  app.get("/api/current-order", async (_, res) => {
    const { owner } = res.locals;
    const latest = await db.query(
      "select id from orders where owner=$1 order by placed_at desc limit 1",
      [owner],
    );
    const id = latest.rows[0]?.id;
    res.json({
      order: id ? await run(db, owner, "track_order", { order_id: id }) : null,
    });
  });
  app.get("/api/orders/:id/events", async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { owner, digest } = res.locals;
    const permitted = await db.query(
      "select id from orders where owner=$1 and id=$2",
      [owner, id],
    );
    if (!permitted.rowCount) throw new Problem("NOT_FOUND", 404);
    res.set({ "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
    res.flushHeaders();
    let last = Number(req.headers["last-event-id"] ?? 0);
    if (!Number.isSafeInteger(last) || last < 0) last = 0;
    for (let poll = 0; poll < 120 && !res.destroyed; poll++) {
      const { rows } = await db.query(
        `select e.status, e.at from events e
 join orders o on o.id=e.order_id join sessions s on s.owner=o.owner
 where o.id=$1 and o.owner=$2 and s.digest=$3 and s.expires>now()
 order by e.at`,
        [id, owner, digest],
      );
      if (!rows.length) break;
      for (; last < rows.length; last++) {
        const { status, at } = rows[last];
        res.write(
          "id: " +
            (last + 1) +
            "\ndata: " +
            JSON.stringify({ order_id: id, status, updated_at: at }) +
            "\n\n",
        );
      }
      if (["CANCELLED", "DELIVERED"].includes(rows.at(-1).status)) break;
      if (poll % 10 === 0) res.write(": heartbeat\n\n");
      await pause(1000);
    }
    res.end();
  });
}

import type pg from "pg";
import { tx } from "./db.js";
import { Problem, type Tool } from "./contracts.js";
import { executeTool } from "./engine.js";
export { intersect, policy } from "./engine.js";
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
  return tx(db, async (c) =>
    executeTool(
      {
        user: (
          await c.query("select * from users where id=$1 for update", [owner])
        ).rows[0],
        order: (id, cancel) => readOrder(c, owner, id, cancel),
        async operation(key, args) {
          return (
            await c.query(
              "select *, payload=$3::jsonb as same from operations where owner=$1 and key=$2",
              [owner, key, args],
            )
          ).rows[0];
        },
        async record(key, args, cart) {
          await c.query("insert into operations values($1,$2,$3,$4)", [
            owner,
            key,
            args,
            cart,
          ]);
        },
        async kitchens(city, ids) {
          return (
            await c.query(
              "select data from restaurants where city=$1 or id in(select restaurant_id from dishes where id=any($2)) order by id for share",
              [city, ids],
            )
          ).rows.map((r) => r.data);
        },
        async menu(ids, restaurants) {
          return (
            await c.query(
              "select data from dishes where id=any($1) or restaurant_id=any($2) order by id for share",
              [ids, restaurants],
            )
          ).rows.map((r) => r.data);
        },
        async last() {
          return (
            await c.query(
              "select snapshot from orders where owner=$1 and status='DELIVERED' order by placed_at desc limit 1",
              [owner],
            )
          ).rows[0];
        },
        async save(value) {
          await c.query(
            "update users set basket=$1,revision=revision+1,pending=null where id=$2",
            [value, owner],
          );
        },
        async now() {
          return (
            await c.query("select clock_timestamp() as t")
          ).rows[0].t.getTime();
        },
        async preview(value) {
          await c.query("update users set pending=$1 where id=$2", [
            value,
            owner,
          ]);
        },
        async create(hash, snapshot) {
          const id = (
            await c.query(
              "insert into orders(owner,digest,snapshot) values($1,$2,$3) returning id",
              [owner, hash, snapshot],
            )
          ).rows[0].id;
          await transition(c, id, "PLACED");
          return readOrder(c, owner, id);
        },
      },
      name,
      raw,
    ),
  );
}

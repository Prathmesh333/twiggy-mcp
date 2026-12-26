import pg from "pg";
import { digest, restaurant, dish } from "./domain.js";
export * from "./domain.js";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { z } from "zod";
export function pool() {
  if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL");
  return new pg.Pool({ connectionString: process.env.DATABASE_URL });
}
export async function tx<T>(db: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>) {
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export async function migrate(db: pg.Pool) {
  const sql = await readFile("schema.sql", "utf8");
  await tx(db, async (c) => {
    await c.query("select pg_advisory_xact_lock(789123)");
    await c.query(sql);
  });
}
export async function catalogue() {
  const file = await readFile(process.env.DATASET_PATH || "twiggy-v1.zip");
  if (
    digest(file) !==
    "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f"
  )
    throw Error("Unexpected dataset");
  const zip = unzipSync(file);
  const load = (name: string) =>
    JSON.parse(
      Buffer.from(zip["twiggy_genie_v1/" + name + ".json"]).toString(),
    );
  const rs = z.array(restaurant).length(120).parse(load("restaurants"));
  const ds = z.array(dish).length(3000).parse(load("dishes"));
  if (rs.some((r) => ds.filter((d) => d.restaurant_id === r.id).length !== 25))
    throw Error("Invalid menu");
  return { rs, ds };
}
export async function seed(db: pg.Pool) {
  const { rs, ds } = await catalogue();
  await tx(db, async (c) => {
    await c.query(
      "insert into restaurants select x->>'id',x->>'city',x from jsonb_array_elements($1) x on conflict(id) do update set city=excluded.city,data=excluded.data",
      [JSON.stringify(rs)],
    );
    await c.query(
      "insert into dishes select x->>'id',x->>'restaurant_id',x from jsonb_array_elements($1) x on conflict(id) do update set restaurant_id=excluded.restaurant_id,data=excluded.data",
      [JSON.stringify(ds)],
    );
  });
}

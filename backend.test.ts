import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import Embedded from "embedded-postgres";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { app } from "./app.js";
import { pool, secret, migrate, seed } from "./db.js";
const password = secret(),
  port = 24000 + Math.floor(Math.random() * 10000);
const pg = new Embedded({
  databaseDir: mkdtempSync(join(tmpdir(), "twiggy-")),
  port,
  password,
  persistent: false,
  onLog: () => {},
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
});
process.env.DATABASE_URL = `postgres://postgres:${password}@127.0.0.1:${port}/postgres`;
const db = pool();
const server = app(db).listen(0, "127.0.0.1");
let url: string;
before(async () => {
  await pg.initialise();
  await pg.start();
  const addr = server.address();
  assert(addr && typeof addr !== "string");
  url = "http://127.0.0.1:" + addr.port;
  for (let i = 0; i < 2; i++) {
    await migrate(db);
    await seed(db);
  }
});
after(async () => {
  server.close();
  await db.end();
  await pg.stop();
});
async function api(
  path: string,
  token = "",
  body?: unknown,
  method = body ? "POST" : "GET",
) {
  const response = await fetch(url + "/api/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
  });
  return {
    status: response.status,
    ...(response.status === 204 ? {} : ((await response.json()) as any)),
  };
}
const fixture = {
  diet: "veg",
  city: "Bengaluru",
  budget: 500,
  allergens: ["peanuts"],
};
const mint = async (p = {}) =>
  (await api("eval/token", "", { ...fixture, ...p })).token as string;
test("repeatable seed, isolated identities and normalized profile", async () => {
  assert.equal(
    (await db.query("select count(*) from dishes")).rows[0].count,
    "3000",
  );
  const a = await mint(),
    b = await mint();
  assert.notEqual(a, b);
  assert.deepEqual((await api("profile", a)).allergens, ["peanut"]);
  await api("profile", a, { budget: 99 }, "PATCH");
  assert.equal((await api("profile", b)).budget, 500);
  assert.equal((await api("profile")).status, 401);
  assert.equal(
    (await api("eval/token", "", { ...fixture, allergens: ["unknown"] }))
      .status,
    400,
  );
});
test("signup login and revocation", async () => {
  const creds = { email: "demo@example.org", password: secret() };
  const a = await api("auth/signup", "", {
    ...creds,
    profile: { ...fixture, address: "Test", lat: 13, lng: 77.5 },
  });
  assert.ok(a.token);
  assert.equal(
    (await api("auth/login", "", { ...creds, password: secret() })).status,
    401,
  );
  const { token } = await api("auth/login", "", creds);
  assert.equal((await api("profile", token)).address, "Test");
  await api("auth/logout", token, {});
  assert.equal((await api("profile", token)).status, 401);
});

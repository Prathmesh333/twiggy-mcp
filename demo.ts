import Embedded from "embedded-postgres";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { app } from "./app.js";
import { pool, secret, migrate, seed } from "./db.js";
import { tick } from "./commerce.js";

const databaseDir = await mkdtemp(join(tmpdir(), "twiggy-demo-"));
const password = secret();
const port = 35000 + Math.floor(Math.random() * 10000);
const pg = new Embedded({
  databaseDir,
  password,
  port,
  persistent: true,
  onLog: () => {},
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
});
process.env.DATABASE_URL = `postgres://postgres:${password}@127.0.0.1:${port}/postgres`;
const db = pool();
let running = false;
try {
  await pg.initialise();
  await pg.start();
  running = true;
  await migrate(db);
  await seed(db);
  const server = app(db).listen(Number(process.env.PORT ?? 4178), "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address && typeof address !== "string")
    console.log("Genie ready at http://127.0.0.1:" + address.port);
  const timer = setInterval(
    () => void tick(db).catch(() => console.error("Simulator unavailable")),
    1000,
  );
  await new Promise<void>((resolve) => {
    process.once("SIGINT", () => resolve());
    process.once("SIGTERM", () => resolve());
  });
  clearInterval(timer);
  server.close();
  server.closeAllConnections();
} finally {
  await db.end();
  if (running) await pg.stop();
  if (databaseDir.startsWith(join(tmpdir(), "twiggy-demo-")))
    await rm(databaseDir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });
}

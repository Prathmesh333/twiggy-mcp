import { app } from "./app.js";
import { pool } from "./db.js";
const db = pool();
const server = app(db).listen(
  Number(process.env.PORT ?? 3000),
  process.env.HOST ?? "127.0.0.1",
);
process.on("SIGTERM", () => server.close(() => void db.end()));
import { tick } from "./commerce.js";
let running = false;
setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await tick(db);
  } catch {
    console.error("Simulator tick failed");
  } finally {
    running = false;
  }
}, 1000).unref();

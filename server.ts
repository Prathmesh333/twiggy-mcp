import { app } from "./app.js";
import { pool } from "./db.js";
const db = pool();
const server = app(db).listen(
  Number(process.env.PORT ?? 3000),
  process.env.HOST ?? "127.0.0.1",
);
process.on("SIGTERM", () => server.close(() => void db.end()));

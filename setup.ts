import { pool, migrate, seed } from "./db.js";
const db = pool();
try {
  await (process.argv[2] === "seed" ? seed : migrate)(db);
} finally {
  await db.end();
}

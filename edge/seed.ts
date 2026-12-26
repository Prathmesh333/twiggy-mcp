import { catalogue } from "../db.js";
import { writeFile } from "node:fs/promises";
await writeFile(
  new URL("./catalogue.json", import.meta.url),
  JSON.stringify(await catalogue()),
);

// Bring your own llama.cpp binary. No network access or downloads here.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const root = process.env.LOCALAPPDATA
  ? join(process.env.LOCALAPPDATA, "TwiggyGenie")
  : ".";
const binary =
  process.env.LLAMA_SERVER ??
  (process.platform === "win32"
    ? join(root, "runtime", "llama-server.exe")
    : "llama-server");
const model = process.env.QWEN_PATH ?? join(root, "local.gguf");
const expected =
  "ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a";
if (
  createHash("sha256")
    .update(await readFile(model))
    .digest("hex") !== expected
)
  throw Error("Expected Qwen3-0.6B-Q4_K_M from unsloth/Qwen3-0.6B-GGUF");
const child = spawn(
  binary,
  [
    "-m",
    model,
    "--alias",
    "twiggy-local",
    "--host",
    "127.0.0.1",
    "--port",
    "8181",
    "--jinja",
    "--reasoning",
    "off",
    "--chat-template-kwargs",
    '{"enable_thinking":false}',
    "-np",
    "1",
    "-c",
    "4096",
    "-ngl",
    "auto",
    "--log-disable",
  ],
  { stdio: "inherit", windowsHide: true },
);
child.once("exit", (code) => (process.exitCode = code ?? 1));
for (const name of ["SIGINT", "SIGTERM"]) process.on(name, () => child.kill());

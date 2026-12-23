process.env.GENIE_LLM = "1";
process.env.MODEL_ID = "twiggy-local";
process.env.MODEL_URL = "http://127.0.0.1:8181/v1/chat/completions";
delete process.env.MODEL_API_KEY;
const ready = await fetch("http://127.0.0.1:8181/health", {
  redirect: "error",
  signal: AbortSignal.timeout(5000),
});
if (!ready.ok) throw Error("Start npm run model first");
await import("./demo.js");

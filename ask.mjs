// Interactive demo client. A new process starts a fresh isolated demo account.
import { createInterface } from "node:readline/promises";
import { randomUUID } from "node:crypto";
const url = "http://127.0.0.1:4178/api/";
const profile = {
  city: "Bengaluru",
  diet: "veg",
  allergens: ["peanut"],
  budget: 500,
};
const post = async (path, body, token) => {
  const res = await fetch(url + path, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error("HTTP " + res.status);
  return res;
};
const { token } = await (await post("eval/token", profile)).json();
console.log("Simulated orders only.", profile);
const input = createInterface({ input: process.stdin, output: process.stdout });
let ref;
try {
  for (;;) {
    const text = (await input.question("You > ")).trim();
    if (text === "/exit" || !text) break;
    const res = await post(
      "chat",
      { turn_id: randomUUID(), text, preview_ref: ref },
      token,
    );
    ref = undefined;
    const stream = res.body.pipeThrough(new TextDecoderStream());
    let buffer = "";
    for await (const chunk of stream) {
      buffer += chunk;
      const frames = buffer.split("\n\n");
      buffer = frames.pop();
      for (const frame of frames) {
        const e = JSON.parse(frame.slice(6));
        if (e.event === "model_call") console.log("Model →", e.name);
        if (e.event === "tool_end")
          console.log("MCP →", e.name, e.code ?? "ok");
        if (e.event === "preview") ref = e.ref;
        if (e.event === "text_delta") process.stdout.write(e.delta);
        if (e.event === "error") console.log(e.message);
        if (e.event === "choices")
          e.options.forEach((r, i) =>
            console.log(
              i + 1,
              r.match.name,
              r.name,
              "₹" + r.match.price * e.quantity,
              r.match.eta_minutes + " min",
            ),
          );
      }
    }
    console.log();
  }
} finally {
  input.close();
}

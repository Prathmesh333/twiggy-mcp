# Local model and MCP walkthrough

The reference run uses Qwen3 0.6B with Q4_K_M weights, llama.cpp's OpenAI-compatible endpoint, a disposable PostgreSQL database and Twiggy's official SDK client. The model stays outside Git. Keep both HTTP services bound to loopback. Use the same Node and dataset prerequisites as the [README](../README.md).

## Setup

1. Install the [llama.cpp server](https://github.com/ggml-org/llama.cpp/releases/tag/b13638) for your platform, including the adjacent runtime libraries. The Windows test machine uses the x64 Vulkan build. Set LLAMA_SERVER to the full path to the executable.
2. Download [Qwen3-0.6B-Q4_K_M.gguf](https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_K_M.gguf) and set QWEN_PATH to its full path. The launcher checks SHA-256 ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a. On Windows it defaults to %LOCALAPPDATA%/TwiggyGenie/local.gguf with the runtime under %LOCALAPPDATA%/TwiggyGenie/runtime.
3. Run npm ci and npm run build in the repository root. Put the original archive at twiggy-v1.zip or set DATASET_PATH in each shell that starts the demo or evaluations.
4. Run npm run model and wait for http://127.0.0.1:8181/health to respond with status 200. Keep this terminal open.
5. In another terminal run npm run demo:qwen. Visit [Genie](http://127.0.0.1:4178) or use npm run ask in a third shell. Each CLI session gets a separate Bengaluru vegetarian demo profile with a ₹500 limit and peanut exclusion. Type /exit to leave the CLI.

## Follow a request

Try “Show me a masala dosa under ₹300”. Review the returned options. Ask for the first one, then “make it two”. If the cart exceeds the cap, verify the prior quantity is retained. Review the cart again before approving. These are simulated purchases.

The UI distinguishes model proposals from MCP calls. The CLI prints both. A proposal alone cannot create a receipt. The server sends a compact context with recent user text and relevant dish IDs to the configured model. It supplies structured tools, validates the single response and executes permitted operations via the existing authenticated MCP connection. A second inference can choose a candidate from the returned IDs. The controller formats the verified total and ETA. User approval is handled outside model inference. The model cannot see authorization headers or confirmation handles. Do not paste secrets into ordinary chat text.

## Evaluation

With the model server running, use npm run eval:qwen. The evaluation launches its own service and database. The demo is unnecessary. The ten [additional requests](../unseen.json) run separately from the 40 official rows and two supplemental controls. The report records model tool names, usage when supplied, latency and executed MCP calls. A missing first-turn inference fails that row. The runner limits requests to the local endpoint, clears the model API key and never uses your cloud account. The zero dollar figure refers to external inference charges. It excludes hardware and electricity.

For other compatible servers, set GENIE_LLM=1, MODEL_URL to the full chat completions endpoint, MODEL_ID and optionally MODEL_API_KEY in the server environment and run npm start with persistent PostgreSQL. That configuration sends chat context to the specified provider. The provider must support native required function calls with JSON Schema. A failure stops the turn. Leaving GENIE_LLM unset selects the rule-based engine. npm run eval always runs the rule-based benchmark.

## Limitations

Only one model request runs at a time with the reference launch flags. Multiple users may experience queuing. A small model can misinterpret requests or emit invalid arguments. Cart constraints remain authoritative. Some UI commands, explicit edits and confirmation turns deliberately use deterministic transitions. Agent responses combine model decisions with server-rendered facts, and the chat stream includes tool events and paced response text. No external model has been certified by the local evaluation.

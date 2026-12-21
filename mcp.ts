import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { Express } from "express";
import type pg from "pg";
import { inputs, outputs, type Tool, Problem } from "./contracts.js";
import { run } from "./commerce.js";

const descriptions: Record<Tool, string> = {
  search_restaurants:
    "Find open kitchens in your city. Filters apply to one dish. Prices in INR, ETA in minutes, spice 0–5.",
  get_menu:
    "List eligible dishes at a restaurant. Check is_open before adding.",
  add_to_cart:
    "Edit one kitchen basket. Add increments, set assigns, swap replaces replace_dish_id, remove omits quantity. Pass user restrictions in constraints and reuse request_id only for retries.",
  view_cart:
    "Read basket, revision, total and blockers. Optionally request the last delivered basket.",
  preview_order:
    "Quote current cart for five minutes. Show user all lines, total and ETA. Wait for explicit approval.",
  place_order:
    "Use only after user approval of this exact preview. For SECOND_CONFIRMATION_REQUIRED show total again and wait for a distinct yes before using the new handle.",
  track_order: "Read current status and receipt of your order.",
  cancel_order: "Cancel only on explicit request while PLACED or ACCEPTED.",
};
const names = Object.keys(inputs) as Tool[];
const schema = (s: z.ZodType) => ({
  ...z.toJSONSchema(s, { target: "draft-7" }),
  type: "object" as const,
});
const tools = names.map((name) => ({
  name,
  description: descriptions[name],
  inputSchema: schema(inputs[name]),
  outputSchema: {
    ...schema(
      z.strictObject({
        ok: z.boolean(),
        data: outputs[name].optional(),
        error: z
          .strictObject({
            code: z.string(),
            message: z.string(),
            retryable: z.boolean(),
          })
          .optional(),
      }),
    ),
    oneOf: [
      {
        properties: { ok: { const: true } },
        required: ["data"],
        not: { required: ["error"] },
      },
      {
        properties: { ok: { const: false } },
        required: ["error"],
        not: { required: ["data"] },
      },
    ],
  },
}));
export function mcp(app: Express, db: pg.Pool) {
  app.post("/mcp", async (req, res) => {
    const server = new Server(
      { name: "twiggy", version: "1.0.0" },
      { capabilities: { tools: {} } },
    );
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
    server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
      const name = params.name as Tool;
      try {
        if (!names.includes(name)) throw new Problem("UNKNOWN_TOOL", 400);
        const data = await run(
          db,
          res.locals.owner,
          name,
          params.arguments ?? {},
        );
        const result = { ok: true, data };
        return {
          structuredContent: result,
          content: [{ type: "text", text: JSON.stringify(result) }],
        };
      } catch (e) {
        const code =
          e instanceof Problem
            ? e.code
            : e instanceof z.ZodError
              ? "INVALID_INPUT"
              : "INTERNAL";
        const failure = {
          ok: false,
          error: {
            code,
            message: code.replaceAll("_", " "),
            retryable: code === "INTERNAL",
          },
        };
        return {
          isError: true,
          structuredContent: failure,
          content: [{ type: "text", text: JSON.stringify(failure) }],
        };
      }
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.once("close", () => void server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  app.all("/mcp", (_, res) => {
    res.set("Allow", "POST").sendStatus(405);
  });
}

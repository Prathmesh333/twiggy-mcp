import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { inputs, outputs, type Tool, Problem } from "./contracts.js";

const descriptions: Record<Tool, string> = {
  search_restaurants:
    "Find open kitchens in your city. Filters apply to one dish. Use max_total for the whole cart, max_price per unit and max_eta in minutes. Under ₹300 means max_total 299. Pass limits again on cart edits. Prices in INR, ETA in minutes, spice 0–5.",
  get_menu:
    "List eligible dishes at a restaurant. Check is_open before adding.",
  add_to_cart:
    "Edit one kitchen basket. Add increments, set assigns, swap replaces replace_dish_id, remove omits quantity. Pass user restrictions in constraints and reuse request_id only for retries.",
  view_cart:
    "Read basket, revision, total and blockers. Optionally request the last delivered basket.",
  preview_order:
    "Quote current cart for five minutes, replacing any prior confirmation. Show user all lines, total and ETA. Wait for explicit approval.",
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
  annotations: {
    readOnlyHint: [
      "search_restaurants",
      "get_menu",
      "view_cart",
      "track_order",
    ].includes(name),
    destructiveHint: [
      "add_to_cart",
      "preview_order",
      "place_order",
      "cancel_order",
    ].includes(name),
    idempotentHint: !["add_to_cart", "preview_order", "place_order"].includes(
      name,
    ),
    openWorldHint: false,
  },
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
export function createMcp(
  invoke: (name: Tool, args: unknown) => Promise<unknown>,
) {
  const server = new Server(
    { name: "twiggy", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const name = params.name as Tool;
    try {
      if (!names.includes(name)) throw new Problem("UNKNOWN_TOOL", 400);
      const data = await invoke(name, params.arguments ?? {});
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
  return server;
}

import { createMcp } from "./protocol.js";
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

export function mcp(app: Express, db: pg.Pool) {
  app.post("/mcp", async (req, res) => {
    const server = createMcp((name, args) =>
      run(db, res.locals.owner, name, args),
    );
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

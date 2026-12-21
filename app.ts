import { tracking } from "./tracking.js";
import { genie } from "./genie.js";
import { mcp } from "./mcp.js";
import express, { type ErrorRequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { hash, verify } from "argon2";
import type pg from "pg";
import { z } from "zod";
import { base, profile, secret, digest, tx } from "./db.js";

import { Problem } from "./contracts.js";
import { rest } from "./rest.js";
export const credentials = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(12).max(256),
});
const signup = credentials.extend({ profile });
async function issue(c: pg.PoolClient, owner: string) {
  const token = secret();
  await c.query(
    "insert into sessions values($1,$2,now()+interval '24 hours')",
    [digest(token), owner],
  );
  return { token };
}
export function app(db: pg.Pool) {
  const a = express();
  a.disable("x-powered-by");
  a.use(
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (
        req.headers.origin &&
        req.headers.origin !==
          (process.env.PUBLIC_ORIGIN ??
            "http://127.0.0.1:" + req.socket.localPort)
      )
        throw new Problem("ORIGIN", 403);
      next();
    },
    express.json({ limit: "32kb" }),
  );
  a.use(express.static("dist/web"));
  a.use("/api/auth", rateLimit({ limit: 20, windowMs: 60000 }));
  a.post(
    ["/api/auth/signup", "/api/eval/token"],
    rateLimit({ limit: 100, windowMs: 60000 }),
    async (req, res) => {
      const user = req.path.endsWith("signup") ? signup.parse(req.body) : null;
      const pass = user ? await hash(user.password) : null;
      const p = user?.profile ?? base.parse(req.body);
      res.json(
        await tx(db, async (c) => {
          const { rows } = await c.query(
            "insert into users(email,password_hash,profile) values($1,$2,$3) on conflict do nothing returning id",
            [user?.email, pass, p],
          );
          if (!rows.length) throw new Problem("ACCOUNT_UNAVAILABLE", 409);
          return issue(c, rows[0].id);
        }),
      );
    },
  );
  a.post("/api/auth/login", async (req, res) => {
    const { email, password } = credentials.parse(req.body);
    const u = (
      await db.query("select id,password_hash from users where email=$1", [
        email,
      ])
    ).rows[0];
    if (!u || !(await verify(u.password_hash, password)))
      throw new Problem("INVALID_CREDENTIALS", 401);
    res.json(await tx(db, (c) => issue(c, u.id)));
  });
  a.use(async (req, res, next) => {
    const token = /^Bearer ([\w-]+)$/i.exec(
      req.headers.authorization ?? "",
    )?.[1];
    const web =
      req.path.startsWith("/api/") && !req.headers.authorization
        ? req.headers.cookie?.match(/(?:^|; )twiggy=([\w-]+)/)?.[1]
        : undefined;
    if (web && !req.headers.origin && req.method !== "GET")
      throw new Problem("ORIGIN", 403);
    if (!token && !web) throw new Problem("UNAUTHORIZED", 401);
    res.locals.authorization = "Bearer " + (token ?? web);
    res.locals.digest = digest((token ?? web)!);
    const s = (
      await db.query(
        "select owner from sessions where digest=$1 and expires>now()",
        [res.locals.digest],
      )
    ).rows[0];
    if (!s) throw new Problem("UNAUTHORIZED", 401);
    res.locals.owner = s.owner;
    next();
  });
  a.post("/api/tokens", async (_, res) => {
    res.json(await tx(db, (c) => issue(c, res.locals.owner)));
  });
  a.all(["/api/auth/logout", "/api/tokens"], async (req, res, next) => {
    if (req.method !== (req.path.endsWith("logout") ? "POST" : "DELETE"))
      return next();
    await db.query("delete from sessions where digest=$1", [res.locals.digest]);
    res.clearCookie("twiggy", { path: "/api" }).sendStatus(204);
  });
  a.get("/api/profile", async (_, res) => {
    res.json(
      (
        await db.query("select profile from users where id=$1", [
          res.locals.owner,
        ])
      ).rows[0].profile,
    );
  });
  a.patch("/api/profile", async (req, res) => {
    res.json(
      await tx(db, async (c) => {
        const { owner } = res.locals;
        const old = (
          await c.query("select profile from users where id=$1 for update", [
            owner,
          ])
        ).rows[0].profile;
        const schema = old.address ? profile : base;
        const update = schema.partial().parse(req.body);
        const p = schema.parse({ ...old, ...update });
        await c.query(
          "update users set profile=$1,pending=null,revision=revision+1 where id=$2",
          [p, owner],
        );
        return p;
      }),
    );
  });
  a.post("/api/browser", (req, res) => {
    res
      .cookie("twiggy", res.locals.authorization.slice(7), {
        httpOnly: true,
        sameSite: "strict",
        secure: process.env.PUBLIC_ORIGIN?.startsWith("https:"),
        path: "/api",
      })
      .sendStatus(204);
  });
  tracking(a, db);
  genie(a, db);
  rest(a, db);
  mcp(a, db);
  const errors: ErrorRequestHandler = (e, req, res, next) => {
    if (res.headersSent) return next(e);
    const issue =
      e instanceof Problem
        ? e
        : e instanceof z.ZodError || e.status === 400
          ? new Problem("INVALID_INPUT", 400)
          : new Problem("INTERNAL", 500);
    res.status(issue.status).json({
      ok: false,
      error: {
        code: issue.code,
        message: issue.message,
        retryable: issue.status === 500,
      },
    });
  };
  a.use(errors);
  return a;
}

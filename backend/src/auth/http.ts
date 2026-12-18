import { mountDemo } from "../services/demo";
import { demoScope } from "../repositories/store";
import { publicNeeds } from "../services/offers";
import { publicProfile } from "../services/organisation";
import { mountRegistration, mountAccounts } from "./accounts";
import type { Request, Response, Express } from "express";
import { randomBytes, createHmac } from "node:crypto";
import { z } from "zod";
import { login, password, type Role } from "../../../shared/model";
import { config, cloud } from "../config";
import {
  get,
  must,
  rate,
  row,
  sha,
  Tx,
  type Member,
} from "../repositories/store";
import { allowed, check, Problem } from "../errors";
import { hash, verify, publicUser } from "./password";
declare module "express-serve-static-core" {
  interface Request {
    member: Member;
    identity?: string;
    gatewayIp?: string;
    sessionId?: string;
  }
}
const sessionHours = 12;
const cookie = "blanket_session";
const options = {
  httpOnly: true,
  sameSite: "strict" as const,
  path: "/api",
  secure: process.env.NODE_ENV === "production",
};
export const role = (req: Request, ...roles: Role[]) =>
  allowed(roles.includes(req.member.role));
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, canonical(v)]),
    );
  return value;
}
function operationKey(req: Request) {
  const id = req.member.id + "/" + z.uuid().parse(req.get("Idempotency-Key"));
  const fingerprint = createHmac("sha256", process.env.OTP_KEY!)
    .update(JSON.stringify([req.method, req.path, canonical(req.body)]))
    .digest("hex");
  return { id, fingerprint };
}
export async function replay(req: Request, res: Response) {
  const { id, fingerprint } = operationKey(req);
  const prior = await get("keys", id);
  if (!prior) return false;
  check(
    prior.fingerprint === fingerprint,
    "Operation key already used for a different request.",
  );
  check(!prior.invalidConfirmation, "Invalid confirmation code.", 400);
  const code = req.path.endsWith("/generate-code");
  res.status(409).json({
    processed: true,
    id: prior.resultId,
    regenerate: code,
    error: code
      ? "Code issued. Generate a fresh code to replace the lost response."
      : "Already processed. Refresh to see the saved changes.",
  });
  return true;
}
export function transaction(req: Request) {
  const tx = new Tx();
  tx.guard("users", req.member);
  tx.bindOperation({ ...row(), ...operationKey(req) });
  return tx;
}
async function signIn(req: Request, res: Response) {
  const input = login.parse(req.body);
  await rate("login-ip" + req.ip, 60, 300);
  await rate("login" + input.email, 10, 300);
  const email = await get("emails", sha(input.email));
  const member = email && (await get("users", email.userId));
  check(
    (await verify(input.password, member?.hash)) && member?.active,
    "Incorrect credentials or inactive account.",
    401,
  );
  await session(res, member);
}
async function session(res: Response, member: Member) {
  const token = randomBytes(32).toString("hex");
  const expires = Date.now() + sessionHours * 3600000;
  const tx = new Tx();
  tx.guard("users", member);
  tx.put(
    "sessions",
    { ...row(sha(token)), userId: member.id, epoch: member.epoch, expires },
    Math.ceil(expires / 1000),
  );
  await tx.commit();
  res
    .cookie(cookie, token, { ...options, maxAge: expires - Date.now() })
    .json(publicUser(member));
}
async function authenticate(req: Request) {
  const demo = demoScope.getStore()?.session;
  if (demo)
    return { ...(await must("users", demo.identities[demo.role])), demo: true };
  if (cloud) {
    check(req.identity, "Cognito authorization required.", 401);
    const binding = await get("emails", sha("cognito:" + req.identity));
    const user = binding && (await get("users", binding.userId));
    check(user?.active, "Account not provisioned.", 403);
    return user;
  }
  const token = req.headers.cookie
    ?.split(/;\s*/)
    .find((c) => c.startsWith(cookie + "="))
    ?.slice(cookie.length + 1);
  check(token, "Sign in required.", 401);
  req.sessionId = sha(token);
  const session = await get("sessions", req.sessionId);
  check(session && session.expires > Date.now(), "Session expired.", 401);
  const m = await get("users", session.userId);
  check(m?.active && m.epoch === session.epoch, "Sign in again.", 401);
  return m;
}
export function mountAuth(app: Express) {
  app.use("/api", (req, _res, next) => {
    if (!["HEAD", "GET"].includes(req.method)) {
      allowed(req.get("X-Blanket-Run") === "1" && req.is("application/json"));
      const origin = req.get("Origin");
      if (origin && !cloud)
        allowed(
          [config.WEB_PORT, config.PORT].some((port) =>
            ["localhost", "127.0.0.1"].some(
              (host) => origin === "http://" + host + ":" + port,
            ),
          ),
        );
    }
    next();
  });
  if (!cloud) mountDemo(app, cookie, options);
  app.get("/api/public/organisation", async (_req, res) => {
    res.json(await publicProfile());
  });
  app.get("/api/public/needs{/:id}", async (req, res) => {
    res.json(await publicNeeds(req.params.id));
  });
  mountRegistration(app, session);
  if (!cloud) {
    app.post("/api/auth/login", signIn);
    app.get("/api/auth/session", async (req, res) => {
      try {
        res.json(publicUser(await authenticate(req)));
      } catch (e) {
        if (e instanceof Problem && e.status === 401) res.json(null);
        else throw e;
      }
    });
  }
  app.use("/api", async (req, _res, next) => {
    req.member = await authenticate(req);
    next();
  });
  app.get("/api/auth/me", (req, res) => res.json(publicUser(req.member)));
  if (!cloud) {
    app.post("/api/auth/logout", async (req, res) => {
      const tx = new Tx();
      tx.remove("sessions", await must("sessions", req.sessionId!));
      await tx.commit();
      res.clearCookie(cookie, options).json({ ok: true });
    });
    app.post("/api/auth/change-password", async (req, res) => {
      const body = z
        .object({ current: login.shape.password, password })
        .parse(req.body);
      await rate("password" + req.member.id, 6, 300);
      check(
        await verify(body.current, req.member.hash),
        "Incorrect current password.",
        400,
      );
      if (await replay(req, res)) return;
      const tx = transaction(req);
      tx.put("users", {
        ...req.member,
        epoch: req.member.epoch + 1,
        hash: await hash(body.password),
      });
      tx.put("audit", {
        ...row(),
        resource: "users",
        entity: req.member.id,
        actor: req.member.id,
        action: "Password changed",
      });
      await tx.commit();
      res.clearCookie(cookie, options).json({ ok: true });
    });
  }
  mountAccounts(app);
}

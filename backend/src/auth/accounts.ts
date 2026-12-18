import type { Express, Request, Response } from "express";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  approved,
  id,
  joinRoles,
  login,
  newPassword,
  profiles,
  registration,
  text,
  type Role,
} from "../../../shared/model";
import {
  Tx,
  row,
  get,
  must,
  sha,
  now,
  rate,
  type Member,
} from "../repositories/store";
import { allowed, check } from "../errors";
import { Operation, coord, requireVersion } from "../services/operations";
import { directory } from "../services/collection";
import { hash, addUser, publicUser } from "./password";
import { transaction, replay, role } from "./http";
import { cloud } from "../config";
const assigned = {
  donor: "Donor",
  volunteer: "Volunteer",
  shelter: "Shelter",
} as const;
export function mountRegistration(
  app: Express,
  session: (res: Response, m: Member) => Promise<void>,
) {
  app.post("/api/auth/register/:kind", async (req, res) => {
    await rate("join" + (req.gatewayIp ?? req.ip), 20, 600);
    const kind = z.enum(joinRoles).parse(req.params.kind);
    const { email, password, profile } = registration(kind).parse(req.body);
    const tx = new Tx(),
      role = assigned[kind];
    const user = await addUser(
      tx,
      {
        email,
        role,
        profile,
        name: profile.name,
        approval: role === "Donor" ? "APPROVED" : "PENDING",
      },
      password,
    );
    new Operation(tx, user).event(
      "users",
      user,
      role === "Donor" ? "Donor registered" : role + " application submitted",
      role === "Donor" ? undefined : coord,
      user.id,
    );
    await tx.commit();
    if (cloud)
      res.status(201).json({ id: user.id, provisioningRequired: true });
    else await session(res, await must("users", user.id));
  });
  if (cloud) return;
  app.post("/api/auth/forgot-password", async (req, res) => {
    await rate("recovery" + req.ip, 8, 600);
    const { email } = login.pick({ email: true }).parse(req.body);
    const binding = await get("emails", sha(email));
    if (binding) {
      const tx = new Tx();
      new Operation(tx, { id: "recovery", role: "Donor" }).event(
        "users",
        { ...row(binding.userId) },
        "Password help requested · verify identity before sharing a link",
        coord,
      );
      await tx.commit();
    }
    res.json({ ok: true });
  });
  app.post("/api/auth/reset-password", async (req, res) => {
    await rate("redeem" + req.ip, 12, 600);
    const { token, password } = newPassword
      .safeExtend({ token: z.string().regex(/^[a-f0-9]{64}$/) })
      .parse(req.body);
    const link = await get("tokens", sha(token));
    check(link && link.expires > Date.now(), "Invalid or expired link.", 400);
    const tx = new Tx();
    let member: Member;
    if (link.purpose === "invite") {
      member = await addUser(
        tx,
        { role: coord, name: link.name, email: link.email },
        password,
      );
    } else {
      member = await must("users", link.userId!);
      check(
        member.active && member.epoch === link.epoch,
        "Invalid or expired link.",
        400,
      );
      member.hash = await hash(password);
      member.epoch++;
      tx.put("users", member);
    }
    tx.remove("tokens", link);
    new Operation(tx, member).event(
      "users",
      member,
      link.purpose === "invite"
        ? "Coordinator invitation accepted"
        : "Password reset",
      coord,
    );
    await tx.commit();
    res.json({ ok: true });
  });
}
export function issueLink(
  tx: Tx,
  actor: string,
  person: { name: string; email: string },
  member?: Member,
) {
  const token = randomBytes(32).toString("hex");
  const expires = Date.now() + (member ? 30 : 1440) * 60000;
  tx.put(
    "tokens",
    {
      ...row(sha(token)),
      name: person.name,
      email: person.email,
      purpose: member ? "reset" : "invite",
      userId: member?.id,
      epoch: member?.epoch,
      expires,
    },
    Math.ceil(expires / 1000),
  );
  tx.put("audit", {
    ...row(),
    resource: "users",
    actor,
    entity: member?.id ?? actor,
    action: member
      ? "Password recovery link created"
      : "Coordinator invitation created for " + person.email,
  });
  return { token, expires };
}
export function mountAccounts(app: Express) {
  app.post("/api/application", async (req, res) => {
    const m = req.member;
    allowed(
      m.approval === "CHANGES_REQUESTED" &&
        (m.role === "Volunteer" || m.role === "Shelter"),
    );
    if (await replay(req, res)) return;
    requireVersion(m, req.body);
    const profile = profiles[
      m.role === "Volunteer" ? "volunteer" : "shelter"
    ].parse(req.body.profile);
    const tx = transaction(req);
    tx.put("users", {
      ...m,
      profile,
      name: profile.name,
      approval: "PENDING",
      decision: undefined,
    });
    new Operation(tx, m).event("users", m, "Application updated", coord, m.id);
    await tx.commit();
    res.json({ ok: true });
  });
  app.use("/api", (req, _res, next) => {
    const m = req.member;
    allowed(
      (
        ["Coordinator", "Volunteer", "Shelter", "Donor"] satisfies Role[]
      ).includes(m.role) &&
        ((approved(m) && (m.role !== "Shelter" || !!m.shelterId)) ||
          /^\/notifications(?:\/[\w-]+)?$/.test(req.path)),
    );
    next();
  });
  app.post("/api/applications/:id", async (req, res) => {
    role(req, coord);
    if (await replay(req, res)) return;
    const { decision, reason, shelterId } = z
      .strictObject({
        version: z.number(),
        decision: z.enum(["APPROVED", "REJECTED", "CHANGES_REQUESTED"]),
        reason: text.optional(),
        shelterId: id.optional(),
      })
      .parse(req.body);
    const m = await must("users", req.params.id);
    requireVersion(m, req.body);
    check(
      m.active &&
        m.approval === "PENDING" &&
        (m.role === "Volunteer" || m.role === "Shelter") &&
        m.profile,
      "Application unavailable.",
    );
    const op = new Operation(transaction(req), req.member);
    if (decision === "APPROVED" && m.role === "Shelter") {
      const p = m.profile;
      check("shelterName" in p);
      if (shelterId) {
        await op.active("shelters", shelterId);
        m.shelterId = shelterId;
      } else
        m.shelterId = await directory(op, "shelters", undefined, {
          name: p.shelterName,
          contactPerson: p.name,
          address: p.address,
          city: p.city,
          contact: p.phone,
          active: true,
          latitude: p.latitude,
          longitude: p.longitude,
        });
    } else check(!shelterId, "Unexpected shelter.", 400);
    check(decision === "APPROVED" || reason, "Enter a reason.", 400);
    m.approval = decision;
    m.decision = { by: req.member.id, reason, at: now() };
    op.tx.put("users", m);
    op.event(
      "users",
      m,
      "Application " + decision.toLowerCase().replaceAll("_", " "),
      m.id,
    );
    await op.tx.commit();
    res.json(publicUser(m));
  });
  if (!cloud)
    app.post("/api/team-links", async (req: Request, res) => {
      role(req, coord);
      allowed(req.member.isOwner);
      await rate("owner" + req.member.id, 20, 600);
      if (await replay(req, res)) return;
      const input = z
        .union([
          z.strictObject({ name: text, email: login.shape.email }),
          z.strictObject({ userId: id }),
        ])
        .parse(req.body);
      const tx = transaction(req);
      let result;
      if ("userId" in input) {
        const m = await must("users", input.userId);
        check(m.active, "Account is disabled.");
        tx.guard("users", m);
        result = issueLink(tx, req.member.id, m, m);
      } else {
        check(
          !(await get("emails", sha(input.email))),
          "Email already registered.",
        );
        result = issueLink(tx, req.member.id, input);
      }
      await tx.commit();
      res.json(result);
    });
}

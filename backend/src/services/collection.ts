import { z } from "zod";
import {
  account,
  place,
  point,
  donation,
  line,
  count,
  text,
  id,
  type Pickup,
  type Line,
} from "../../../shared/model";
import { addUser } from "../auth/password";
import { cloud } from "../config";
import { check, Problem } from "../errors";
import { must, row, list } from "../repositories/store";
import { Operation, coord, requireState, stockId } from "./operations";
export async function directory(
  op: Operation,
  resource: "users" | "shelters" | "collection-points",
  key: string | undefined,
  body: unknown,
) {
  op.require(coord);
  if (resource === "users") {
    if (!key) {
      const { name, email, role, shelterId, password } = account.parse(body);
      if (role === "Shelter") await op.active("shelters", id.parse(shelterId));
      check(
        !cloud,
        "Provision accounts through the Cognito migration workflow.",
        403,
      );
      const user = await addUser(
        op.tx,
        {
          name,
          email,
          role,
          shelterId: role === "Shelter" ? shelterId : undefined,
        },
        password,
      );
      op.event("users", user, role + " account created");
      return user.id;
    }
    const m = await must("users", key);
    check(m.role !== coord, "Coordinator cannot be deactivated.");
    m.active = z.object({ active: z.boolean() }).parse(body).active;
    m.epoch++;
    op.tx.put("users", m);
    op.event(
      "users",
      m,
      m.active ? "Account enabled" : "Account disabled",
      coord,
    );
    return key;
  }
  const input = (resource === "shelters" ? place : point).parse(body);
  check(
    (input.latitude === undefined) === (input.longitude === undefined),
    "Enter both coordinates.",
    400,
  );
  await op.revise();
  const prior = key ? await must(resource, key) : row();
  const record = {
    ...prior,
    ...input,
    latitude: input.latitude,
    longitude: input.longitude,
  };
  op.tx.put(resource, record);
  op.event(resource, record, (key ? "Updated " : "Registered ") + record.name);
  return record.id;
}
export async function pickups(
  op: Operation,
  key: string | undefined,
  action: string | undefined,
  body: unknown,
) {
  let p: Pickup;
  if (!key) {
    op.require(coord);
    p = { ...row(), ...donation.parse(body), status: "OPEN" };
    op.event("pickups", p, "Donation registered");
  } else {
    p = await must("pickups", key);
    if (action === "collect") {
      op.assigned(p);
      requireState(p, "CLAIMED");
      const { lines } = z
        .object({ lines: z.array(line).min(1).max(20) })
        .parse(body);
      for (const group of new Set(lines.map((l) => l.pointId)))
        await op.active("collection-points", group);
      p.lines = lines;
      p.status = "COLLECTED";
      delete p.expires;
      op.event("pickups", p, "Donation collected", coord, p.volunteerId);
    } else if (action === "submit") {
      if (op.user.role !== coord) op.assigned(p);
      requireState(p, "COLLECTED");
      p.status = "INSPECTION_PENDING";
      op.event("pickups", p, "Inspection pending", coord);
    } else if (action === "inspect") {
      op.require(coord);
      requireState(p, "INSPECTION_PENDING");
      const input = z
        .object({ conditions: z.array(line.shape.condition).optional() })
        .parse(body);
      check(
        !input.conditions || input.conditions.length === p.lines!.length,
        "Review all lines.",
        400,
      );
      for (const [i, l] of p.lines!.entries()) {
        if (input.conditions && l.condition !== input.conditions[i]) {
          op.event(
            "pickups",
            p,
            "Line " +
              (i + 1) +
              " condition changed from " +
              l.condition +
              " to " +
              input.conditions[i],
          );
          l.condition = input.conditions[i];
        }
        await inspect(op, p.id, l);
      }
      p.status = "COMPLETED";
      op.event("pickups", p, "Collection inspected", coord, p.volunteerId);
    } else if (action === "cancel") {
      op.require(coord);
      requireState(p, "OPEN", "CLAIMED");
      p.status = "CANCELLED";
      op.event("pickups", p, "Pickup cancelled", p.volunteerId);
    } else op.assignment("pickups", p, action ?? "");
  }
  op.tx.put("pickups", p);
  return p.id;
}
async function inspect(op: Operation, key: string, l: Line) {
  const s = await op.stock(stockId(l.pointId, l), l);
  await op.move(
    s,
    "collection",
    l.condition === "Damaged"
      ? "rejected"
      : l.condition === "Needs cleaning"
        ? "quarantined"
        : "available",
    l.quantity,
    key,
    "Inspection: " + l.condition,
  );
}
export async function inventory(
  op: Operation,
  key: string,
  action: string,
  body: unknown,
) {
  op.require(coord);
  const s = await op.stock(key);
  const { quantity, reason, decision } = z
    .object({
      quantity: count,
      reason: text,
      decision: z.enum(["approve", "reject", "add", "remove"]),
    })
    .parse(body);
  if (
    action === "reinspect" &&
    (decision === "approve" || decision === "reject")
  ) {
    await op.move(
      s,
      "quarantined",
      decision === "approve" ? "available" : "rejected",
      quantity,
      key,
      reason,
    );
  } else if (
    action === "correct" &&
    (decision === "add" || decision === "remove")
  ) {
    await op.move(
      s,
      decision === "add" ? "correction" : "available",
      decision === "add" ? "available" : "correction",
      quantity,
      key,
      reason,
    );
  } else throw new Problem(400, "Invalid inventory action.");
  op.event("inventory", s, decision + " " + quantity + " · " + reason);
  return key;
}
export async function approvedSupply(name: string) {
  if (name)
    check(
      (await list("pickups")).some((p) =>
        p.items.some((i) => i.supply === name),
      ) || (await list("inventory")).some((s) => s.supply === name),
      "Other supply needs coordinator approval through donation registration.",
      400,
    );
}

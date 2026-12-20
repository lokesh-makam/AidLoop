import { syncPickup } from "./offers";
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
  conditions,
  responsibilities,
  type Inspection,
} from "../../../shared/model";
import { addUser } from "../auth/password";
import { cloud } from "../config";
import { check, Problem } from "../errors";
import { must, row, list, now } from "../repositories/store";
import {
  Operation,
  coord,
  requireState,
  requireVersion,
  stockId,
} from "./operations";
async function safeClosure(
  op: Operation,
  kind: "users" | "collection-points" | "shelters",
  key: string,
) {
  await op.revise();
  const [
    users,
    deliveries,
    pickups,
    requests,
    allocations,
    discrepancies,
    receipts,
  ] = await Promise.all([
    list("users"),
    list("deliveries"),
    list("pickups"),
    list("requests"),
    list("allocations"),
    list("discrepancies"),
    list("receipts"),
  ]);
  const summary = responsibilities(kind, key, {
    users,
    deliveries,
    pickups: [...pickups, ...receipts],
    requests,
    allocations,
    discrepancies,
  });
  check(
    !summary.blocked &&
      !(
        kind === "collection-points" &&
        [...pickups, ...receipts].some(
          (p) =>
            p.pointId === key && !["CANCELLED", "COMPLETED"].includes(p.status),
        )
      ),
    "Release assignments, transfer custody or resolve inspections and in-transit supplies before deactivation.",
  );
}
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
    check(
      m.role !== coord || (!!op.user.isOwner && !m.isOwner),
      "Only the owner can manage other coordinators. The owner must stay active.",
    );
    requireVersion(m, body);
    m.active = z.object({ active: z.boolean() }).parse(body).active;
    if (!m.active) await safeClosure(op, resource, key);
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
  if (key) {
    requireVersion(prior, body);
    if (!input.active) await safeClosure(op, resource, key);
  }
  const normalized = (p: { name: string; city: string; address: string }) =>
    JSON.stringify(
      [p.name, p.city, p.address].map((s) =>
        s.trim().toLowerCase().replace(/\s+/g, " "),
      ),
    );
  check(
    !(await list(resource)).some(
      (p) => p.id !== key && normalized(p) === normalized(input),
    ),
    "This location is already registered.",
  );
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
  receipt = false,
) {
  const resource = receipt ? "receipts" : "pickups";
  let p: Pickup;
  if (!key) {
    op.require(coord);
    p = { ...row(), ...donation.parse(body), status: "OPEN" };
    op.event(resource, p, "Donation registered");
  } else {
    p = await must(resource, key);
    if (receipt) {
      op.require(coord);
      check(
        action === "inspect" || action === "receive" || action === "cancel",
        "Invalid receipt operation.",
        400,
      );
    }
    if (action === "receive") {
      requireState(p, "OPEN");
      await op.active("collection-points", p.pointId!);
      p.lines = z
        .object({ lines: z.array(line).min(1).max(12) })
        .parse(body).lines;
      p.status = "INSPECTION_PENDING";
      op.event(resource, p, "Warehouse receipt recorded", coord);
    } else if (action === "edit") {
      op.require(coord);
      check(!p.offerId, "Cancel the linked offer to change these details.");
      requireState(p, "OPEN");
      const { version } = z
        .object({ version: z.number().int().positive() })
        .parse(body);
      check(p.version === version, "Donation changed. Refresh before editing.");
      Object.assign(p, donation.parse(body));
      op.event(resource, p, "Donation updated");
    } else if (action === "request-point" && !receipt) {
      op.assigned(p);
      requireState(p, "CLAIMED");
      requireVersion(p, body);
      check(!p.pointRequestedAt, "The coordinator has already been notified.");
      check(
        !(await list("collection-points")).some((point) => point.active),
        "A receiving point is now available. Refresh to record collection.",
      );
      p.pointRequestedAt = now();
      op.event(
        "pickups",
        p,
        "Pickup blocked · activate a receiving point",
        coord,
      );
      op.tx.put("pickups", p);
      return p.id;
    } else if (action === "collect") {
      op.assigned(p);
      requireState(p, "CLAIMED");
      const { lines } = z
        .object({ lines: z.array(line).min(1).max(20) })
        .parse(body);
      for (const group of new Set(lines.map((l) => l.pointId)))
        await op.active("collection-points", group);
      await op.revise();
      p.lines = lines;
      p.status = "COLLECTED";
      delete p.expires;
      op.event(resource, p, "Donation collected", coord, p.volunteerId);
    } else if (action === "submit") {
      if (op.user.role !== coord) op.assigned(p);
      requireState(p, "COLLECTED");
      p.status = "INSPECTION_PENDING";
      op.event(resource, p, "Inspection pending", coord);
    } else if (action === "inspect") {
      op.require(coord);
      requireState(p, "INSPECTION_PENDING");
      const amount = z.number().int().min(0).max(1000000);
      const input = z
        .strictObject({
          conditions: z.array(line.shape.condition).optional(),
          inspection: z
            .array(
              z.strictObject({
                quantity: amount,
                reason: text.optional(),
                counts: z.record(z.enum(conditions), amount),
              }),
            )
            .optional(),
        })
        .parse(body);
      const lines = p.lines!;
      check(
        !(input.inspection && input.conditions) &&
          (!input.conditions || input.conditions.length === lines.length) &&
          (!input.inspection || input.inspection.length === lines.length),
        "Review all lines.",
        400,
      );
      p.inspection = [];
      const adjustments: string[] = [];
      for (const [i, l] of lines.entries()) {
        const chosen = input.conditions?.[i] ?? l.condition;
        const breakdown: Inspection = input.inspection?.[i] ?? {
          quantity: l.quantity,
          counts: {
            New: 0,
            Good: 0,
            "Needs cleaning": 0,
            Damaged: 0,
            [chosen]: l.quantity,
          },
        };
        const { quantity, counts, reason } = breakdown;
        check(
          conditions.reduce((n, c) => n + counts[c], 0) === quantity,
          "Classify exactly the physical count for item " + (i + 1) + ".",
          400,
        );
        check(
          quantity === l.quantity || reason,
          "Enter a reason for the corrected physical count.",
          400,
        );
        if (quantity !== l.quantity || counts[l.condition] !== l.quantity)
          adjustments.push(
            "Item " +
              (i + 1) +
              " · " +
              l.quantity +
              " reported, " +
              quantity +
              " inspected" +
              (reason ? " · " + reason : ""),
          );
        p.inspection.push(breakdown);
        for (const [condition, n] of [
          ["Good", counts.New + counts.Good],
          ["Needs cleaning", counts["Needs cleaning"]],
          ["Damaged", counts.Damaged],
        ] as const)
          if (n) await inspect(op, p, { ...l, condition, quantity: n });
      }
      if (adjustments.length)
        op.event(
          "pickups",
          p,
          "Inspection adjusted · " + adjustments.join(" / "),
        );
      p.status = "COMPLETED";
      op.event(resource, p, "Collection inspected", coord, p.volunteerId);
    } else if (action === "cancel") {
      op.require(coord);
      requireState(p, "OPEN", "CLAIMED");
      p.status = "CANCELLED";
      op.event(resource, p, "Pickup cancelled", p.volunteerId);
    } else {
      op.assignment("pickups", p, action ?? "");
      delete p.pointRequestedAt;
    }
  }
  if (p.offerId) await syncPickup(op, p, action);
  op.tx.put(resource, p);
  return p.id;
}
async function inspect(op: Operation, p: Pickup, l: Line) {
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
    p.id,
    "Inspection: " + l.condition,
    { pickup: p },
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
  const { quantity, reason, decision, batchId } = z
    .object({
      quantity: count,
      batchId: id.optional(),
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
      { batchId },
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
      { batchId },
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

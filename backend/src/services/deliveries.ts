import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  id,
  notes,
  text,
  type Delivery,
  type Discrepancy,
} from "../../../shared/model";
import { config } from "../config";
import { check, allowed, Problem } from "../errors";
import { get, must, row, rate, type Challenge } from "../repositories/store";
import { Operation, coord, progress, requireState, sku } from "./operations";
export function digest(
  key: string,
  code: string,
  expires: number,
  received: number,
) {
  const secret = process.env.OTP_KEY;
  check(
    secret && secret.length >= 32,
    "Missing confirmation key. Run setup and restart the API.",
    503,
  );
  return createHmac("sha256", secret)
    .update(JSON.stringify([key, code, expires, received]))
    .digest("hex");
}
export function valid(c: Challenge, code: string) {
  return (
    c.expires > Date.now() &&
    c.attempts < 5 &&
    timingSafeEqual(
      Buffer.from(c.digest, "hex"),
      Buffer.from(digest(c.id, code, c.expires, c.received), "hex"),
    )
  );
}
async function issue(op: Operation, d: Delivery, body: unknown) {
  op.require("Shelter");
  allowed(d.shelterId === op.user.shelterId);
  requireState(d, "AWAITING_CONFIRMATION");
  await rate("issue" + d.id, 5, 600);
  const { received } = z
    .object({ received: z.number().int().min(d.received).max(d.quantity) })
    .parse(body);
  const prior = await get("otp", d.id);
  let code: string;
  do {
    code = randomInt(1000000).toString().padStart(6, "0");
  } while (
    prior &&
    digest(d.id, code, prior.expires, prior.received) === prior.digest
  );
  const expires = Date.now() + config.OTP_SECONDS * 1000;
  op.tx.put(
    "otp",
    {
      ...row(d.id),
      version: prior?.version ?? 0,
      expires,
      received,
      attempts: 0,
      digest: digest(d.id, code, expires, received),
    },
    Math.ceil(expires / 1000) + 3600,
  );
  op.tx.put("deliveries", d);
  op.event("deliveries", d, "Confirmation issued for " + received + " units");
  return { code, expires };
}
async function verify(op: Operation, d: Delivery, body: unknown) {
  requireState(d, "AWAITING_CONFIRMATION");
  await rate("verify" + d.id, 12, 600);
  const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(body);
  const c = await get("otp", d.id);
  check(
    c && c.expires > Date.now(),
    "Confirmation expired. Request a new code.",
    400,
  );
  check(c.attempts < 5, "Attempt limit reached. Regenerate code.", 429);
  if (!valid(c, code)) {
    op.tx.put(
      "otp",
      { ...c, attempts: c.attempts + 1 },
      Math.ceil(c.expires / 1000) + 3600,
    );
    await op.tx.commit();
    throw new Problem(400, "Invalid confirmation code.");
  }
  op.tx.remove("otp", c);
  const a = await must("allocations", d.allocationId);
  requireState(a, "IN_TRANSIT");
  const request = await must("requests", a.requestId);
  const received = c.received - d.received;
  check(received >= 0 && c.received <= a.quantity);
  if (received)
    await op.move(
      await op.stock(a.stockId),
      "inTransit",
      "delivered",
      received,
      d.id,
      "Recipient confirmed",
    );
  else await op.revise();
  d.received = c.received;
  request.delivered += received;
  request.committed -= received;
  a.delivered += received;
  progress(request);
  const missing = d.quantity - d.received;
  d.status = missing ? "DISCREPANCY_PENDING" : "DELIVERED";
  if (missing) {
    const issue: Discrepancy = {
      ...row(),
      deliveryId: d.id,
      shelterId: d.shelterId,
      ...sku(d),
      quantity: missing,
      status: "PENDING",
    };
    op.tx.put("discrepancies", issue);
    op.event(
      "discrepancies",
      issue,
      missing + " units unreceived",
      coord,
      d.shelterId,
    );
  } else a.status = "CLOSED";
  op.tx.put("allocations", a);
  op.tx.put("requests", request);
  op.event(
    "deliveries",
    d,
    "Confirmed " + d.received + " of " + d.quantity + " units",
    coord,
    d.volunteerId,
    d.shelterId,
  );
}
export async function resolve(op: Operation, key: string, body: unknown) {
  op.require(coord);
  const { resolution, reason } = z
    .object({
      resolution: z.enum(["returned", "lost", "damaged", "redeliver"]),
      reason: text,
    })
    .parse(body);
  const issue = await must("discrepancies", key);
  requireState(issue, "PENDING");
  const d = await must("deliveries", issue.deliveryId);
  requireState(d, "DISCREPANCY_PENDING");
  const a = await must("allocations", d.allocationId);
  requireState(a, "IN_TRANSIT");
  const r = await must("requests", d.requestId);
  check(issue.quantity === d.quantity - d.received);
  if (resolution === "redeliver") {
    d.status = "AWAITING_CONFIRMATION";
  } else {
    await op.move(
      await op.stock(a.stockId),
      "inTransit",
      resolution === "returned" ? "quarantined" : resolution,
      issue.quantity,
      d.id,
      reason,
    );
    r.committed -= issue.quantity;
    a.status = "CLOSED";
    d.status = resolution === "returned" ? "RETURNED" : "RESOLVED";
    progress(r);
    op.tx.put("allocations", a);
    op.tx.put("requests", r);
  }
  op.tx.put("deliveries", d);
  op.tx.put("discrepancies", {
    ...issue,
    status: "RESOLVED",
    resolution,
    reason,
  });
  op.event(
    "deliveries",
    d,
    "Discrepancy · " + resolution + " · " + reason,
    coord,
    d.volunteerId,
    d.shelterId,
  );
  op.event("discrepancies", issue, "Resolved · " + resolution + " · " + reason);
  return key;
}
export async function deliveries(
  op: Operation,
  key: string | undefined,
  action: string | undefined,
  body: unknown,
) {
  if (!key) {
    op.require(coord);
    const input = z.object({ allocationId: id, notes }).parse(body);
    const a = await must("allocations", input.allocationId);
    requireState(a, "RESERVED");
    check(!a.deliveryId, "Delivery already exists.");
    const r = await must("requests", a.requestId);
    check(!r.change, "Review pending change first.");
    op.tx.guard("requests", r);
    await op.active("collection-points", a.pointId);
    await op.active("shelters", a.shelterId);
    const d: Delivery = {
      ...row(),
      ...input,
      ...sku(a),
      quantity: a.quantity,
      received: 0,
      pointId: a.pointId,
      requestId: r.id,
      shelterId: r.shelterId,
      due: r.due,
      status: "OPEN",
    };
    op.tx.put("allocations", { ...a, deliveryId: d.id });
    op.tx.put("deliveries", d);
    op.event("deliveries", d, "Delivery scheduled", coord, d.shelterId);
    return d.id;
  }
  const d = await must("deliveries", key);
  if (action === "generate-code") return issue(op, d, body);
  if (action === "handoff") {
    op.require(coord);
    requireState(
      d,
      "COLLECTED",
      "OUT_FOR_DELIVERY",
      "AWAITING_CONFIRMATION",
      "DISCREPANCY_PENDING",
    );
    const { volunteerId, reason } = z
      .object({ volunteerId: id, reason: text })
      .parse(body);
    const volunteer = await must("users", volunteerId);
    check(
      volunteer.active &&
        volunteer.role === "Volunteer" &&
        d.volunteerId !== volunteerId,
      "Choose a different active volunteer.",
    );
    op.tx.guard("users", volunteer);
    const otp = await get("otp", d.id);
    if (otp) op.tx.remove("otp", otp);
    const prior = d.volunteerId;
    d.volunteerId = volunteerId;
    d.claimedAt = new Date().toISOString();
    op.event(
      "deliveries",
      d,
      "Custody transferred · " + reason,
      coord,
      prior,
      volunteerId,
      d.shelterId,
    );
  } else if (action === "claim" || action === "release")
    op.assignment("deliveries", d, action);
  else if (action === "cancel") {
    op.require(coord);
    requireState(d, "OPEN", "CLAIMED");
    const a = await must("allocations", d.allocationId);
    check(a.deliveryId === d.id);
    delete a.deliveryId;
    d.status = "CANCELLED";
    op.tx.put("allocations", a);
    op.event("deliveries", d, "Delivery cancelled", d.volunteerId, d.shelterId);
  } else {
    op.assigned(d);
    if (action === "collect") {
      requireState(d, "CLAIMED");
      const a = await must("allocations", d.allocationId);
      requireState(a, "RESERVED");
      check(a.deliveryId === key && d.quantity === a.quantity);
      const r = await must("requests", d.requestId);
      check(!r.change, "Requirement change pending.");
      op.tx.guard("requests", r);
      await op.active("collection-points", d.pointId);
      await op.active("shelters", d.shelterId);
      await op.move(
        await op.stock(a.stockId),
        "reserved",
        "inTransit",
        a.quantity,
        d.id,
        "Collected for delivery",
      );
      op.tx.put("allocations", { ...a, status: "IN_TRANSIT" });
      d.status = "COLLECTED";
      delete d.expires;
      op.event("deliveries", d, "Supplies collected", coord, d.shelterId);
    } else if (action === "dispatch") {
      requireState(d, "COLLECTED");
      d.status = "OUT_FOR_DELIVERY";
      op.event("deliveries", d, "Out for delivery", coord, d.shelterId);
    } else if (action === "request-confirmation") {
      requireState(d, "OUT_FOR_DELIVERY");
      d.status = "AWAITING_CONFIRMATION";
      op.event("deliveries", d, "Confirm the received quantity", d.shelterId);
    } else if (action === "confirm") await verify(op, d, body);
    else throw new Problem(404, "Unknown delivery action.");
  }
  op.tx.put("deliveries", d);
  return key;
}

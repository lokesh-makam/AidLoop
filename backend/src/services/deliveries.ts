import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  approved,
  id,
  notes,
  text,
  type Delivery,
  type Discrepancy,
  receiptLimit,
  reducing,
} from "../../../shared/model";
import { config } from "../config";
import { check, allowed, Problem } from "../errors";
import {
  get,
  list,
  must,
  row,
  rate,
  type Challenge,
} from "../repositories/store";
import {
  Operation,
  coord,
  progress,
  requireState,
  requireVersion,
  sku,
} from "./operations";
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
  await op.active("shelters", d.shelterId);
  const issuer = await must("users", op.user.id);
  await rate("issue" + d.id, 5, 600);
  const { received } = z
    .object({ received: z.number().int().min(d.received).max(receiptLimit(d)) })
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
      issuer: issuer.id,
      issuerEpoch: issuer.epoch,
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
  await op.active("shelters", d.shelterId);
  if (c.issuer) {
    const issuer = await must("users", c.issuer);
    check(
      issuer.active && issuer.epoch === c.issuerEpoch,
      "Issuer changed. Request a fresh code.",
      400,
    );
    op.tx.guard("users", issuer);
  } else throw new Problem(400, "Legacy code. Request a fresh code.");
  check(c.attempts < 5, "Attempt limit reached. Regenerate code.", 429);
  if (!valid(c, code)) {
    op.tx.put(
      "otp",
      { ...c, attempts: c.attempts + 1 },
      Math.ceil(c.expires / 1000) + 3600,
    );
    await op.tx.commit("invalidConfirmation");
    throw new Problem(400, "Invalid confirmation code.");
  }
  op.tx.remove("otp", c);
  const a = await must("allocations", d.allocationId);
  requireState(a, "IN_TRANSIT");
  const request = await must("requests", a.requestId);
  const received = c.received - d.received;
  check(received >= 0 && c.received <= receiptLimit(d));
  if (received)
    await op.move(
      await op.stock(a.stockId),
      "inTransit",
      "delivered",
      received,
      d.id,
      "Recipient confirmed",
      { allocation: a },
    );
  else await op.revise();
  d.received = c.received;
  request.delivered += received;
  request.committed -= received;
  a.delivered += received;
  progress(request);
  const missing = d.quantity - d.received - (d.writtenOff ?? 0);
  const followup = d.followup;
  delete d.followup;
  d.status = missing
    ? "DISCREPANCY_PENDING"
    : d.writtenOff
      ? "RESOLVED"
      : "DELIVERED";
  if (missing || followup) {
    const issue: Discrepancy = followup
      ? await must("discrepancies", followup.issueId)
      : {
          ...row(),
          deliveryId: d.id,
          shelterId: d.shelterId,
          ...sku(d),
          quantity: missing,
          status: "PENDING",
        };
    if (followup) {
      requireState(issue, "PENDING");
      (issue.history ??= []).push({
        actor: op.user.id,
        at: new Date().toISOString(),
        reason: "Verified subsequent receipt",
        quantities: { delivered: received },
      });
    }
    issue.remaining = missing;
    if (!missing) issue.status = "RESOLVED";
    op.tx.put("discrepancies", issue);
    op.event(
      "discrepancies",
      issue,
      missing ? missing + " units unreceived" : "Subsequent receipt verified",
      coord,
      d.shelterId,
    );
  }
  if (!missing) a.status = "CLOSED";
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
  const amount = z.number().int().nonnegative().max(1000000);
  const { resolution, reason, quantities, identified } = z
    .strictObject({
      version: z.number().int().optional(),
      reason: text,
      identified: z
        .array(
          z.strictObject({
            id,
            returned: amount,
            lost: amount,
            damaged: amount,
          }),
        )
        .max(500)
        .optional(),
      resolution: z
        .enum(["returned", "lost", "damaged", "redeliver"])
        .optional(),
      quantities: z
        .strictObject({
          returned: amount,
          lost: amount,
          damaged: amount,
          redeliver: amount,
        })
        .optional(),
    })
    .parse(body);
  const issue = await must("discrepancies", key);
  requireState(issue, "PENDING");
  if (quantities || issue.history?.length) requireVersion(issue, body);
  check(!!resolution !== !!quantities, "Choose one resolution format.", 400);
  const d = await must("deliveries", issue.deliveryId);
  requireState(d, "DISCREPANCY_PENDING");
  const a = await must("allocations", d.allocationId);
  requireState(a, "IN_TRANSIT");
  const r = await must("requests", d.requestId);
  const remaining = issue.remaining ?? issue.quantity;
  check(remaining === d.quantity - d.received - (d.writtenOff ?? 0));
  const amounts = quantities ?? {
    returned: 0,
    lost: 0,
    damaged: 0,
    redeliver: 0,
    [resolution!]: remaining,
  };
  const settled = amounts.returned + amounts.lost + amounts.damaged;
  const total = settled + amounts.redeliver;
  check(
    total > 0 && total <= remaining,
    "Enter quantities within the unresolved balance.",
    400,
  );
  for (const kind of ["returned", "lost", "damaged"] as const) {
    if (amounts[kind])
      await op.move(
        await op.stock(a.stockId),
        "inTransit",
        kind === "returned" ? "quarantined" : kind,
        amounts[kind],
        d.id,
        reason,
        { allocation: a, identified },
      );
  }
  if (settled) {
    r.committed -= settled;
    d.writtenOff = (d.writtenOff ?? 0) + settled;
    a.writtenOff = (a.writtenOff ?? 0) + settled;
    progress(r);
    op.tx.put("requests", r);
  }
  issue.remaining = remaining - settled;
  if (!issue.remaining) {
    a.status = "CLOSED";
    issue.status = "RESOLVED";
    const returned =
      amounts.returned +
      (issue.history ?? []).reduce(
        (sum, h) => sum + (h.quantities.returned ?? 0),
        0,
      );
    d.status = returned === issue.quantity ? "RETURNED" : "RESOLVED";
  } else if (amounts.redeliver) {
    d.status = "AWAITING_CONFIRMATION";
    d.followup = { issueId: key, quantity: amounts.redeliver };
  }
  const summary = Object.entries(amounts)
    .filter(([, n]) => n)
    .map(([k, v]) => v + " " + k)
    .join(", ");
  issue.resolution = resolution ?? summary;
  issue.reason = reason;
  (issue.history ??= []).push({
    actor: op.user.id,
    at: new Date().toISOString(),
    reason,
    quantities: amounts,
  });
  op.tx.put("allocations", a);
  op.tx.put("deliveries", d);
  op.tx.put("discrepancies", issue);
  op.event(
    "deliveries",
    d,
    "Discrepancy · " + summary,
    coord,
    d.volunteerId,
    d.shelterId,
  );
  op.event("discrepancies", issue, summary + " · " + reason);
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
    check(!reducing(r), "Review pending change first.");
    op.tx.put("requests", r);
    await op.active("collection-points", a.pointId);
    await op.active("shelters", a.shelterId);
    const d: Delivery = {
      ...row(),
      ...input,
      ...sku(a),
      parts: a.parts,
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
        approved(volunteer) &&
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
  } else if (action === "claim" || action === "release") {
    op.assignment("deliveries", d, action);
    if (action === "claim") {
      await op.active("collection-points", d.pointId);
      await op.active("shelters", d.shelterId);
      const request = await must("requests", d.requestId);
      check(!reducing(request), "Requirement change pending.");
      op.tx.guard("requests", request);
    }
  } else if (action === "cancel") {
    op.require(coord);
    requireState(d, "OPEN", "CLAIMED");
    const a = await must("allocations", d.allocationId);
    check(a.deliveryId === d.id);
    const request = await must("requests", a.requestId);
    check(
      !reducing(request),
      "Review pending reduction before cancelling the delivery.",
    );
    op.tx.put("requests", request);
    delete a.deliveryId;
    d.status = "CANCELLED";
    op.tx.put("allocations", a);
    op.event("deliveries", d, "Delivery cancelled", d.volunteerId, d.shelterId);
  } else {
    op.assigned(d);
    if (action === "collect") {
      z.strictObject({}).parse(body);
      requireState(d, "CLAIMED");
      const a = await must("allocations", d.allocationId);
      requireState(a, "RESERVED");
      check(a.deliveryId === key && d.quantity === a.quantity);
      const r = await must("requests", d.requestId);
      check(!reducing(r), "Requirement change pending.");
      op.tx.put("requests", r);
      await op.revise();
      await op.active("collection-points", d.pointId);
      await op.active("shelters", d.shelterId);

      check(
        (await list("users")).some(
          (u) => u.active && approved(u) && u.shelterId === d.shelterId,
        ),
        "Activate a shelter representative before collection.",
      );
      await op.move(
        await op.stock(a.stockId),
        "reserved",
        "inTransit",
        a.quantity,
        d.id,
        "Collected for delivery",
        { allocation: a },
      );
      op.tx.put("allocations", { ...a, status: "IN_TRANSIT" });
      d.status = "COLLECTED";
      delete d.expires;
      op.event("deliveries", d, "Supplies collected", coord, d.shelterId);
    } else if (action === "dispatch") {
      requireState(d, "COLLECTED");
      d.status = "OUT_FOR_DELIVERY";
      d.dispatchedAt = new Date().toISOString();
      const a = await must("allocations", d.allocationId);
      if (a.parts)
        await op.batches.dispatch(
          op.tx,
          await op.stock(a.stockId),
          a.parts,
          d.dispatchedAt,
        );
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

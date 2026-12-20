import { z } from "zod";
import {
  activeNeed,
  reducing,
  request,
  text,
  unallocated,
  type Allocation,
  type ReservationSource,
  type Need,
} from "../../../shared/model";
import { allowed, check, Problem } from "../errors";
import { list, must, row } from "../repositories/store";
import {
  Operation,
  coord,
  progress,
  requireState,
  requireVersion,
  sku,
} from "./operations";
import { approvedSupply } from "./collection";
import { match, recommendations } from "./planner";
const change = z.object({
  quantity: z.number().int().min(0).max(1000000),
  reason: text,
  version: z.number().int().optional(),
});
export function parseChange(r: Need, body: unknown) {
  const input = change.parse(body);
  check(
    input.version === undefined || input.version === r.version,
    "Request changed. Refresh and preview the change again.",
  );
  check(input.quantity !== r.quantity, "Enter a different quantity.", 400);
  return input;
}
export async function preview(r: Need, quantity: number) {
  check(
    activeNeed(r) ||
      r.status === "PENDING" ||
      (r.status === "FULFILLED" &&
        r.change?.quantity === quantity &&
        quantity > r.quantity),
    "Request is closed.",
  );
  check(quantity >= r.delivered, "Cannot reduce below confirmed deliveries.");
  const release = Math.max(0, r.delivered + r.committed - quantity);
  const reservations = (await list("allocations"))
    .filter((a) => a.requestId === r.id && a.status === "RESERVED")
    .sort(
      (a, b) =>
        Number(!!a.deliveryId) - Number(!!b.deliveryId) ||
        b.createdAt.localeCompare(a.createdAt) ||
        a.id.localeCompare(b.id),
    );
  check(
    release <= reservations.reduce((sum, a) => sum + a.quantity, 0),
    "Resolve in-transit items before reducing this request.",
  );
  const approval =
    release > 0 || (r.status !== "PENDING" && quantity > r.quantity);
  let additionalShortage = 0;
  if (approval && quantity > r.quantity) {
    const estimate = async (amount: number) =>
      (
        await recommendations(0, { ...r, change: undefined, quantity: amount })
      ).find((p) => p.need.id === r.id)?.shortage ?? 0;
    additionalShortage = Math.max(
      0,
      (await estimate(quantity)) - (await estimate(r.quantity)),
    );
  }
  let excess = release;
  const affected = reservations.flatMap((a) => {
    const quantity = Math.min(excess, a.quantity);
    excess -= quantity;
    return quantity ? [{ id: a.id, quantity, deliveryId: a.deliveryId }] : [];
  });
  return {
    quantity,
    release,
    reservations,
    approval,
    additionalShortage,
    affected,
  };
}
export async function requests(
  op: Operation,
  key: string | undefined,
  action: string | undefined,
  body: unknown,
) {
  await op.revise();
  if (!key) {
    op.require("Shelter");
    const inputs = z
      .union([z.object({ lines: z.array(request).min(1).max(20) }), request])
      .parse(body);
    await op.active("shelters", op.user.shelterId!);
    const batchId = row().id;
    let firstId = "";
    for (const input of "lines" in inputs ? inputs.lines : [inputs]) {
      await approvedSupply(input.supply);
      const r: Need = {
        ...row(),
        batchId,
        ...input,
        shelterId: op.user.shelterId!,
        status: "PENDING",
        committed: 0,
        delivered: 0,
      };
      op.tx.put("requests", r);
      op.event(
        "requests",
        r,
        "New shelter request · " + r.quantity + " units",
        coord,
        r.shelterId,
      );
      firstId ||= r.id;
    }
    return firstId;
  }
  const r = await must("requests", key);
  if (action === "approve" || action === "reject") {
    op.require(coord);
    requireState(r, "PENDING");
    requireVersion(r, body);
    if (action === "approve") await op.active("shelters", r.shelterId);
    r.status = action === "approve" ? "OPEN" : "REJECTED";
    op.event(
      "requests",
      r,
      action === "approve" ? "Request approved" : "Request rejected",
      r.shelterId,
    );
    if (action === "approve") {
      const proposal = (await recommendations(0, r)).find(
        (p) => p.need.id === r.id,
      );
      if (proposal?.shortage)
        op.event(
          "requests",
          r,
          "Inventory shortage · " + proposal.shortage + " units",
          coord,
          r.shelterId,
        );
    }
  } else if (action === "change" || action === "cancel") {
    op.require("Shelter");
    allowed(op.user.shelterId === r.shelterId);
    check(!r.change, "A change is pending.");
    requireVersion(r, body);
    const input = parseChange(r, body);
    check(
      action === "cancel" ? input.quantity === 0 : input.quantity > 0,
      "Enter a different quantity.",
      400,
    );
    if (input.quantity > r.quantity) await op.active("shelters", r.shelterId!);
    const before = r.quantity;
    const effects = await preview(r, input.quantity);
    r.change = {
      quantity: input.quantity,
      reason: input.reason,
      additionalShortage: effects.additionalShortage,
      affected: effects.affected,
    };
    if (!effects.approval) applyChange(r);
    op.event(
      "requests",
      r,
      (effects.approval ? "Change pending · " : "Changed · ") +
        before +
        " → " +
        input.quantity +
        " requested · " +
        input.reason,
      coord,
      r.shelterId,
    );
  } else if (action === "accept-change" || action === "decline-change") {
    op.require(coord);
    check(r.change, "No pending change.");
    requireVersion(r, body);
    const { quantity, reason } = r.change;
    if (action === "accept-change") {
      if (quantity > r.quantity) await op.active("shelters", r.shelterId);
      const result = await preview(r, quantity);
      let excess = result.release;
      for (const a of result.reservations) {
        if (!excess) break;
        const n = Math.min(a.quantity, excess);
        await release(op, r, a, n, reason);
        excess -= n;
      }
      applyChange(r);
    } else delete r.change;
    op.event(
      "requests",
      r,
      (action === "accept-change" ? "Change approved" : "Change rejected") +
        " · " +
        quantity +
        " requested · " +
        reason,
      coord,
      r.shelterId,
    );
  } else throw new Problem(404, "Unknown request action.");
  op.tx.put("requests", r);
  return key;
}
function applyChange(r: Need) {
  const value = r.change!.quantity;
  if (!value) r.status = "CANCELLED";
  else {
    r.quantity = value;
    if (r.status !== "PENDING") progress(r);
  }
  delete r.change;
}
async function release(
  op: Operation,
  r: Need,
  a: Allocation,
  n: number,
  reason: string,
) {
  requireState(a, "RESERVED");
  check(n > 0 && n <= a.quantity);
  if (a.deliveryId) {
    const d = await must("deliveries", a.deliveryId);
    requireState(d, "OPEN", "CLAIMED");
    d.status = "CANCELLED";
    op.tx.put("deliveries", d);
    op.event(
      "deliveries",
      d,
      "Delivery cancelled · reservation changed",
      d.volunteerId,
      r.shelterId,
    );
    delete a.deliveryId;
  }
  if (n === a.quantity) a.status = "RELEASED";
  else a.quantity -= n;
  r.committed -= n;
  await op.move(
    await op.stock(a.stockId),
    "reserved",
    "available",
    n,
    a.id,
    reason,
    { allocation: a },
  );
  op.tx.put("allocations", a);
  op.event(
    "allocations",
    a,
    "Released " + n + " units · " + reason,
    r.shelterId,
  );
}
export async function allocations(
  op: Operation,
  key: string,
  action: string,
  body: unknown,
) {
  op.require(coord);
  const rev = await op.revise();
  if (action === "release") {
    const a = await must("allocations", key);
    const r = await must("requests", a.requestId);
    check(!reducing(r), "Review pending reduction first.");
    await release(
      op,
      r,
      a,
      a.quantity,
      z.object({ reason: text }).parse(body).reason,
    );
    progress(r);
    op.tx.put("requests", r);
    return key;
  }
  if (action === "share") {
    const { token } = z.strictObject({ token: text }).parse(body);
    const current = await recommendations(rev.number);
    const split = current.find((p) => p.need.id === key)?.split;
    check(
      split && split.token === token,
      "This split has changed. Review the latest stock and requests.",
    );
    for (const line of split.lines) {
      if (!line.sources.length) continue;
      const proposal = current.find((p) => p.need.id === line.requestId)!;
      const amount = line.sources.reduce((n, s) => n + s.quantity, 0);
      await reserve(
        op,
        proposal.need,
        line.sources,
        proposal.slots,
        unallocated(proposal.need) - amount,
        true,
      );
    }
    return key;
  }
  const token = z.object({ token: text }).parse(body).token;
  if (action === "reconsider") {
    const r = await must("requests", key);
    const current = (await recommendations(rev.number)).find(
      (p) => p.need.id === key,
    );
    check(
      current?.declined && current.token === token,
      "Proposal has changed. Refresh and retry.",
    );
    delete r.declined;
    op.tx.put("requests", r);
    op.event("requests", r, "Restored to allocation plan", coord);
    return key;
  }
  check(
    action === "approve" || action === "reject",
    "Unknown allocation action.",
    404,
  );
  const {
    need: r,
    sources,
    slots,
    shortage,
  } = match(await recommendations(rev.number), token);
  check(r.id === key);
  if (action === "reject") {
    r.declined = "rejected";
    op.event("requests", r, "Proposal declined", coord);
  } else {
    await reserve(op, r, sources, slots, shortage, false);
    return key;
  }
  op.tx.put("requests", r);
  return key;
}

async function reserve(
  op: Operation,
  r: Need,
  sources: ReservationSource[],
  slots: number,
  shortage: number,
  shared: boolean,
) {
  const key = r.id;
  check(sources.length <= slots, "Too many simultaneous reservations.");
  await op.active("shelters", r.shelterId);
  for (const source of sources) {
    const stock = await op.stock(source.stockId);
    await op.active("collection-points", stock.pointId);
    check(source.quantity <= unallocated(r));
    const a: Allocation = {
      ...row(),
      ...sku(stock),
      stockId: stock.id,
      quantity: source.quantity,
      pointId: source.pointId,
      shelterId: r.shelterId,
      delivered: 0,
      status: "RESERVED",
      requestId: key,
    };
    await op.move(
      stock,
      "available",
      "reserved",
      a.quantity,
      a.id,
      shared ? "Proportional split approved" : "Reservation approved",
      { allocation: a },
    );
    op.tx.put("allocations", a);
    r.committed += a.quantity;
    op.event(
      "allocations",
      a,
      "Reserved " +
        a.quantity +
        " units" +
        (shared ? " · proportional split" : ""),
      r.shelterId,
    );
  }
  if (shortage)
    op.event(
      "requests",
      r,
      "Inventory shortage · " + shortage + " still needed",
      coord,
      r.shelterId,
    );
  progress(r);
  op.tx.put("requests", r);
}

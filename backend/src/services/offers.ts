import { z } from "zod";
import {
  campaign,
  offerInput,
  published,
  text,
  donation,
  id,
  type Campaign,
  type Offer,
  type Pickup,
  type Item,
} from "../../../shared/model";
import { row, must, now, list } from "../repositories/store";
import { allowed, check } from "../errors";
import {
  Operation,
  requireVersion,
  requireState,
  coord,
  sku,
} from "./operations";
import { settings } from "./organisation";
export const matches = (a: Item, b: Item) =>
  a.category === b.category &&
  a.supply === b.supply &&
  (!b.size || a.size === b.size);
export async function campaigns(
  op: Operation,
  key: string | undefined,
  action: string | undefined,
  body: unknown,
) {
  op.require(coord);
  const current = key ? await must("campaigns", key) : undefined;
  if (current) {
    requireVersion(current, body);
    requireState(current, "ACTIVE", "PAUSED");
  }
  let c: Campaign;
  if (action && current) {
    const next = z.enum(["pause", "resume", "close"]).parse(action);
    if (next !== "close")
      requireState(current, next === "pause" ? "ACTIVE" : "PAUSED");
    current.status =
      next === "pause" ? "PAUSED" : next === "resume" ? "ACTIVE" : "CLOSED";
    c = current;
  } else {
    const input = campaign.parse(body);
    const org = await settings();
    check(
      org && org.categories.includes(input.category),
      "Complete organisation settings and accept this category first.",
    );
    op.tx.guard("organisation", org);
    if (current && current.offered)
      check(
        matches(input, current) && input.size === current.size,
        "Supply details are locked after contributions.",
      );
    c = {
      ...(current ?? {
        ...row(),
        status: "ACTIVE",
        creator: op.user.id,
        offered: 0,
        collected: 0,
        accepted: 0,
      }),
      ...input,
    };
  }
  op.tx.put("campaigns", c);
  op.event("campaigns", c, "Donation need · " + c.status);
  return c.id;
}
export async function publicNeeds(key?: string) {
  const rows = key
    ? [await must("campaigns", key)]
    : await list("campaigns", "groupKey", "ACTIVE");
  const visible = rows
    .filter(published)
    .map((c) => ({ ...c, creator: undefined }))
    .sort((a, b) => a.due.localeCompare(b.due));
  if (key) check(visible.length, "This need is no longer published.", 404);
  return visible;
}
function save(op: Operation, o: Offer, label: string) {
  o.history.push({ at: now(), label });
  op.tx.put("offers", o);
  op.event("offers", o, label, coord, o.donorId);
}
async function progress(op: Operation, o: Offer, delta: 1 | -1 | 0) {
  if (!o.campaignId) return;
  const c = await must("campaigns", o.campaignId);
  const count = (items: Item[]) =>
    items.reduce((n, l) => n + (matches(l, c) ? l.quantity : 0), 0);
  if (delta === 1)
    check(
      published(c) && count(o.items) > 0,
      "Choose an active need matching at least one item.",
      400,
    );
  o.campaignTitle = c.title;
  c.offered += delta * count(o.items);
  if (o.collected && o.status !== "INSPECTED")
    c.collected += count(o.collected);
  if (o.inspection)
    c.accepted += o.inspection.reduce(
      (n, l, i) =>
        n + (matches(o.collected![i], c) ? l.counts.New + l.counts.Good : 0),
      0,
    );
  op.tx.put("campaigns", c);
}
export async function offers(
  op: Operation,
  key: string | undefined,
  action: string | undefined,
  body: unknown,
) {
  if (!key) {
    op.require("Donor");
    const input = offerInput.parse(body);
    const org = await settings();
    check(
      org &&
        (org.general || input.campaignId) &&
        input.items.every((l) => org.categories.includes(l.category)),
      "Check accepted supplies and select a published need.",
    );
    op.tx.guard("organisation", org);
    const person = await must("users", op.user.id);
    const o: Offer = {
      ...row(),
      ...input,
      donorId: person.id,
      donor: person.name,
      status: "PENDING",
      history: [],
    };
    if (input.method === "Pickup")
      check(org.pickup, "Home pickups are paused.");
    else {
      const p = await op.active("collection-points", input.pointId);
      check(p.publicDrop, "Choose a public drop-off location.");
      o.destination = [p.name, p.address, p.city, p.hours].join(" · ");
    }
    await progress(op, o, 1);
    save(op, o, "Donation submitted");
    return o.id;
  }
  op.require("Donor", coord);
  const o = await must("offers", key);
  allowed(op.user.role === coord || o.donorId === op.user.id);
  requireVersion(o, body);
  if (action === "reply") {
    op.require("Donor");
    requireState(o, "CLARIFY");
    o.reply = z.object({ reply: text }).parse(body).reply;
    o.status = "PENDING";
    save(op, o, "Clarification provided");
  } else {
    requireState(o, "PENDING", "CLARIFY");
    if (action === "cancel") {
      op.require("Donor");
      o.status = "CANCELLED";
      await progress(op, o, -1);
      save(op, o, "Donation cancelled");
    } else {
      op.require(coord);
      if (action === "reject" || action === "clarify") {
        o.reason = z.object({ reason: text }).parse(body).reason;
        o.status = action === "reject" ? "REJECTED" : "CLARIFY";
        if (action === "reject") await progress(op, o, -1);
        save(
          op,
          o,
          action === "reject" ? "Donation declined" : "Clarification requested",
        );
      } else {
        check(action === "accept", "Unknown action.", 400);
        requireState(o, "PENDING");
        const input = z
          .object({
            pointId: id.optional(),
            scheduled: donation.shape.pickupAt.optional(),
          })
          .parse(body);
        const receipt = o.method === "Self-drop";
        const pointId = receipt ? o.pointId : id.parse(input.pointId);
        await op.revise();
        const point = await op.active("collection-points", pointId);
        if (receipt) {
          check(point.publicDrop, "This point no longer accepts drop-offs.");
          o.destination = [
            point.name,
            point.address,
            point.city,
            point.hours,
          ].join(" · ");
        }
        o.scheduled = donation.shape.pickupAt.parse(
          input.scheduled ?? o.scheduled,
        );
        const p: Pickup = {
          ...row(),
          offerId: o.id,
          pointId,
          receipt,
          donor: o.donor,
          status: "OPEN",
          pickupAt: o.scheduled,
          items: o.items.map((l) => ({ ...sku(l), quantity: l.quantity })),
          ...(!receipt
            ? {
                contact: o.contact,
                address: o.address,
                area: o.area,
                city: o.city,
                notes: o.notes,
              }
            : {}),
        };
        o.taskId = p.id;
        o.status = "SCHEDULED";
        delete o.reason;
        const resource = receipt ? "receipts" : "pickups";
        op.tx.put(resource, p);
        op.event(
          resource,
          p,
          receipt ? "Warehouse receipt expected" : "Pickup scheduled",
          receipt ? coord : "Volunteer",
        );
        save(
          op,
          o,
          receipt
            ? "Self-drop approved · bring supplies to the selected warehouse"
            : "Donation accepted · pickup scheduled",
        );
      }
    }
  }
  return key;
}
export async function syncPickup(op: Operation, p: Pickup, action?: string) {
  const o = await must("offers", p.offerId!);
  check(o.taskId === p.id);
  if (action === "collect" || action === "receive") {
    check(
      p.lines!.every(
        (l) => l.pointId === p.pointId && o.items.some((i) => matches(l, i)),
      ),
      "Check the approved items and receiving point.",
      400,
    );
    o.collected = p.lines!.map((l) => ({ ...sku(l), quantity: l.quantity }));
    o.status = p.receipt ? "INSPECTION_PENDING" : "COLLECTED";
    await progress(op, o, 0);
    save(
      op,
      o,
      p.receipt ? "Warehouse received supplies" : "Donation collected",
    );
  } else if (action === "inspect") {
    o.status = "INSPECTED";
    o.inspection = p.inspection!.map(({ quantity, counts }) => ({
      quantity,
      counts,
    }));
    o.accepted = o.inspection.reduce(
      (n, l) => n + l.counts.New + l.counts.Good,
      0,
    );
    await progress(op, o, 0);
    save(op, o, "Inspection completed");
  } else if (action === "submit") {
    o.status = "INSPECTION_PENDING";
    save(op, o, "Warehouse received supplies for inspection");
  } else if (action === "claim") {
    o.status = "ASSIGNED";
    save(op, o, "Volunteer assigned");
  } else if (action === "cancel") {
    o.status = "CANCELLED";
    await progress(op, o, -1);
    save(op, o, "Collection cancelled by coordinator");
  } else if (action === "release" || action === "expire") {
    o.status = "SCHEDULED";
    save(op, o, "Awaiting reassignment");
  }
}

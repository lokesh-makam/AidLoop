import {
  bins,
  type Lot,
  type Part,
  type Offer,
  type Stock,
  type Bin,
  type Allocation,
  type Pickup,
} from "../../../shared/model";
import { get, must, row, now, type Tx } from "../repositories/store";
import { matches } from "./offers";
import { check } from "../errors";
export type Trace = {
  pickup?: Pickup;
  allocation?: Allocation;
  batchId?: string;
  identified?: {
    id: string;
    returned: number;
    lost: number;
    damaged: number;
  }[];
};
function lot(id: string): Lot {
  return {
    id,
    createdAt: now(),
    pending: 0,
    removed: 0,
    available: 0,
    reserved: 0,
    inTransit: 0,
    delivered: 0,
    quarantined: 0,
    damaged: 0,
    rejected: 0,
    lost: 0,
  };
}
export function legacy(s: Stock) {
  const l = lot("legacy");
  for (const k of bins) l[k] = s[k];
  l.createdAt = s.createdAt;
  return {
    ...row(s.id),
    lots: bins.some((k) => s[k]) ? [l] : [],
    unresolved: {},
  };
}
// Embed lots in the versioned stock row so a 20-line mixed inspection fits one transaction.
export class Batches {
  private load(s: Stock) {
    s.ledger ??= legacy(s);
    this.balance(s);
    return s.ledger;
  }
  balance(s: Stock) {
    const ledger = s.ledger!;
    const deliveredPending = Object.values(ledger.unresolved).reduce(
      (n, v) => n + v,
      0,
    );
    const pending = ledger.lots.reduce((n, l) => n + l.pending, 0);
    for (const k of bins) {
      const grouped = ledger.lots.reduce((n, l) => n + l[k], 0);
      const held =
        k === "delivered"
          ? deliveredPending
          : k === "inTransit"
            ? pending - deliveredPending
            : 0;
      check(
        held >= 0 && s[k] === grouped + held,
        "Batch balance changed. Refresh and retry.",
      );
    }
  }
  async dispatch(tx: Tx, s: Stock, parts: Part[], at: string) {
    const ledger = this.load(s);
    for (const p of parts)
      ledger.lots.find((l) => l.id === p.id)!.dispatchedAt = at;
    this.save(tx, s);
  }
  private save(tx: Tx, s: Stock) {
    check(
      Buffer.byteLength(JSON.stringify(s.ledger)) < 350000,
      "Batch history limit reached for this warehouse and supply. Split new receipts between warehouses.",
    );
    tx.put("inventory", s);
  }
  async move(
    tx: Tx,
    s: Stock,
    from: Bin | "collection" | "correction",
    to: Bin | "correction",
    quantity: number,
    trace: Trace = {},
  ) {
    const ledger = this.load(s),
      lots = ledger.lots,
      parts: Part[] = [];
    const { pickup, allocation: a, identified, batchId } = trace;
    const find = (id: string) => {
      const l = lots.find((l) => l.id === id);
      check(l, "Unknown batch.");
      return l;
    };
    const move = (
      l: Lot,
      n: number,
      source: Bin | "collection" | "correction" | "pending" = from,
      dest: Bin | "correction" | "pending" = to,
    ) => {
      if (!n) return;
      if (source !== "collection" && source !== "correction") {
        check(l[source] >= n, "Insufficient " + source + " stock in batch.");
        l[source] -= n;
      }
      if (dest === "correction") l.removed += n;
      else l[dest] += n;
      if (dest === "reserved") l.reservedAt = now();
      if (dest === "inTransit") l.collectedAt = now();
      if (dest === "delivered") l.confirmedAt = now();
      if (dest === to) parts.push({ id: l.id, quantity: n });
    };
    if (from === "collection" || from === "correction") {
      let l = lots.find((l) =>
        pickup ? l.source === pickup.id : l.id === "legacy",
      );
      if (!l) {
        l = pickup
          ? { ...lot(row().id), source: pickup.id, offerId: pickup.offerId }
          : lot("legacy");
        lots.push(l);
      }
      if (to === "quarantined") l.cleaning = (l.cleaning ?? 0) + quantity;
      move(l, quantity);
    } else if (from === "available" || from === "quarantined") {
      if (!a && !batchId && lots.some((l) => l.offerId && l[from] > 0))
        check(
          lots.filter((l) => l[from] > 0).length <= 1,
          "Select the physical batch to adjust.",
          400,
        );
      let left = quantity;
      for (const l of lots) {
        if (!left) break;
        if (batchId && batchId !== l.id) continue;
        const n = Math.min(left, l[from]);
        if (n && from === "quarantined" && l.cleaning) {
          const newlyChecked = Math.min(l.cleaning, n);
          l.cleaning -= newlyChecked;
          if (to === "available" && l.offerId) {
            const o = await must("offers", l.offerId);
            o.accepted = (o.accepted ?? 0) + newlyChecked;
            o.history.push({
              at: now(),
              label: newlyChecked + " units accepted after cleaning",
            });
            tx.put("offers", o);
            tx.put("notifications", {
              ...row(),
              audience: o.donorId,
              resource: "offers",
              entity: o.id,
              message: "Additional supplies accepted after cleaning",
            });
            if (o.campaignId) {
              const c = await must("campaigns", o.campaignId);
              if (matches({ ...s, quantity: n }, c)) {
                c.accepted += newlyChecked;
                tx.put("campaigns", c);
              }
            }
          }
        }
        move(l, n);
        left -= n;
      }
      check(!left, "Insufficient " + from + " stock in selected batches.");
      if (a) a.parts = parts;
    } else {
      check(a, "Allocation required for batch movement.");
      const selected = a.parts ?? [{ id: "legacy", quantity: a.quantity }];
      if (from === "reserved") {
        if (to === "available") {
          let left = quantity;
          for (const p of [...selected].reverse()) {
            const n = Math.min(left, p.quantity);
            move(find(p.id), n);
            left -= n;
            if (a.status !== "RELEASED") p.quantity -= n;
          }
          if (a.parts) a.parts = selected.filter((p) => p.quantity);
        } else for (const p of selected) move(find(p.id), p.quantity);
      } else if (selected.length === 1) move(find(selected[0].id), quantity);
      else {
        // Keep a mixed receipt unattributed until the physical exceptions are identified.
        const held = Object.hasOwn(ledger.unresolved, a.id);
        if (!held && to === "delivered" && quantity === a.quantity) {
          for (const p of selected) move(find(p.id), p.quantity);
        } else {
          if (!held) {
            ledger.unresolved[a.id] = 0;
            for (const p of selected)
              move(find(p.id), p.quantity, "inTransit", "pending");
          }
          if (to === "delivered") ledger.unresolved[a.id] += quantity;
          else {
            check(to === "lost" || to === "damaged" || to === "quarantined");
            const key = to === "quarantined" ? "returned" : to;
            check(
              identified &&
                new Set(identified.map((i) => i.id)).size ===
                  identified.length &&
                identified.every((i) => selected.some((p) => p.id === i.id)) &&
                identified.reduce((n, i) => n + i[key], 0) === quantity,
              "Identify the affected physical batches.",
              400,
            );
            for (const p of selected) {
              const n = identified.find((i) => i.id === p.id)?.[key] ?? 0;
              p.writtenOff = (p.writtenOff ?? 0) + n;
              check(
                p.writtenOff <= p.quantity,
                "Batch amount exceeds dispatched count.",
                400,
              );
              move(find(p.id), n, "pending");
            }
          }
          if (
            ledger.unresolved[a.id] ===
            selected.reduce((n, p) => n + p.quantity - (p.writtenOff ?? 0), 0)
          ) {
            for (const p of selected)
              move(
                find(p.id),
                p.quantity - (p.writtenOff ?? 0),
                "pending",
                "delivered",
              );
            delete ledger.unresolved[a.id];
          }
        }
      }
    }
    this.save(tx, s);
    return parts;
  }
}
export async function tracking(o: Offer) {
  if (!o.taskId || !o.inspection) return [];
  const p = await must(
    o.method === "Self-drop" ? "receipts" : "pickups",
    o.taskId,
  );
  const { stockId, sku } = await import("./operations");
  const keys = new Map(p.lines!.map((l) => [stockId(l.pointId, l), sku(l)]));
  return (
    await Promise.all(
      [...keys].map(async ([id, item]) => {
        const l = (await get("inventory", id))?.ledger?.lots.find(
          (l) => l.offerId === o.id,
        );
        if (!l) return [];
        return [{ ...l, ...item, source: undefined, offerId: undefined }];
      }),
    )
  ).flat();
}

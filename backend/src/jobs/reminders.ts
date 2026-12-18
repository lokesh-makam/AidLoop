import {
  activeNeed,
  finished,
  type Delivery,
  type Need,
  type Pickup,
} from "../../../shared/model";
import { syncPickup } from "../services/offers";
import { list, Tx, row, get } from "../repositories/store";
import { Problem } from "../errors";
import { Operation, coord } from "../services/operations";
const scheduler = { id: "scheduler", role: coord } as const;
export async function reminders(time = Date.now()) {
  const [pickups, deliveries, needs] = await Promise.all([
    list("pickups"),
    list("deliveries"),
    list("requests"),
  ]);
  async function notify(
    resource: "pickups" | "deliveries" | "requests",
    r: Pickup | Delivery | Need,
    action: string,
  ) {
    const key = [action, r.id, "claimedAt" in r ? r.claimedAt : ""].join("/");
    if (await get("keys", key)) return;
    const tx = new Tx();
    tx.guard(resource, r);
    tx.put("keys", row(key));
    const op = new Operation(tx, scheduler);
    if (
      action === "expired" &&
      resource !== "requests" &&
      r.status === "CLAIMED"
    ) {
      op.assignment(resource, r, "expire");
      if ("pickupAt" in r && r.offerId) await syncPickup(op, r, "expire");
      tx.put(resource, r);
    } else
      op.event(
        resource,
        r,
        action,
        coord,
        "volunteerId" in r ? r.volunteerId : undefined,
        "shelterId" in r ? r.shelterId : undefined,
      );
    try {
      await tx.commit();
    } catch (e) {
      if (!(e instanceof Problem && e.status === 409)) throw e;
      console.info("Another operation updated this reminder", r.id);
    }
  }
  for (const t of [...pickups, ...deliveries]) {
    if (finished(t)) continue;
    const resource = "pickupAt" in t ? "pickups" : "deliveries";
    if (t.status === "CLAIMED" && t.expires! <= time)
      await notify(resource, t, "expired");
    else if (Date.parse("pickupAt" in t ? t.pickupAt : t.due) < time)
      await notify(
        resource,
        t,
        resource === "deliveries" ? "Overdue delivery" : "Overdue pickup",
      );
  }
  for (const r of needs)
    if (activeNeed(r) && Date.parse(r.due) - time <= 86400000)
      await notify("requests", r, "Request deadline approaching or overdue");
}

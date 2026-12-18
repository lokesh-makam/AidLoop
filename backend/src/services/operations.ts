import {
  type Resource,
  type Pickup,
  type Delivery,
  type Role,
  type Stock,
  type Bin,
  type Item,
  type User,
  type Need,
  type Row,
} from "../../../shared/model";
import { Batches, type Trace } from "./batches";
import { config } from "../config";
import { check, allowed, Problem } from "../errors";
import { Tx, get, must, row, sha, now } from "../repositories/store";
export function requireVersion(record: Row, body: unknown) {
  check(
    body &&
      typeof body === "object" &&
      "version" in body &&
      body.version === record.version,
    "Record changed. Refresh to see the latest version before saving.",
  );
}
export const coord = "Coordinator";
export const stockId = (pointId: string, i: Omit<Item, "quantity">) =>
  sha(JSON.stringify([pointId, i.category, i.supply, i.size]));
export const sku = (i: Omit<Item, "quantity">) => ({
  category: i.category,
  size: i.size,
  supply: i.supply,
});
export function progress(r: Need) {
  check(
    r.committed >= 0 &&
      r.delivered >= 0 &&
      r.delivered + r.committed <= r.quantity,
    "Invalid request balance.",
  );
  r.status =
    r.delivered === r.quantity
      ? "FULFILLED"
      : r.delivered
        ? "PARTIALLY_DELIVERED"
        : r.committed === r.quantity
          ? "ALLOCATED"
          : r.committed
            ? "PARTIALLY_ALLOCATED"
            : "OPEN";
}
export function transfer(
  s: Stock,
  from: Bin | "collection" | "correction",
  to: Bin | "correction",
  n: number,
) {
  check(
    Number.isSafeInteger(n) && n > 0 && from !== to,
    "Invalid movement.",
    400,
  );
  if (from !== "collection" && from !== "correction") {
    check(s[from] >= n, "Insufficient " + from + " stock.");
    s[from] -= n;
  }
  if (to !== "correction") {
    check(Number.isSafeInteger(s[to] + n));
    s[to] += n;
  }
}
export function requireState(
  record: { status: string },
  ...expected: string[]
) {
  check(
    expected.includes(record.status),
    "Action unavailable in " + record.status + " state.",
  );
}
export class Operation {
  batches = new Batches();
  private cache = new Map<string, Stock>();
  private revision?: Awaited<ReturnType<typeof revision>>;
  constructor(
    public tx: Tx,
    public user: Pick<User, "id" | "role" | "shelterId" | "isOwner">,
  ) {}
  require(...roles: Role[]) {
    allowed(roles.includes(this.user.role));
  }
  async revise() {
    if (this.revision) return this.revision;
    const r = await revision();
    this.tx.put("meta", { ...r, number: r.number + 1 });
    this.revision = r;
    return r;
  }
  async active(kind: "shelters" | "collection-points", id: string) {
    const place = await must(kind, id);
    check(place.active, "Location is inactive.");
    this.tx.guard(kind, place);
    return place;
  }
  event(
    resource: Resource | "offers" | "campaigns" | "receipts",
    r: Row & { shelterId?: string; volunteerId?: string },
    action: string,
    ...audiences: (string | undefined)[]
  ) {
    const { shelterId, volunteerId, id: entity } = r;
    this.tx.put("audit", {
      ...row(),
      actor: this.user.id,
      resource,
      entity,
      action,
      shelterId,
      volunteerId,
    });
    for (const audience of new Set(audiences))
      if (audience)
        this.tx.put("notifications", {
          ...row(),
          resource,
          entity,
          message: action,
          audience,
        });
  }
  async move(
    s: Stock,
    source: Parameters<typeof transfer>[1],
    destination: Parameters<typeof transfer>[2],
    quantity: number,
    entity: string,
    reason: string,
    trace?: Trace,
  ) {
    await this.revise();
    const parts = await this.batches.move(
      this.tx,
      s,
      source,
      destination,
      quantity,
      trace,
    );
    transfer(s, source, destination, quantity);
    this.batches.balance(s);
    this.tx.put("inventory", s);
    this.tx.put("movements", {
      ...row(),
      stockId: s.id,
      parts,
      pointId: s.pointId,
      ...sku(s),
      quantity,
      source,
      destination,
      entity,
      reason,
      actor: this.user.id,
    });
  }
  async stock(id: string, initial?: { pointId: string } & Item) {
    let s = this.cache.get(id);
    if (!s) {
      s = await get("inventory", id);
      if (!s && initial)
        s = {
          ...row(id),
          pointId: initial.pointId,
          ...sku(initial),
          available: 0,
          reserved: 0,
          inTransit: 0,
          quarantined: 0,
          rejected: 0,
          delivered: 0,
          lost: 0,
          damaged: 0,
        };
      check(s, "Unknown stock.", 404);
      this.cache.set(id, s);
    }
    return s;
  }
  assignment(
    resource: "pickups" | "deliveries",
    task: Pickup | Delivery,
    action: string,
  ) {
    const who = task.volunteerId;
    if (action === "claim") {
      this.require("Volunteer");
      requireState(task, "OPEN");
      task.status = "CLAIMED";
      task.claimedAt = now();
      task.volunteerId = this.user.id;
      task.expires = Date.now() + config.CLAIM_MINUTES * 60000;
      this.event(
        resource,
        task,
        resource === "pickups" ? "Pickup assigned" : "Delivery assigned",
        coord,
        this.user.id,
        "shelterId" in task ? task.shelterId : undefined,
      );
    } else if (
      action === "release" ||
      (action === "expire" && this.user.id === "scheduler")
    ) {
      allowed(this.user.role === coord || who === this.user.id);
      requireState(task, "CLAIMED");
      this.event(
        resource,
        task,
        action === "expire" ? "Assignment expired" : "Assignment released",
        coord,
        who,
      );
      task.status = "OPEN";
      delete task.expires;
      delete task.volunteerId;
      delete task.claimedAt;
    } else throw new Problem(404, "Unknown assignment action.");
  }
  assigned(t: Pickup | Delivery) {
    this.require("Volunteer");
    allowed(t.volunteerId === this.user.id);
    check(
      t.status !== "CLAIMED" || Number(t.expires) > Date.now(),
      "Claim expired.",
    );
  }
}
export async function revision() {
  return (await get("meta", "plan")) ?? { ...row("plan"), number: 0 };
}

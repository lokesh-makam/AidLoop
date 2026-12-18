import {
  approved,
  type User,
  type Records,
  type Resource,
  type Notice,
  type Pickup,
  finished,
  reducing,
  type Delivery,
  type Place,
} from "../../../shared/model";
import { get, list, must, row, type Tx } from "../repositories/store";
import { publicUser } from "../auth/password";
import { allowed, check } from "../errors";
export function audiences(u: User) {
  if (!approved(u) || u.role === "Donor") return [u.id];
  return [u.id, u.role === "Shelter" ? u.shelterId! : u.role];
}
export async function notifications(user: User) {
  const marker = await get("reads", user.id);
  const notices = (
    await Promise.all(
      audiences(user).map((a) => list("notifications", "owner", a)),
    )
  ).flat();
  const read = new Set(
    (await list("reads", "owner", user.id)).map((r) => r.id),
  );
  return notices.map((n) => ({
    ...n,
    message: user.role === "Volunteer" ? safeEvent(n.message) : n.message,
    read:
      !!(marker && marker.createdAt >= n.createdAt) ||
      read.has(user.id + "/" + n.id),
  }));
}
export async function mark(tx: Tx, user: User, key: string) {
  const prior = await get(
    "reads",
    key === "all" ? user.id : user.id + "/" + key,
  );
  if (key === "all") {
    tx.put("reads", { ...row(user.id), version: prior?.version ?? 0 });
  } else {
    const notice: Notice = await must("notifications", key);
    allowed(audiences(user).includes(notice.audience));
    if (!prior)
      tx.put("reads", { ...row(user.id + "/" + key), audience: user.id });
  }
  return key;
}
export const resources = [
  "pickups",
  "collection-points",
  "requests",
  "shelters",
  "inventory",
  "movements",
  "deliveries",
  "allocations",
  "discrepancies",
  "users",
  "audit",
  "notifications",
] as const;
function safeEvent(action: string) {
  return action.startsWith("Inspection adjusted")
    ? "Inspection adjusted"
    : action.startsWith("Custody transferred")
      ? "Custody transferred"
      : action.startsWith("Discrepancy ·")
        ? "Discrepancy updated"
        : action;
}
function privateAccess(u: User, t: Pickup | Delivery) {
  return (
    t.volunteerId === u.id &&
    !finished(t) &&
    (t.status !== "CLAIMED" || Number(t.expires) > Date.now())
  );
}
function publicPlace(p: Place): Place {
  return {
    id: p.id,
    name: p.name,
    city: p.city,
    active: p.active,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    version: p.version,
    address: "",
    contact: "",
    contactPerson: "",
  };
}
async function volunteerWork(user: User) {
  const [points, locations, deliveries, pickups] = await Promise.all([
    list("collection-points"),
    list("shelters"),
    list("deliveries"),
    list("pickups"),
  ]);
  const sources = new Set(points.filter((p) => p.active).map((p) => p.id));
  const destinations = new Set(
    locations.filter((p) => p.active).map((p) => p.id),
  );
  const pending = new Set(
    deliveries.some((d) => d.status === "OPEN")
      ? (await list("requests")).filter(reducing).map((r) => r.id)
      : [],
  );
  const visible = deliveries.filter(
    (d) =>
      d.volunteerId === user.id ||
      (d.status === "OPEN" &&
        sources.has(d.pointId) &&
        destinations.has(d.shelterId) &&
        !pending.has(d.requestId)),
  );
  const relevant = new Set(visible.map((d) => d.shelterId));
  const active = visible.filter((d) => privateAccess(user, d));
  const receiving = pickups.some(
    (p) => privateAccess(user, p) && p.status === "CLAIMED",
  );
  const assigned = new Set(active.map((d) => d.shelterId));
  const shelters = locations
    .filter((p) => relevant.has(p.id))
    .map((p) => (assigned.has(p.id) ? p : publicPlace(p)));
  return {
    deliveries: visible.map((d) =>
      privateAccess(user, d)
        ? d
        : { ...d, notes: undefined, followup: undefined },
    ),
    shelters,
    pickups,
    "collection-points": points.map((p) =>
      (receiving && p.active) || active.some((d) => d.pointId === p.id)
        ? p
        : publicPlace(p),
    ),
  };
}
export async function view(
  user: User,
  k: Resource,
  work?: Awaited<ReturnType<typeof volunteerWork>>,
): Promise<Records[Resource][]> {
  const admin = user.role === "Coordinator";
  const volunteer = user.role === "Volunteer";
  const shelter = user.role === "Shelter" ? user.shelterId : undefined;
  if (k === "notifications") return notifications(user);
  allowed(approved(user) && user.role !== "Donor");
  if (k === "users") {
    allowed(admin);
    return (await list(k)).map(publicUser);
  }
  if (admin && k === "inventory")
    return (await list("inventory")).map((s) => ({ ...s, ledger: undefined }));
  if (admin) return list(k);
  switch (k) {
    case "audit":
      return (await list(k))
        .filter((e) =>
          shelter
            ? e.shelterId === shelter
            : e.actor === user.id || e.volunteerId === user.id,
        )
        .map((e) => (volunteer ? { ...e, action: safeEvent(e.action) } : e));
    case "pickups":
      allowed(volunteer);
      return (work?.pickups ?? (await list(k)))
        .filter((p) => p.status === "OPEN" || p.volunteerId === user.id)
        .map((p): Pickup => {
          if (privateAccess(user, p))
            return p.offerId && p.status !== "CLAIMED"
              ? {
                  ...p,
                  donor: undefined,
                  contact: undefined,
                  address: undefined,
                  notes: undefined,
                }
              : p;
          return {
            id: p.id,
            createdAt: p.createdAt,
            updatedAt: p.updatedAt,
            version: p.version,
            items: p.items,
            status: p.status,
            pickupAt: p.pickupAt,
            area: p.area,
            city: p.city,
            volunteerId: p.volunteerId,
            claimedAt: p.claimedAt,
            expires: p.expires,
            lines:
              p.status === "COMPLETED"
                ? p.lines?.map((l) => ({ ...l, notes: "" }))
                : undefined,
          };
        });
    case "requests":
    case "allocations":
    case "discrepancies":
      allowed(shelter);
      return (
        await list(k, k === "allocations" ? "groupKey" : "owner", shelter)
      ).filter((r) => r.shelterId === shelter);
    case "deliveries":
      if (volunteer) return (work ?? (await volunteerWork(user))).deliveries;
      allowed(shelter);
      return (await list(k, "groupKey", shelter)).filter(
        (d) => d.shelterId === shelter,
      );
    case "shelters": {
      if (shelter) return [await must(k, shelter)];
      allowed(volunteer);
      return (work ?? (await volunteerWork(user))).shelters;
    }
    case "collection-points": {
      if (volunteer)
        return (work ?? (await volunteerWork(user)))["collection-points"];
      allowed(shelter);
      const ids = new Set(
        (await list("allocations", "groupKey", shelter))
          .filter((a) => a.shelterId === shelter)
          .map((a) => a.pointId),
      );
      return (await list(k)).filter((p) => ids.has(p.id));
    }
    default:
      allowed(false);
      return [];
  }
}
export async function snapshot(user: User) {
  const work =
    user.role === "Volunteer" ? await volunteerWork(user) : undefined;
  const data = await Promise.all(
    resources.map(async (k) => {
      const restricted =
        user.role === "Donor"
          ? k !== "notifications"
          : user.role !== "Coordinator" &&
            (["users", "inventory", "movements"].includes(k) ||
              (user.role === "Volunteer"
                ? ["requests", "allocations", "discrepancies"].includes(k)
                : k === "pickups"));
      const records =
        restricted || k === "movements" || k === "audit"
          ? []
          : await view(user, k, work);
      return [
        k,
        records.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      ];
    }),
  );
  return {
    ...Object.fromEntries(data),
    receipts: user.role === "Coordinator" ? await list("receipts") : [],
  };
}
export function resource(input: string): Resource {
  const key = resources.find((k) => k === input);
  check(key, "Unknown resource.", 404);
  return key;
}

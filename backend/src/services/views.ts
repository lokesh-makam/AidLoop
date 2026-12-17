import {
  type User,
  type Records,
  type Resource,
  type Notice,
  type Pickup,
  finished,
} from "../../../shared/model";
import { get, list, must, row, type Tx } from "../repositories/store";
import { publicUser } from "../auth/password";
import { allowed, check } from "../errors";
export function audiences(u: User) {
  return [u.id, u.shelterId ?? u.role];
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
export async function view(
  user: User,
  k: Resource,
): Promise<Records[Resource][]> {
  const admin = user.role === "Coordinator";
  const volunteer = user.role === "Volunteer";
  const shelter = user.shelterId;
  if (k === "notifications") return notifications(user);
  if (k === "users") {
    allowed(admin);
    return (await list(k)).map(publicUser);
  }
  if (admin) return list(k);
  switch (k) {
    case "audit":
      return (await list(k)).filter((e) =>
        shelter
          ? e.shelterId === shelter
          : e.actor === user.id || e.volunteerId === user.id,
      );
    case "pickups":
      allowed(volunteer);
      return (await list(k))
        .filter((p) => p.status === "OPEN" || p.volunteerId === user.id)
        .map((p): Pickup => {
          if (p.volunteerId === user.id) return p;
          return {
            id: p.id,
            createdAt: p.createdAt,
            updatedAt: p.updatedAt,
            version: p.version,
            items: p.items,
            status: p.status,
            pickupAt: p.pickupAt,
            notes: "",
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
      return (
        shelter ? await list(k, "groupKey", shelter) : await list(k)
      ).filter((d) =>
        shelter
          ? d.shelterId === shelter
          : d.status === "OPEN" || d.volunteerId === user.id,
      );
    case "shelters": {
      if (shelter) return [await must(k, shelter)];
      const deliveries = (await list("deliveries")).filter(
        (d) => d.volunteerId === user.id || d.status === "OPEN",
      );
      return (await list(k))
        .filter((p) => deliveries.some((d) => d.shelterId === p.id))
        .map((p) =>
          deliveries.some(
            (d) =>
              d.shelterId === p.id && d.volunteerId === user.id && !finished(d),
          )
            ? p
            : {
                ...p,
                contact: "",
                contactPerson: "",
                address: "",
                latitude: undefined,
                longitude: undefined,
              },
        );
    }
    case "collection-points": {
      if (volunteer) return list(k);
      const ids = new Set(
        (await list("allocations"))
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
  const data = await Promise.all(
    resources.map(async (k) => {
      const restricted =
        user.role !== "Coordinator" &&
        (["users", "inventory", "movements"].includes(k) ||
          (user.role === "Volunteer"
            ? ["requests", "allocations", "discrepancies"].includes(k)
            : k === "pickups"));
      const records = restricted ? [] : await view(user, k);
      return [
        k,
        records.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      ];
    }),
  );
  return Object.fromEntries(data);
}
export function resource(input: string): Resource {
  const key = resources.find((k) => k === input);
  check(key, "Unknown resource.", 404);
  return key;
}

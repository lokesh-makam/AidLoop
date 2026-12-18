import { z } from "zod";
export const categories = [
  "Blankets",
  "Jackets",
  "Sweaters",
  "Gloves",
  "Caps",
  "Socks",
  "Other",
] as const;
export const conditions = ["New", "Good", "Needs cleaning", "Damaged"] as const;
export const priorities = ["Critical", "High", "Normal"] as const;
export const text = z.string().trim().min(1).max(160);
export const notes = z.string().trim().max(1500).default("");
export const count = z.number().int().positive().max(1000000);
export const id = z.string().min(1).max(160);
export const password = z
  .string()
  .min(12)
  .max(128)
  .regex(/\S/, "Password cannot be blank.");
const contact = text.refine(
  (v) =>
    z.email().safeParse(v).success ||
    (/^\+?[\d() .-]+$/.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, ""))),
  "Enter an email address or phone number with 7–15 digits.",
);
export const login = z.object({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(1).max(128),
});
export const account = login.extend({
  name: text,
  password,
  role: z.enum(["Volunteer", "Shelter"]),
  shelterId: id.optional(),
});
export const place = z.object({
  name: text,
  address: text,
  city: text,
  contactPerson: text,
  contact,
  active: z.boolean(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});
export const point = place.extend({ postalCode: text, hours: text });
export const item = z
  .object({
    category: z.enum(categories),
    size: z.string().trim().max(50).toUpperCase().default(""),
    supply: z.string().trim().max(80).toLowerCase().default(""),
    quantity: count,
  })
  .refine(
    (i) => (i.category === "Other" ? !!i.supply : !i.supply),
    "Specify a supply name only for Other",
  );
export const line = item.safeExtend({
  condition: z.enum(conditions),
  pointId: id,
  notes,
});
export const donation = z.object({
  donor: text,
  area: text.optional(),
  city: text.optional(),
  contact,
  address: text,
  pickupAt: z.iso
    .datetime()
    .refine((v) => Date.parse(v) > Date.now(), "Select a future pickup time."),
  items: z.array(item).min(1).max(20),
  notes,
});
export const request = item.safeExtend({
  priority: z.enum(priorities),
  due: z.iso
    .datetime()
    .refine((v) => Date.parse(v) > Date.now(), "Select a future deadline."),
  notes,
});
export const bins = [
  "available",
  "reserved",
  "inTransit",
  "quarantined",
  "delivered",
  "rejected",
  "lost",
  "damaged",
] as const;
export type Bin = (typeof bins)[number];
export type Role = "Coordinator" | "Volunteer" | "Shelter";
export type Row = {
  id: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};
export type User = Row & {
  role: Role;
  name: string;
  email: string;
  shelterId?: string;
  active: boolean;
};
export type Place = Row &
  z.infer<typeof place> & { hours?: string; postalCode?: string };
export type Item = z.infer<typeof item>;
export type Line = z.infer<typeof line>;
export type Task = Row & {
  volunteerId?: string;
  claimedAt?: string;
  expires?: number;
  notes?: string;
};
export type Inspection = {
  quantity: number;
  reason?: string;
  counts: Record<(typeof conditions)[number], number>;
};
export type Pickup = Task &
  Partial<
    Pick<
      z.infer<typeof donation>,
      "donor" | "area" | "city" | "address" | "contact"
    >
  > & {
    pickupAt: string;
    items: Item[];
    lines?: Line[];
    inspection?: Inspection[];
    status:
      | "OPEN"
      | "CLAIMED"
      | "COLLECTED"
      | "INSPECTION_PENDING"
      | "COMPLETED"
      | "CANCELLED";
  };
export type Stock = Row &
  Omit<Item, "quantity"> & { pointId: string } & Record<Bin, number>;
export type Need = Row &
  z.infer<typeof request> & {
    batchId?: string;
    shelterId: string;
    committed: number;
    delivered: number;
    status:
      | "PENDING"
      | "OPEN"
      | "PARTIALLY_ALLOCATED"
      | "ALLOCATED"
      | "PARTIALLY_DELIVERED"
      | "FULFILLED"
      | "CANCELLED"
      | "REJECTED";
    change?: {
      quantity: number;
      reason: string;
      additionalShortage?: number;
      affected?: { id: string; deliveryId?: string; quantity: number }[];
    };
    declined?: string;
  };
export type Allocation = Row &
  Item & {
    requestId: string;
    shelterId: string;
    pointId: string;
    stockId: string;
    deliveryId?: string;
    status: "RESERVED" | "IN_TRANSIT" | "CLOSED" | "RELEASED";
    delivered: number;
    writtenOff?: number;
  };
export type Delivery = Task &
  Item & {
    allocationId: string;
    requestId: string;
    shelterId: string;
    pointId: string;
    due: string;
    received: number;
    writtenOff?: number;
    followup?: { issueId: string; quantity: number };
    status:
      | "OPEN"
      | "CLAIMED"
      | "COLLECTED"
      | "OUT_FOR_DELIVERY"
      | "AWAITING_CONFIRMATION"
      | "DELIVERED"
      | "CANCELLED"
      | "DISCREPANCY_PENDING"
      | "RETURNED"
      | "RESOLVED";
  };
export type Discrepancy = Row &
  Item & {
    deliveryId: string;
    shelterId: string;
    status: "PENDING" | "RESOLVED";
    remaining?: number;
    history?: {
      actor: string;
      at: string;
      reason: string;
      quantities: Record<string, number>;
    }[];
    resolution?: string;
    reason?: string;
  };
export type Movement = Row &
  Item & {
    source: string;
    destination: string;
    stockId: string;
    pointId: string;
    entity: string;
    actor: string;
    reason: string;
  };
export type EventRow = Row & {
  entity: string;
  resource: string;
  actor: string;
  action: string;
  shelterId?: string;
  volunteerId?: string;
};
export type Notice = Row & {
  message: string;
  resource: string;
  entity: string;
  audience: string;
  read?: boolean;
};
export type Proposal = {
  need: Need;
  sources: {
    stockId: string;
    pointId: string;
    quantity: number;
    reason: string;
  }[];
  shortage: number;
  deferred: number;
  slots: number;
  token: string;
  declined: boolean;
};
export type Records = {
  users: User;
  shelters: Place;
  "collection-points": Place;
  pickups: Pickup;
  inventory: Stock;
  requests: Need;
  allocations: Allocation;
  deliveries: Delivery;
  discrepancies: Discrepancy;
  movements: Movement;
  audit: EventRow;
  notifications: Notice;
};
export type Resource = keyof Records;
export const label = (i: Pick<Item, "supply" | "category" | "size">) =>
  [i.supply || i.category, i.size].filter(Boolean).join(" · ");
export const reservationLimit = 10;
export const pendingDemand = (r: Need) =>
  r.status === "PENDING"
    ? r.quantity
    : Math.max(0, (r.change?.quantity ?? 0) - r.quantity);
export const outstanding = (r: Need) =>
  activeNeed(r) ? r.quantity - r.delivered : 0;
export const unallocated = (r: Need) =>
  Math.max(0, outstanding(r) - r.committed);
export const reducing = (r: Need) =>
  !!r.change && r.change.quantity < r.quantity;
export const receiptLimit = (d: Delivery) =>
  d.followup
    ? d.received + d.followup.quantity
    : d.quantity - (d.writtenOff ?? 0);

export const activeNeed = (r: Need) =>
  !["FULFILLED", "CANCELLED", "REJECTED", "PENDING"].includes(r.status);
export const finished = (t: Pickup | Delivery) =>
  ["COMPLETED", "DELIVERED", "RETURNED", "RESOLVED", "CANCELLED"].includes(
    t.status,
  );
export const ref = (id: string) => id.slice(0, 8).toUpperCase();

export function responsibilities(
  kind: "users" | "collection-points" | "shelters",
  id: string,
  data: Pick<
    { [K in Resource]: Records[K][] },
    | "users"
    | "deliveries"
    | "pickups"
    | "requests"
    | "allocations"
    | "discrepancies"
  >,
) {
  const user =
    kind === "users" ? data.users.find((u) => u.id === id) : undefined;
  const shelter = kind === "shelters" ? id : user?.shelterId;
  const point = kind === "collection-points" ? id : undefined;
  const volunteer = user?.role === "Volunteer" ? id : undefined;
  const tasks = data.deliveries.filter(
    (d) =>
      !finished(d) &&
      ((d.volunteerId === volunteer && !!volunteer) ||
        d.shelterId === shelter ||
        d.pointId === point),
  );
  const pickups = data.pickups.filter(
    (p) =>
      !finished(p) &&
      (volunteer
        ? p.volunteerId === volunteer
        : point && p.lines?.some((l) => l.pointId === point)),
  );
  const active = data.allocations.filter((a) =>
    volunteer
      ? tasks.some((d) => d.allocationId === a.id)
      : a.shelterId === shelter || a.pointId === point,
  );
  const count = (state: string) =>
    active
      .filter((a) => a.status === state)
      .reduce((n, a) => n + a.quantity - a.delivered - (a.writtenOff ?? 0), 0);
  const transit = count("IN_TRANSIT");
  const inspections = pickups.filter((p) =>
    ["COLLECTED", "INSPECTION_PENDING"].includes(p.status),
  ).length;
  const issues = data.discrepancies.filter(
    (i) => i.status === "PENDING" && tasks.some((d) => d.id === i.deliveryId),
  ).length;
  const backup =
    kind === "users" &&
    shelter &&
    data.users.some((u) => u.active && u.id !== id && u.shelterId === shelter);
  const pending = data.requests.filter(
    (r) => r.shelterId === shelter && (r.status === "PENDING" || r.change),
  ).length;
  const assignments =
    tasks.filter((d) => d.volunteerId).length + pickups.length;
  const blocked = volunteer
    ? tasks.length > 0 || pickups.some((p) => p.status !== "INSPECTION_PENDING")
    : !backup && (transit > 0 || issues > 0 || inspections > 0);
  return {
    pending,
    assignments,
    reserved: count("RESERVED"),
    transit,
    inspections,
    issues,
    blocked,
  };
}

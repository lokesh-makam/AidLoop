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
export const point = place.extend({
  publicDrop: z.boolean().optional(),
  postalCode: text,
  hours: text,
});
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
export const roles = ["Coordinator", "Volunteer", "Shelter", "Donor"] as const;
export type Role = (typeof roles)[number];
export const phone = text.refine(
  (v) => /^\+?[\d() .-]+$/.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, "")),
  "Enter a phone number with 7–15 digits.",
);
export const organisation = z.object({
  name: text,
  description: notes.unwrap().min(1),
  email: login.shape.email,
  phone,
  city: text,
  areas: text,
  categories: z.array(z.enum(categories)).min(1).max(categories.length),
  pickup: z.boolean(),
  general: z.boolean(),
});
export type Organisation = z.infer<typeof organisation> & Row;
export const joinRoles = ["donor", "volunteer", "shelter"] as const;
const basics = { name: text, phone, city: text };
export const profiles = {
  donor: z.strictObject({ ...basics, locality: notes }),
  volunteer: z.strictObject({
    ...basics,
    localities: text,
    availability: notes,
    transport: notes,
  }),
  shelter: z
    .strictObject({
      ...basics,
      shelterName: text,
      shelterType: text,
      address: text,
      latitude: place.shape.latitude,
      longitude: place.shape.longitude,
      information: notes,
    })
    .refine(
      (v) => (v.latitude === undefined) === (v.longitude === undefined),
      "Enter both coordinates.",
    ),
};
export const newPassword = z
  .strictObject({ password, confirm: password })
  .refine((v) => v.confirm === v.password, "Passwords do not match.");
export const registration = (kind: (typeof joinRoles)[number]) =>
  z
    .strictObject({
      email: login.shape.email,
      password,
      confirm: password,
      profile: profiles[kind],
    })
    .refine((v) => v.confirm === v.password, "Passwords do not match.");
export const approved = (u: Pick<User, "approval">) =>
  u.approval === undefined || u.approval === "APPROVED";
export type Row = {
  id: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};
export type User = Row & {
  role: Role;
  isOwner?: boolean;
  demo?: boolean;
  approval?: "PENDING" | "CHANGES_REQUESTED" | "REJECTED" | "APPROVED";
  profile?: z.infer<(typeof profiles)[keyof typeof profiles]>;
  decision?: { reason?: string; by: string; at: string };
  name: string;
  email: string;
  shelterId?: string;
  active: boolean;
};
export type Place = Row &
  z.infer<typeof place> & {
    publicDrop?: boolean;
    hours?: string;
    postalCode?: string;
  };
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
    offerId?: string;
    pointId?: string;
    receipt?: boolean;
    pointRequestedAt?: string;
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
export const campaign = item.safeExtend({
  title: text,
  area: text,
  description: notes.unwrap().min(1),
  priority: z.enum(priorities),
  due: request.shape.due,
});
export type Campaign = Row &
  z.infer<typeof campaign> & {
    creator?: string;
    status: "ACTIVE" | "PAUSED" | "CLOSED";
    offered: number;
    collected: number;
    accepted: number;
  };
export const remaining = (c: Campaign) => Math.max(0, c.quantity - c.accepted);
export const published = (c: Campaign) =>
  c.status === "ACTIVE" && Date.parse(c.due) > Date.now();
export const offerLine = item.safeExtend({
  condition: z.enum(conditions),
  notes,
});
const offerInfo = {
  items: z.array(offerLine).min(1).max(12),
  campaignId: id.optional(),
  scheduled: donation.shape.pickupAt,
};
export const offerInput = z.discriminatedUnion("method", [
  z.strictObject({
    ...offerInfo,
    method: z.literal("Pickup"),
    contact: phone,
    city: text,
    area: text,
    address: text,
    notes,
  }),
  z.strictObject({ ...offerInfo, method: z.literal("Self-drop"), pointId: id }),
]);
export type Offer = Row &
  z.infer<typeof offerInput> & {
    donorId: string;
    donor: string;
    campaignTitle?: string;
    reason?: string;
    reply?: string;
    taskId?: string;
    destination?: string;
    status:
      | "PENDING"
      | "CLARIFY"
      | "REJECTED"
      | "CANCELLED"
      | "SCHEDULED"
      | "ASSIGNED"
      | "COLLECTED"
      | "INSPECTION_PENDING"
      | "INSPECTED";
    history: { at: string; label: string }[];
    collected?: Item[];
    inspection?: Inspection[];
    accepted?: number;
  };
export type Part = { id: string; quantity: number; writtenOff?: number };
export type Lot = Record<Bin, number> & {
  id: string;
  source?: string;
  offerId?: string;
  cleaning?: number;
  createdAt: string;
  pending: number;
  removed: number;
  reservedAt?: string;
  collectedAt?: string;
  dispatchedAt?: string;
  confirmedAt?: string;
};
export type Ledger = Row & { lots: Lot[]; unresolved: Record<string, number> };
export const batchRef = (id: string) =>
  id === "legacy" ? "Unattributed" : "B-" + id.slice(0, 12).toUpperCase();
export type Stock = Row &
  Omit<Item, "quantity"> & { pointId: string; ledger?: Ledger } & Record<
    Bin,
    number
  >;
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
    parts?: Part[];
    deliveryId?: string;
    status: "RESERVED" | "IN_TRANSIT" | "CLOSED" | "RELEASED";
    delivered: number;
    writtenOff?: number;
  };
export type Delivery = Task &
  Item & {
    parts?: Part[];
    dispatchedAt?: string;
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
    parts?: Part[];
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
export type ReservationSource = {
  stockId: string;
  pointId: string;
  quantity: number;
  reason: string;
};
export type SplitPlan = {
  token: string;
  lines: { requestId: string; sources: ReservationSource[] }[];
};
export type Proposal = {
  split?: SplitPlan;
  need: Need;
  eligible?: { pointId: string; available: number; km?: number }[];
  sources: ReservationSource[];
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
        : point &&
          (p.pointId === point || p.lines?.some((l) => l.pointId === point))),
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

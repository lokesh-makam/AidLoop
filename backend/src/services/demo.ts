import { randomBytes, randomUUID } from "node:crypto";
import type { Express, CookieOptions } from "express";
import { z } from "zod";
import {
  roles,
  organisation,
  point,
  place,
  type Role,
  type User,
} from "../../../shared/model";
import {
  demoScope,
  Tx,
  sha,
  rate,
  now,
  get,
  list,
  row,
  purgeDemo,
  type DemoSession,
} from "../repositories/store";
import { allowed, check } from "../errors";
import { Operation } from "./operations";
import { pickups } from "./collection";
import { campaigns, offers } from "./offers";
import { requests, allocations } from "./requests";
import { recommendations } from "./planner";
import { deliveries } from "./deliveries";

async function seed() {
  const tx = new Tx();
  const city = "Delhi";
  const contact = "desk@example.org";
  const location = {
    city,
    contact,
    active: true,
    contactPerson: "Relief desk",
  };
  const points = [
    [
      "Central Collection Centre",
      "Community hall, Karol Bagh",
      "110005",
      28.65,
      77.19,
    ],
    [
      "North Collection Centre",
      "Supply depot, Model Town",
      "110009",
      28.71,
      77.19,
    ],
    [
      "Community Donation Point",
      "Community hall, Lajpat Nagar",
      "110024",
      28.57,
      77.24,
    ],
  ] as const;
  const warehouses = points.map(
    ([name, address, postalCode, latitude, longitude]) => ({
      ...row(),
      ...point.parse({
        ...location,
        name,
        address,
        postalCode,
        latitude,
        longitude,
        hours: "09:00–18:00",
        publicDrop: true,
      }),
    }),
  );
  const sites = [
    ["Nayi Disha Shelter", "Relief block, Paharganj", 28.64, 77.21],
    ["Yamuna Night Shelter", "Community block, Kashmere Gate", 28.67, 77.23],
    ["Udaan Shelter", "Relief block, Civil Lines", 28.68, 77.22],
  ] as const;
  const shelters = sites.map(([name, address, latitude, longitude]) => ({
    ...row(),
    ...place.parse({ ...location, name, address, latitude, longitude }),
  }));
  for (const p of warehouses) tx.put("collection-points", p);
  for (const s of shelters) tx.put("shelters", s);
  function person(role: Role, name: string, shelter = shelters[0]) {
    const user = {
      ...row(),
      name,
      role,
      active: true,
      epoch: 1,
      email: name.toLowerCase() + "@example.org",
      shelterId: role === "Shelter" ? shelter.id : undefined,
      profile:
        role === "Donor"
          ? {
              name,
              phone: "+91000000000" + (name === "Diya" ? "1" : "2"),
              city,
              locality: name === "Diya" ? "Karol Bagh" : "Model Town",
            }
          : undefined,
    };
    tx.put("users", user);
    return user;
  }
  const c = person("Coordinator", "Neha"),
    s = person("Shelter", "Ravi"),
    v = person("Volunteer", "Kabir"),
    d = person("Donor", "Diya"),
    second = person("Donor", "Meera");
  person("Volunteer", "Aditi");
  person("Volunteer", "Arjun");
  const neighbors = [
    person("Shelter", "Isha", shelters[1]),
    person("Shelter", "Aman", shelters[2]),
  ];
  tx.put("organisation", {
    ...row("profile"),
    ...organisation.parse({
      name: "Sahaay Winter Relief",
      city,
      phone: "+910000000000",
      email: contact,
      description: "Fictional winter relief team serving Delhi shelters.",
      areas: "Central, North and South Delhi",
      pickup: true,
      general: true,
      categories: [
        "Blankets",
        "Jackets",
        "Gloves",
        "Socks",
        "Sweaters",
        "Caps",
      ],
    }),
  });
  await tx.commit();
  async function run<T>(m: User, fn: (op: Operation) => Promise<T>) {
    const op = new Operation(new Tx(), m);
    const result = await fn(op);
    await op.tx.commit();
    return result;
  }
  const future = (days: number) =>
    new Date(Date.now() + days * 86400000).toISOString();
  for (const category of ["Blankets", "Gloves"])
    await run(c, (op) =>
      campaigns(op, undefined, undefined, {
        title: category + " for cold nights",
        description: "Help restock shelter supplies for the winter.",
        quantity: 60,
        area: city,
        priority: "High",
        due: future(9),
        category,
      }),
    );
  // Use the same offer, custody and inspection transactions as a live donation.
  async function intake(
    donor: typeof d,
    category: string,
    quantity: number,
    stage: "pending" | "open" | "inspection" | "inspected",
    pointId: string,
    cleaning = 0,
    damaged = 0,
  ) {
    // The guided donor and shelter leave size blank. Keep these lots distinct.
    const item = {
      category,
      quantity,
      size: category === "Blankets" ? "SINGLE" : "",
      condition: "Good",
    };
    const { phone, locality } = donor.profile!;
    const early = stage === "inspection" || stage === "inspected";
    const offer = await run(donor, (op) =>
      offers(op, undefined, undefined, {
        items: [item],
        method: "Pickup",
        city,
        contact: phone,
        area: locality,
        address: "Community room, Block B, " + locality,
        scheduled: future(early ? 1 / 24 : 1),
        notes: early ? "Donor agreed to early collection." : "",
      }),
    );
    if (stage === "pending") return;
    await run(c, (op) => offers(op, offer, "accept", { version: 1, pointId }));
    if (stage === "open") return;
    const id = (await get("offers", offer))!.taskId!;
    await run(v, (op) => pickups(op, id, "claim", {}));
    await run(v, (op) =>
      pickups(op, id, "collect", { lines: [{ ...item, pointId }] }),
    );
    await run(v, (op) => pickups(op, id, "submit", {}));
    if (stage === "inspection") return;
    await run(c, (op) =>
      pickups(op, id, "inspect", {
        inspection: [
          {
            quantity,
            counts: {
              Good: quantity - cleaning - damaged,
              New: 0,
              Damaged: damaged,
              "Needs cleaning": cleaning,
            },
          },
        ],
      }),
    );
  }
  const [central, north, community] = warehouses;
  await intake(d, "Gloves", 40, "inspected", central.id, 5);
  await intake(d, "Socks", 12, "inspected", community.id, 1, 1);
  await intake(second, "Blankets", 20, "inspection", north.id);
  await intake(second, "Jackets", 15, "open", north.id);
  await intake(d, "Blankets", 20, "pending", central.id);

  async function shipment(
    category: string,
    quantity: number,
    stage: "open" | "waiting" | "received",
    received = quantity,
  ) {
    const request = await run(s, (op) =>
      requests(op, undefined, undefined, {
        quantity,
        category,
        priority: "Normal",
        due: future(3),
      }),
    );
    await run(c, (op) => requests(op, request, "approve", { version: 1 }));
    const proposal = (
      await recommendations((await get("meta", "plan"))!.number)
    ).find((p) => p.need.id === request)!;
    await run(c, (op) =>
      allocations(op, request, "approve", { token: proposal.token }),
    );
    const allocationId = (await list("allocations")).find(
      (a) => a.requestId === request,
    )!.id;
    const created = await run(c, (op) =>
      deliveries(op, undefined, undefined, { allocationId }),
    );
    check(typeof created === "string");
    if (stage === "open") return created;
    for (const action of [
      "claim",
      "collect",
      "dispatch",
      "request-confirmation",
    ])
      await run(v, (op) => deliveries(op, created, action, {}));
    if (stage === "received") {
      const result = await run(s, (op) =>
        deliveries(op, created, "generate-code", { received }),
      );
      check(typeof result === "object");
      await run(v, (op) =>
        deliveries(op, created, "confirm", { code: result.code }),
      );
    }
    return created;
  }
  await shipment("Socks", 10, "received");
  await shipment("Gloves", 8, "received", 6);
  const quick = await shipment("Gloves", 10, "waiting");
  await shipment("Gloves", 5, "open");
  // Independent of the guided blanket journey. Twelve gloves remain for two shelters.
  for (const [i, rep] of neighbors.entries()) {
    const id = await run(rep, (op) =>
      requests(op, undefined, undefined, {
        category: "Gloves",
        priority: "High",
        quantity: i ? 10 : 14,
        due: future(i + 1),
      }),
    );
    await run(c, (op) => requests(op, id, "approve", { version: 1 }));
  }
  return {
    identities: {
      Donor: d.id,
      Shelter: s.id,
      Coordinator: c.id,
      Volunteer: v.id,
    },
    quick,
    seededAt: now(),
  };
}
async function journey(session: DemoSession) {
  const [offers, needs, allocations, deliveries] = await Promise.all([
    list("offers"),
    list("requests"),
    list("allocations"),
    list("deliveries"),
  ]);
  const o = offers
    .filter(
      (o) =>
        o.donorId === session.identities.Donor &&
        o.createdAt >= session.seededAt &&
        o.method === "Pickup" &&
        o.items.some((i) => i.category === "Blankets") &&
        !["CANCELLED", "REJECTED"].includes(o.status),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  const r = needs.find(
    (r) =>
      r.category === "Blankets" &&
      r.createdAt >= session.seededAt &&
      !["REJECTED", "CANCELLED"].includes(r.status),
  );
  const a = allocations.find(
    (a) => a.requestId === r?.id && a.status !== "RELEASED",
  );
  const d = deliveries.find((d) => d.id === a?.deliveryId);
  const step = (n: number, role: Role, action: string, path: string) => ({
    n,
    role,
    action,
    path,
    quick: session.quick,
    state:
      [
        o && "Offer " + o.status,
        r && "Request " + r.status,
        d && "Delivery " + d.status,
      ]
        .filter(Boolean)
        .join(" · ") || "Ready to offer",
  });
  if (!o)
    return step(
      1,
      "Donor",
      "Offer 10 blankets for home pickup, leaving size blank.",
      "/donate",
    );
  if (!o.taskId)
    return step(
      2,
      "Coordinator",
      "Accept the blanket offer and confirm a receiving point.",
      "/offers/" + o.id,
    );
  const pickup = "/pickups/" + o.taskId;
  if (o.status === "SCHEDULED")
    return step(3, "Volunteer", "Claim the pickup.", pickup);
  if (o.status === "ASSIGNED" || o.status === "COLLECTED")
    return step(
      4,
      "Volunteer",
      "Record collection, then submit for inspection.",
      pickup,
    );
  if (o.status === "INSPECTION_PENDING")
    return step(
      5,
      "Coordinator",
      "Inspect and approve the usable blankets.",
      pickup,
    );
  if (!r)
    return step(
      6,
      "Shelter",
      "Request 10 blankets with a future deadline.",
      "/requests",
    );
  if (r.status === "PENDING")
    return step(7, "Coordinator", "Approve the request.", "/requests/" + r.id);
  if (!a)
    return step(
      7,
      "Coordinator",
      "Review and reserve available blankets.",
      "/recommendations",
    );
  if (!d)
    return step(
      7,
      "Coordinator",
      "Create the delivery.",
      "/allocations/" + a.id,
    );
  const delivery = "/deliveries/" + d.id;
  if (d.status === "AWAITING_CONFIRMATION") {
    const challenge = await get("otp", d.id);
    if (challenge && challenge.expires > Date.now() && challenge.attempts < 5)
      return step(9, "Volunteer", "Enter the code from the shelter.", delivery);
    return step(
      9,
      "Shelter",
      "Verify receipt and copy the code before switching roles.",
      delivery,
    );
  }
  if (d.status === "DISCREPANCY_PENDING")
    return step(
      9,
      "Coordinator",
      "Investigate the missing units.",
      "/discrepancies",
    );
  if (!d.received)
    return step(
      8,
      "Volunteer",
      "Claim, collect, dispatch and request confirmation.",
      delivery,
    );
  return step(
    10,
    session.role === "Coordinator" ? "Coordinator" : "Donor",
    "Review the recorded outcome as donor or coordinator.",
    "/offers/" + o.id,
  );
}
export async function cleanupDemos() {
  for (const session of await list("demoSessions"))
    if (session.expires < Date.now()) {
      const tx = new Tx();
      tx.remove("demoSessions", session);
      await tx.commit();
    }
  for (const record of await list("demoCleanup"))
    if (record.expires + 60000 < Date.now()) {
      await purgeDemo(record.id);
      const tx = new Tx();
      tx.remove("demoCleanup", record);
      await tx.commit();
    }
}
export function mountDemo(
  app: Express,
  cookie: string,
  options: CookieOptions,
) {
  app.use("/api", async (req, res, next) => {
    const token = req.headers.cookie
      ?.split(/;\s*/)
      .find((s) => s.startsWith(cookie + "="))
      ?.slice(cookie.length + 1);
    const prior = token?.startsWith("demo.")
      ? await get("demoSessions", sha(token))
      : undefined;
    const route = req.path;
    if (
      req.method === "POST" &&
      ["/demo/start", "/demo/switch", "/demo/reset", "/demo/exit"].includes(
        route,
      )
    ) {
      const tx = new Tx();
      if (route !== "/demo/start")
        check(prior && prior.expires > Date.now(), "Demo expired.", 401);
      if (prior) tx.remove("demoSessions", prior);
      if (route === "/demo/exit") {
        await tx.commit();
        res.clearCookie(cookie, options).json({ ok: true });
        return;
      }
      const { role } = z.strictObject({ role: z.enum(roles) }).parse(req.body);
      const secret = "demo." + randomBytes(32).toString("hex");
      let session: DemoSession;
      if (route === "/demo/switch" && prior) {
        await rate("switch" + prior.workspace, 90, 600);
        session = { ...prior, ...row(sha(secret)), role };
      } else {
        await rate("demo-start" + req.ip, 10, 600);
        const workspace = randomUUID(),
          expires = Date.now() + 2 * 3600000;
        const marker = new Tx();
        marker.put("demoCleanup", { ...row(workspace), expires });
        await marker.commit();
        const info = await demoScope.run({ workspace, expires }, seed);
        session = { ...info, ...row(sha(secret)), role, workspace, expires };
      }
      tx.put("demoSessions", session, Math.ceil(session.expires / 1000));
      await tx.commit();
      res
        .cookie(cookie, secret, {
          ...options,
          maxAge: session.expires - Date.now(),
        })
        .json({ role });
      return;
    }
    if (!token?.startsWith("demo.")) {
      next();
      return;
    }
    if (!prior || prior.expires <= Date.now()) {
      if (prior) res.clearCookie(cookie, options);
      if (route === "/auth/session") {
        res.json(null);
        return;
      }
      check(false, "Demo expired.", 401);
    }
    allowed(
      !/^\/(?:auth\/(?!session$|me$)|team-links|organisation|users|applications|application)(?:.*)$/.test(
        route,
      ),
    );
    await demoScope.run(
      { workspace: prior.workspace, expires: prior.expires, session: prior },
      async () => {
        if (req.method === "POST" || req.method === "PATCH")
          await rate("changes", 200, 86400);
        if (route === "/demo/guide" && req.method === "GET") {
          res.json(await journey(prior));
          return;
        }
        next();
      },
    );
  });
}

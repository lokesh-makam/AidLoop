import { test } from "node:test";
import assert from "node:assert/strict";
import { plan, distance } from "../src/services/planner";
import { row } from "../src/repositories/store";
import { progress, transfer, requireState } from "../src/services/operations";
import {
  request,
  unallocated,
  type Need,
  type Place,
  type Stock,
} from "../../shared/model";
import { hash, verify } from "../src/auth/password";
import { digest, valid } from "../src/services/deliveries";
import { secret } from "./fixture";
const place: Place = {
  ...row("s"),
  name: "Test",
  city: "Test",
  address: "Road",
  active: true,
  contactPerson: "Desk",
  contact: "Contact",
  latitude: 0,
  longitude: 0,
};
const item = { category: "Caps" as const, supply: "", size: "M" };
const need: Need = {
  ...row("r"),
  ...item,
  quantity: 9,
  priority: "Normal",
  committed: 1,
  delivered: 2,
  status: "PARTIALLY_DELIVERED",
  due: "2027-01-01T00:00:00.000Z",
  shelterId: "s",
  notes: "",
};
const stock: Stock = {
  ...row("a"),
  ...item,
  pointId: "a",
  available: 2,
  reserved: 0,
  inTransit: 0,
  quarantined: 10,
  lost: 0,
  damaged: 0,
  rejected: 0,
  delivered: 0,
};
const points = [
  { ...place, id: "a", longitude: 1 },
  { ...place, id: "b", longitude: 2 },
];
const supplies = [stock, { ...stock, id: "b", pointId: "b", available: 5 }];
test("Haversine uses kilometres and supports coordinates at zero", () => {
  assert.ok(Math.abs(distance(place, points[0])! - 111.195) < 0.01);
  assert.equal(distance(place, {}), undefined);
});
test("priority, commitments, nearby split, no mutation and shortage", () => {
  const result = plan(
    [
      need,
      {
        ...need,
        id: "urgent",
        priority: "Critical",
        due: "2027-03-01T00:00:00.000Z",
      },
    ],
    supplies,
    points,
    [place],
    1,
  );
  assert.equal(result[0].need.id, "urgent");
  assert.deepEqual(
    result[0].sources.map((s) => s.quantity),
    [2, 4],
  );
  assert.equal(result[1].shortage, 5);
  assert.equal(stock.available, 2);
});
test("earlier deadlines and creation time then stable ID ordering", () => {
  const needs = [
    need,
    { ...need, id: "a" },
    { ...need, id: "b", createdAt: "2020" },
    { ...need, id: "c", due: "2021" },
  ];
  assert.deepEqual(
    plan(needs, [], points, [place], 1).map((p) => p.need.id),
    ["c", "b", "a", "r"],
  );
});
test("fallback, inactive locations, item and size restrictions", () => {
  const result = plan(
    [need],
    supplies,
    points,
    [{ ...place, longitude: undefined }],
    1,
  );
  assert.equal(result[0].sources[0].pointId, "b");
  assert.equal(
    plan(
      [need],
      [
        { ...stock, size: "L" },
        { ...stock, category: "Gloves" },
      ],
      points,
      [place],
      1,
    )[0].shortage,
    6,
  );
  assert.equal(
    plan(
      [need],
      supplies,
      points.map((p) => ({ ...p, active: false })),
      [place],
      1,
    )[0].shortage,
    6,
  );
});
test("quantity validation and stock balance", () => {
  assert.equal(request.safeParse({ ...need, quantity: 0.5 }).success, false);
  assert.throws(() => transfer({ ...stock }, "available", "reserved", 3));
  const copy = { ...stock };
  transfer(copy, "available", "reserved", 2);
  assert.equal(copy.available, 0);
  assert.equal(copy.reserved, 2);
});
test("progress and transition guards", () => {
  assert.equal(unallocated(need), 6);
  assert.throws(() => progress({ ...need, committed: 8 }));
  const r = { ...need, committed: 0, delivered: 9 };
  progress(r);
  assert.equal(r.status, "FULFILLED");
  assert.throws(() => requireState(r, "OPEN"));
});
test("password salts and comparison", async () => {
  const key = secret(),
    stored = await hash(key);
  assert.notEqual(stored, await hash(key));
  assert.ok(await verify(key, stored));
  assert.ok(!(await verify(secret(), stored)));
});
test("OTP binding, expiry and attempt limits", () => {
  process.env.OTP_KEY = secret();
  const expires = Date.now() + 60000;
  const c = {
    ...row("d"),
    attempts: 0,
    expires,
    received: 2,
    digest: digest("d", "012345", expires, 2),
  };
  assert.ok(valid(c, "012345"));
  for (const change of [
    { id: "other" },
    { received: 1 },
    { attempts: 5 },
    { expires: 1 },
  ])
    assert.ok(!valid({ ...c, ...change }, "012345"));
});

import {
  outstanding,
  pendingDemand,
  reservationLimit,
  type Allocation,
} from "../../shared/model";
for (const count of [0, 1, 9, 10, 11, 18])
  test("executable plan with " + count + " locations", () => {
    const depots = Array.from({ length: count }, (_, i) => ({
      ...place,
      id: "hub" + i,
      longitude: i,
    }));
    const goods = depots.map((p) => ({
      ...stock,
      id: p.id,
      pointId: p.id,
      available: 1,
    }));
    const high = {
      ...need,
      priority: "Critical" as const,
      quantity: 14,
      delivered: 0,
      committed: 0,
    };
    const low = { ...high, id: "low", priority: "Normal" as const };
    for (const used of [0, 1, 9, 10]) {
      const held = Array.from(
        { length: used },
        () => ({ requestId: high.id, status: "RESERVED" }) as Allocation,
      );
      const [a, b] = plan(
        [{ ...high, committed: used }, low],
        goods,
        depots,
        [place],
        1,
        held,
      );
      const executable = Math.min(count, reservationLimit - used);
      assert.equal(a.sources.length, executable);
      assert.equal(a.shortage, Math.max(0, 14 - used - count));
      assert.equal(a.deferred, 14 - used - a.shortage - executable);
      assert.equal(b.sources.length, Math.min(10, count - executable));
    }
  });
test("pending, active and historical demand", () => {
  for (const status of [
    "CANCELLED",
    "FULFILLED",
    "REJECTED",
    "PENDING",
    "OPEN",
    "PARTIALLY_ALLOCATED",
    "ALLOCATED",
    "PARTIALLY_DELIVERED",
  ] as const) {
    const r = { ...need, status };
    const live = [
      "OPEN",
      "PARTIALLY_ALLOCATED",
      "ALLOCATED",
      "PARTIALLY_DELIVERED",
    ].includes(status);
    assert.deepEqual(
      [outstanding(r), unallocated(r), pendingDemand(r)],
      [live ? 7 : 0, live ? 6 : 0, status === "PENDING" ? 9 : 0],
    );
  }
  assert.equal(
    pendingDemand({ ...need, change: { quantity: 15, reason: "growth" } }),
    6,
  );
});

const otherNeed: Need = { ...need, id: "z", shelterId: "second" };
const twoShelters = [place, { ...place, id: "second" }];
test("a split counts only uncovered units, rounds stably and uses multiple warehouses", () => {
  const result = plan([otherNeed, need], supplies, points, twoShelters, 1);
  const lines = result[0].split!.lines;
  assert.deepEqual(
    lines.map((l) => [l.requestId, ...l.sources.map((s) => s.quantity)]),
    [
      ["r", 2, 2],
      ["z", 3],
    ],
  );
  assert.deepEqual(
    result[0].sources.map((s) => s.quantity),
    [2, 4],
  );
  assert.equal(
    result[0].split?.token,
    plan([need, otherNeed], [...supplies].reverse(), points, twoShelters, 1)[0]
      .split?.token,
  );
  assert.notEqual(
    result[0].split?.token,
    plan([need, otherNeed], supplies, points, twoShelters, 2)[0].split?.token,
  );
  assert.equal(need.quantity, 9);
});
test("fragmenting shelter demand does not inflate its share", () => {
  const needs = [
    { ...need, quantity: 5 },
    { ...need, id: "s", quantity: 7 },
    otherNeed,
  ];
  const lines = plan(needs, supplies, points, twoShelters, 1)[0].split!.lines;
  assert.deepEqual(
    lines.map((l) => l.sources.reduce((n, s) => n + s.quantity, 0)),
    [2, 2, 3],
  );
});
test("sharing never bypasses priority, pending reductions, rejected proposals or item identity", () => {
  const skipped: Need[] = [
    { ...need, priority: "Critical" },
    { ...need, status: "PENDING" },
    { ...need, change: { quantity: 4, reason: "reduction" } },
    { ...need, declined: "rejected" },
    { ...need, size: "L" },
    { ...need, category: "Gloves" },
    { ...need, shelterId: otherNeed.shelterId },
  ];
  for (const r of skipped)
    assert.ok(
      plan([r, otherNeed], supplies, points, twoShelters, 1).every(
        (p) => !p.split,
      ),
    );
});
test("optional splits conserve stock across integer boundaries and fall back outside transaction limits", () => {
  for (let n = 0; n <= 12; n++) {
    const p = plan(
      [need, otherNeed],
      [{ ...stock, available: n }],
      points,
      twoShelters,
      1,
    );
    const split = p[0].split;
    // Skip an alternative only when rounding matches the default plan exactly.
    const identical = Math.min(n, 6) === Math.ceil(n / 2);
    assert.equal(!!split, !identical);
    if (!split) continue;
    const amounts = split.lines.map((l) =>
      l.sources.reduce((a, s) => a + s.quantity, 0),
    );
    assert.deepEqual(amounts, [Math.ceil(n / 2), Math.floor(n / 2)]);
  }
  const large = Array.from({ length: 9 }, (_, i) => ({
    ...need,
    id: "n" + i,
    shelterId: i % 2 ? "s" : "second",
  }));
  assert.ok(
    plan(large, supplies, points, twoShelters, 1).every((p) => !p.split),
  );
});

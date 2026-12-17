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

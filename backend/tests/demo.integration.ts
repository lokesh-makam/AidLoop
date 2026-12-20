import { test } from "node:test";
import assert from "node:assert/strict";
import type { Offer, Stock, Delivery, Pickup } from "../../shared/model";
import { fixture } from "./fixture";
import { blankets, profile, due } from "./scenarios";
test("independent writable demos, server-owned roles, limits and cleanup", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const a = f.agent(),
    b = f.agent();
  const { list, Tx } = await import("../src/repositories/store");
  const { cleanupDemos } = await import("../src/services/demo");
  await a("demo/start", { role: "Coordinator", workspace: "other" }, 400);
  await Promise.all([
    a("demo/start", { role: "Donor" }),
    b("demo/start", { role: "Coordinator" }),
  ]);
  const initial: Offer[] = await b("offers");
  assert.equal(initial.length, 5);
  const baseline = (offers: Offer[]) =>
    offers
      .map((o) => [o.items[0].category, o.items[0].quantity, o.status])
      .sort();
  assert.deepEqual(baseline(initial), [
    ["Blankets", 20, "INSPECTION_PENDING"],
    ["Blankets", 20, "PENDING"],
    ["Gloves", 40, "INSPECTED"],
    ["Jackets", 15, "SCHEDULED"],
    ["Socks", 12, "INSPECTED"],
  ]);
  const mine: Offer[] = await a("offers");
  assert.equal(mine.length, 3);
  const socks = mine.find((o) => o.items[0].category === "Socks")!;
  const [lot] = await a("offers/" + socks.id + "/tracking");
  assert.deepEqual(
    [
      socks.accepted,
      lot.delivered,
      lot.quarantined,
      lot.rejected,
      lot.available,
    ],
    [10, 10, 1, 1, 0],
  );
  await a("offers/" + initial[0].id, undefined, 404);
  const { id } = await a("offers", {
    items: [{ ...blankets, condition: "Good" }],
    method: "Pickup",
    area: "Park",
    city: "North",
    contact: profile.phone,
    address: "Demo street",
    scheduled: due(),
  });
  await a("demo/switch", { role: "Coordinator" });
  assert.equal((await a("offers"))[0].id, id);
  assert.deepEqual(await b("offers"), initial);
  assert.equal((await f.admin("offers")).length, 0);
  for (const c of [a, b]) {
    await c("organisation", undefined, 403);
    await c("team-links", {}, 403);
    await c("auth/login", {}, 403);
    const d = await c("dashboard");
    assert.equal(
      d.users.filter((u: { role: string }) => u.role === "Volunteer").length,
      3,
    );
    assert.equal(d.discrepancies[0].remaining, 2);
    assert.equal(d.inventory.length, 2);
    assert.equal(d["collection-points"].length, 3);
    const stock = d.inventory.find((i: Stock) => i.category === "Gloves");
    assert.equal(stock.reserved, 5);
    assert.equal(stock.available, 12);
    assert.equal(stock.inTransit, 12);
    assert.equal(stock.delivered, 6);
    assert.equal(stock.quarantined, 5);
    const jobs: Delivery[] = d.deliveries;
    assert.equal(jobs.find((j) => j.status === "OPEN")?.quantity, 5);
    assert.equal(
      jobs.find((j) => j.status === "AWAITING_CONFIRMATION")?.quantity,
      10,
    );
    assert.equal(jobs.find((j) => j.status === "DELIVERED")?.received, 10);
    assert.equal(
      d.pickups.find((p: Pickup) => p.status === "OPEN").items[0].category,
      "Jackets",
    );
  }
  await a("demo/reset", { role: "Coordinator" });
  const restored: Offer[] = await a("offers");
  assert.deepEqual(baseline(restored), baseline(initial));
  assert.equal(restored.filter((o) => o.id === id).length, 0);
  await a("offers/" + id, undefined, 404);
  assert.equal((await list("users")).length, 1);
  assert.equal((await list("inventory")).length, 0);
  await a("demo/exit", {});
  await a("dashboard", undefined, 401);
  const tx = new Tx();
  for (const r of await list("demoSessions"))
    tx.put("demoSessions", { ...r, expires: 0 });
  for (const r of await list("demoCleanup"))
    tx.put("demoCleanup", { ...r, expires: 0 });
  await tx.commit();
  await b("dashboard", undefined, 401);
  await cleanupDemos();
  assert.equal((await list("demoCleanup")).length, 0);
});

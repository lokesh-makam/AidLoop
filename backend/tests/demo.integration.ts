import { test } from "node:test";
import assert from "node:assert/strict";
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
  assert.equal((await b("offers")).length, 0);
  assert.equal((await f.admin("offers")).length, 0);
  for (const c of [a, b]) {
    await c("organisation", undefined, 403);
    await c("team-links", {}, 403);
    await c("auth/login", {}, 403);
    const d = await c("dashboard");
    assert.equal(
      d.users.filter((u: { role: string }) => u.role === "Volunteer").length,
      5,
    );
    assert.equal(d.discrepancies[0].remaining, 2);
    assert.equal(d.inventory[0].reserved, 5);
    assert.equal(d.inventory[0].available, 12);
    assert.equal(d.inventory[0].inTransit, 12);
  }
  await a("demo/reset", { role: "Coordinator" });
  assert.equal((await a("offers")).length, 0);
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

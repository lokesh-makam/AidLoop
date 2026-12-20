import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture";
import type { Proposal, Allocation, Stock } from "../../shared/model";
test("a proportional reservation is scoped, reviewed and atomic", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const { onUpdates, Tx, list } = await import("../src/repositories/store");
  let updates = 0;
  const stop = onUpdates(["Volunteer", "Coordinator"], () => {
    updates++;
  });
  t.after(stop);
  const a = f.agent(),
    other = f.agent();
  await a("demo/start", { role: "Coordinator" });
  await other("demo/start", { role: "Coordinator" });
  const plans = (): Promise<Proposal[]> => a("allocations/recommend");
  const [first, second] = await plans();
  assert.deepEqual(
    first.sources.map((s) => s.quantity),
    [12],
  );
  assert.equal(second.shortage, 10);
  const split = first.split!;
  assert.deepEqual(
    split.lines.map((l) => l.sources[0].quantity),
    [7, 5],
  );
  const path = "allocations/" + first.need.id + "/share";
  await other(path, { token: split.token }, 409);
  await a(path, { token: first.token }, 409);
  await a(path, { token: split.token, quantity: 1 }, 400);
  await a("demo/switch", { role: "Volunteer" });
  await a(path, { token: split.token }, 403);
  await a("demo/switch", { role: "Coordinator" });
  const gloves = (d: { inventory: Stock[] }) =>
    d.inventory.find((i) => i.category === "Gloves")!;
  const before = await a("dashboard");
  assert.equal(gloves(before).available, 12);
  const results = await Promise.allSettled([
    a(path, { token: split.token }),
    a(path, { token: split.token }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  await a(path, { token: split.token }, 409);
  await a(
    "allocations/" + first.need.id + "/approve",
    { token: first.token },
    409,
  );
  const after = await a("dashboard");
  const stock: Stock = gloves(after);
  assert.deepEqual([stock.available, stock.reserved], [0, 17]);
  const history = (await a("movements?limit=100")).items;
  for (const line of split.lines) {
    const entries = after.allocations.filter(
      (v: Allocation) => v.requestId === line.requestId,
    );
    assert.equal(entries.length, 1);
    assert.equal(entries[0].quantity, line.sources[0].quantity);
    const request = after.requests.find(
      (r: { id: string }) => r.id === line.requestId,
    );
    assert.equal(request.committed, entries[0].quantity);
    assert.equal(
      history.filter(
        (m: { entity: string; destination: string; quantity: number }) =>
          m.entity === entries[0].id &&
          m.destination === "reserved" &&
          m.quantity === entries[0].quantity,
      ).length,
      1,
    );
    assert.equal(entries[0].parts[0].quantity, entries[0].quantity);
  }
  assert.deepEqual(
    (await plans()).map((p) => p.shortage),
    [7, 5],
  );
  assert.equal(gloves(await other("dashboard")).available, 12);
  assert.equal(
    updates,
    0,
    "demo activity must never wake an operational subscriber",
  );
  await t.test(
    "one refresh per committed transaction and none on conflict or disconnect",
    async () => {
      const pickup = await f.admin("pickups", {
        donor: "Example",
        contact: "test@example.org",
        address: "1 Road",
        pickupAt: new Date(Date.now() + 86400000).toISOString(),
        items: [{ category: "Gloves", quantity: 2 }],
      });
      assert.equal(updates, 1);
      const saved = (await list("pickups")).find((p) => p.id === pickup.id)!;
      const stale = new Tx();
      stale.put("pickups", { ...saved, version: 0 });
      await assert.rejects(stale.commit(), /record changed/);
      assert.equal(updates, 1);
      stop();
      await f.admin("pickups/" + saved.id + "/cancel", {});
      assert.equal(updates, 1);
    },
  );
});

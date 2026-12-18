import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture, secret } from "./fixture";
import {
  due,
  profile,
  org,
  center,
  user,
  blankets,
  location,
} from "./scenarios";
test("offers, inspection and donor isolation", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const a = f.admin,
    { list } = await import("../src/repositories/store");
  await a("organisation", org);
  const pointId = (
    await a("collection-points", { ...center, publicDrop: true })
  ).id;
  const { call: v } = await user(f, "Volunteer", "driver");
  const shelterId = (await a("shelters", location)).id;
  const { call: s } = await user(f, "Shelter", "rep", shelterId);
  const { id: campaignId } = await a("campaigns", {
    ...blankets,
    title: "Help",
    description: "Cold",
    area: "West",
    priority: "High",
    due: due(),
  });
  const donors = [f.agent(), f.agent()];
  const progress = async () => (await donors[0]("public/needs"))[0];
  assert.ok(!(await progress()).creator);
  await a("campaigns/" + campaignId + "/pause", { version: 1 });
  assert.equal(await progress(), undefined);
  await a("campaigns/" + campaignId + "/resume", { version: 2 });
  assert.equal((await progress()).accepted, 0);
  const win = async (path: string, body: unknown) => {
    const outcomes = await Promise.allSettled([a(path, body), a(path, body)]);
    assert.equal(
      outcomes.filter((v) => v.status === "fulfilled").length,
      1,
      JSON.stringify(outcomes),
    );
    assert.ok(
      outcomes.some(
        (v) => v.status === "rejected" && /got 409/.test(v.reason.message),
      ),
    );
  };
  for (const [i, d] of donors.entries()) {
    const password = secret();
    await d("auth/register/donor", {
      password,
      confirm: password,
      email: "d" + i + "@example.org",
      profile,
    });
    const input = {
      campaignId,
      items: [{ ...blankets, condition: "Good" }],
      scheduled: due(),
      ...(i
        ? { method: "Self-drop", pointId }
        : {
            method: "Pickup",
            contact: profile.phone,
            city: profile.city,
            address: "Hidden road",
            area: "East",
          }),
    };
    const key = randomUUID(),
      { id } = await d("offers", input, 201, key);
    assert.equal((await d("offers", input, 409, key)).id, id);
    const path = "offers/" + id;
    if (i) {
      await donors[0](path, undefined, 403);
      await donors[0](path + "/cancel", { version: 1 }, 403);
    }
    assert.equal((await progress()).accepted, 15 * i);
    await win(path + "/accept", { version: 1, pointId });
    assert.equal((await d(path)).status, "SCHEDULED");
    const task = (await d(path)).taskId,
      p = (i ? "receipts/" : "pickups/") + task;
    const lines = [{ ...blankets, quantity: 18, pointId, condition: "Good" }];
    if (!i) {
      assert.ok(!JSON.stringify(await v("dashboard")).includes("Hidden road"));
      await v(p + "/claim", {});
      assert.equal((await v(p)).address, "Hidden road");
      await v(p + "/collect", { lines });
      await v(p + "/submit", {});
    } else await win(p + "/receive", { lines });
    assert.equal((await progress()).collected, 18 * (i + 1));
    await win(p + "/inspect", {
      inspection: [
        {
          quantity: 18,
          counts: { New: 0, Good: 15, "Needs cleaning": 2, Damaged: 1 },
        },
      ],
    });
    assert.equal((await d(path)).status, "INSPECTED");
    assert.equal((await progress()).accepted, 15 * (i + 1));
    assert.equal((await d("offers")).length, 1);
  }
  assert.equal((await list("pickups")).length, 1);
  assert.equal((await list("receipts")).length, 1);
  assert.equal((await list("inventory"))[0].available, 30);
  const { id } = await s("requests", {
    ...blankets,
    due: due(),
    priority: "Normal",
  });
  await a("requests/" + id + "/approve", { version: 1 });
  const reserve = async (r: string) => {
    const plan = (await a("allocations/recommend")).find(
      (p: { need: { id: string } }) => p.need.id === r,
    );
    await win("allocations/" + r + "/approve", { token: plan.token });
    return (await list("allocations")).find(
      (l) => l.requestId === r && l.status === "RESERVED",
    )!;
  };
  const lot = async (i: number) => {
    const [o] = await donors[i]("offers");
    return (await donors[i]("offers/" + o.id + "/tracking"))[0];
  };
  const dispatch = async (allocationId: string, received: number) => {
    const path =
      "deliveries/" + (await a("deliveries", { allocationId })).id + "/";
    for (const step of ["claim", "collect", "dispatch", "request-confirmation"])
      await v(path + step, {});
    const { code } = await s(path + "generate-code", { received });
    await v(path + "confirm", { code });
  };
  const first = await reserve(id);
  assert.deepEqual(
    first.parts?.map((p) => p.quantity),
    [15, 5],
  );
  await a("allocations/" + first.id + "/release", { reason: "Test release" });
  assert.equal((await lot(0)).available, 15);
  const second = await reserve(id);
  await dispatch(second.id, 18);
  assert.equal((await lot(0)).pending, 15);
  assert.equal((await lot(1)).delivered, 0);
  const issue = (await list("discrepancies"))[0];
  const path = "discrepancies/" + issue.id + "/resolve";
  const settle = { resolution: "returned", reason: "Read the batch label" };
  await a(path, settle, 400);
  await win(path, {
    ...settle,
    identified: [{ id: second.parts![1].id, returned: 2, damaged: 0, lost: 0 }],
  });
  assert.equal((await lot(0)).delivered, 15);
  assert.equal((await lot(1)).delivered, 3);
  assert.equal((await lot(1)).quarantined, 4);
  await dispatch((await reserve(id)).id, 2);
  assert.equal((await lot(1)).delivered, 5);
  assert.equal((await lot(1)).available, 8);
  const stock = (await list("inventory"))[0];
  assert.equal(stock.delivered, 20);
  const clean = "inventory/" + stock.id + "/reinspect",
    command = { decision: "approve", reason: "Clean", quantity: 4 };
  await a(clean, command, 400);
  await a(clean, { ...command, batchId: (await lot(1)).id });
  assert.equal((await progress()).accepted, 32);
  assert.equal((await lot(1)).available, 12);
  assert.equal((await lot(1)).quarantined, 0);
  const d = donors[1],
    input = {
      method: "Self-drop",
      items: [{ ...blankets, condition: "New" }],
      scheduled: due(),
      pointId,
      campaignId,
    };
  const review = "offers/" + (await d("offers", input)).id;
  await a(review + "/clarify", { version: 1, reason: "Confirm time" });
  await d(review + "/reply", { version: 2, reply: "Confirmed" });
  await a(review + "/reject", { version: 3, reason: "At capacity" });
  assert.equal((await d(review)).status, "REJECTED");
  const cancelled = "offers/" + (await d("offers", input)).id;
  await d(cancelled + "/cancel", { version: 1 });
  assert.equal((await progress()).offered, 40);
  await a("campaigns/" + campaignId + "/close", {
    version: (await progress()).version,
  });
  assert.equal(await progress(), undefined);
  await d("offers", input, 400);
});

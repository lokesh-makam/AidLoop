import test from "node:test";
import assert from "node:assert/strict";
import { fixture, secret } from "./fixture";
import type { Proposal, Stock } from "../../shared/model";
test("real relief lifecycle and contention", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const admin = f.admin;
  const version = async (path: string) => ({
    version: (await admin(path)).version,
  });
  const place = {
    name: "Test center",
    address: "Test street",
    contact: "desk@example.org",
    city: "Town",
    contactPerson: "Manager",
    active: true,
  };
  const { id: pointId } = await admin("collection-points", {
    ...place,
    hours: "All day",
    postalCode: "12345",
  });
  const { id: shelterId } = await admin("shelters", place);
  const { id: other } = await admin("shelters", { ...place, name: "Second" });
  async function account(name: string, shelterId?: string) {
    const email = name + "@example.org",
      password = secret();
    const { id } = await admin("users", {
      name,
      email,
      password,
      role: shelterId ? "Shelter" : "Volunteer",
      shelterId,
    });
    const api = f.agent();
    await api("auth/login", { email, password });
    return { api, id };
  }
  const { api: v, id: vid } = await account("v");
  const { api: w, id: wid } = await account("w");
  const { api: s } = await account("s", shelterId);
  const { api: s2 } = await account("s2", other);
  await s("inventory", undefined, 403);
  await v("users", undefined, 403);
  const item = { category: "Blankets", quantity: 10 };
  const due = new Date(Date.now() + 3600000).toISOString();
  const offer = {
    donor: "Test donor",
    contact: "donor@example.org",
    address: "Street",
    pickupAt: due,
    items: [item],
  };
  const p = "pickups/" + (await admin("pickups", offer)).id;
  const privacy = await v(p);
  assert.ok(!privacy.contact && !privacy.address);
  await t.test("20 simultaneous claims yield one winner", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) => (i % 2 ? v : w)(p + "/claim", {})),
    );
    assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
    for (const result of results)
      if (result.status === "rejected")
        assert.match(result.reason.message, /409/);
  });
  await admin(p + "/release", {});
  const two = await Promise.allSettled([
    v(p + "/claim", {}),
    w(p + "/claim", {}),
  ]);
  assert.equal(two.filter((x) => x.status === "fulfilled").length, 1);
  await admin(p + "/release", {});
  await v(p + "/claim", {});
  await w(p + "/collect", {}, 403);
  await v(p + "/collect", {
    lines: ["Good", "Damaged", "Needs cleaning"].map((condition) => ({
      ...item,
      condition,
      pointId,
    })),
  });
  await v(p + "/release", {}, 409);
  await v(p + "/submit", {});
  await admin(p + "/inspect", {});
  await admin(p + "/inspect", {}, 409);
  const stock = async (): Promise<Stock> => (await admin("inventory")).items[0];
  const inv = await stock();
  assert.deepEqual(
    [inv.available, inv.rejected, inv.quarantined],
    [10, 10, 10],
  );
  await admin(
    "inventory/" + inv.id + "/correct",
    { quantity: 11, decision: "remove", reason: "Count" },
    409,
  );
  const req =
    "requests/" +
    (await s("requests", { ...item, quantity: 15, priority: "High", due })).id;
  await s2(req, undefined, 404);
  await s2(req + "/cancel", { quantity: 0, reason: "Wrong shelter" }, 403);
  await admin(req + "/approve", await version(req));
  const recommend = async (): Promise<Proposal> =>
    (await admin("allocations/recommend"))[0];
  const first = await recommend();
  assert.equal(first.shortage, 5);
  const approve = "allocations/" + first.need.id + "/approve";
  await admin("inventory/" + inv.id + "/reinspect", {
    quantity: 2,
    decision: "approve",
    reason: "Cleaned",
  });
  await admin(approve, { token: first.token }, 409);
  await t.test(
    "concurrent reservations, retries and releases preserve all balances",
    async () => {
      const { token } = await recommend();
      const attempts = await Promise.allSettled(
        Array.from({ length: 6 }, () => admin(approve, { token })),
      );
      assert.equal(attempts.filter((x) => x.status === "fulfilled").length, 1);
      await admin(approve, { token }, 409);
      assert.equal((await stock()).reserved, 12);
      assert.equal((await stock()).available, 0);
      assert.equal((await admin(req)).committed, 12);
      const allocation = (await admin("allocations")).items[0];
      const release = "allocations/" + allocation.id + "/release";
      await admin(release, { reason: "Check" });
      await admin(release, { reason: "Again" }, 409);
      assert.equal((await stock()).available, 12);
      assert.equal((await admin(req)).committed, 0);
    },
  );
  await admin(approve, { token: (await recommend()).token });
  const change = { quantity: 8, reason: "Fewer residents" };
  assert.equal((await s(req + "/preview", change)).release, 4);
  await s(req + "/change", { ...change, ...(await version(req)) });
  await admin(req + "/accept-change", await version(req));
  assert.equal((await stock()).reserved, 8);
  assert.equal((await stock()).available, 4);
  assert.equal((await admin(req)).committed, 8);
  assert.equal((await admin("allocations/recommend")).length, 0);
  const createDelivery = async () => {
    const allocation = (await admin("allocations")).items.find(
      (a: { status: string }) => a.status === "RESERVED",
    );
    const input = { allocationId: allocation.id };
    const d = "deliveries/" + (await admin("deliveries", input)).id;
    await admin("deliveries", input, 409);
    await v(d + "/claim", {});
    await w(d + "/claim", {}, 409);
    await v(d + "/dispatch", {}, 409);
    await w(d + "/collect", {}, 403);
    await v(d + "/collect", {});
    assert.equal((await stock()).reserved, 0);
    assert.equal((await stock()).inTransit, allocation.quantity);
    await admin(
      "allocations/" + allocation.id + "/release",
      { reason: "Too late" },
      409,
    );
    await v(d + "/dispatch", {});
    await v(d + "/request-confirmation", {});
    await s2(d + "/generate-code", { received: 1 }, 403);
    return d;
  };
  await t.test(
    "OTP expiry, limited attempts, single use and return quarantine",
    async () => {
      const d = await createDelivery();
      await s(
        req + "/change",
        { ...(await version(req)), quantity: 4, reason: "Too late" },
        409,
      );
      const { Tx, must } = await import("../src/repositories/store");
      const issue = () => s(d + "/generate-code", { received: 5 });
      const expired = await issue();
      const tx = new Tx();
      const otp = await must("otp", d.split("/")[1]);
      tx.put("otp", { ...otp, expires: Date.now() - 1 });
      await tx.commit();
      await v(d + "/confirm", { code: expired.code }, 400);
      const first = await issue();
      const wrong = first.code === "000000" ? "111111" : "000000";
      for (let i = 0; i < 5; i++) await v(d + "/confirm", { code: wrong }, 400);
      await v(d + "/confirm", { code: first.code }, 429);
      const { code } = await issue();
      assert.ok(!("code" in (await v(d))));
      await v(d + "/confirm", { code });
      await v(d + "/confirm", { code }, 409);
      assert.equal((await admin(req)).delivered, 5);
      assert.equal((await stock()).inTransit, 3);
      const key =
        "discrepancies/" +
        (await admin("discrepancies")).items[0].id +
        "/resolve";
      await admin(key, { resolution: "returned", reason: "At desk" });
      await admin(key, { resolution: "returned", reason: "Again" }, 409);
      const b = await stock();
      assert.deepEqual(
        [b.available, b.inTransit, b.delivered, b.quarantined],
        [4, 0, 5, 11],
      );
      assert.equal((await recommend()).sources[0].quantity, 3);
    },
  );
  await t.test("atomic confirmation only once under concurrency", async () => {
    await admin(approve, { token: (await recommend()).token });
    const d = await createDelivery();
    const { code } = await s(d + "/generate-code", { received: 3 });
    const attempts = await Promise.allSettled([
      v(d + "/confirm", { code }),
      v(d + "/confirm", { code }),
    ]);
    assert.equal(attempts.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal((await admin(req)).status, "FULFILLED");
    await s(
      req + "/change",
      { ...(await version(req)), quantity: 9, reason: "Already complete" },
      409,
    );
    await v(d + "/confirm", { code }, 409);
    const final = await stock();
    assert.deepEqual(
      [final.available, final.delivered, final.reserved, final.inTransit],
      [1, 8, 0, 0],
    );
  });
  await t.test(
    "multi-line changes, proposal rejection, active task cancellation and custody transfer",
    async () => {
      const lines = [
        { ...item, quantity: 1, priority: "Normal", due },
        { category: "Jackets", quantity: 2, priority: "Normal", due },
      ];
      const { id } = await s("requests", { lines });
      const record = await s("requests/" + id);
      assert.equal(
        (await s("requests")).items.filter(
          (n: { batchId: string }) => n.batchId === record.batchId,
        ).length,
        2,
      );
      await admin("requests/" + id + "/approve", { version: 1 });
      const path = "allocations/" + id;
      await admin(path + "/reject", { token: (await recommend()).token });
      assert.ok((await recommend()).declined);
      await s("requests/" + id + "/change", {
        ...(await version("requests/" + id)),
        quantity: 2,
        reason: "Increased need",
      });
      assert.equal((await s("requests/" + id)).quantity, 1);
      await admin(
        "requests/" + id + "/accept-change",
        await version("requests/" + id),
      );
      assert.ok((await recommend()).declined);
      await admin(path + "/reconsider", { token: (await recommend()).token });
      await admin(path + "/approve", { token: (await recommend()).token });
      const allocation = (await admin("allocations")).items.find(
        (a: { requestId: string }) => a.requestId === id,
      );
      const d =
        "deliveries/" +
        (await admin("deliveries", { allocationId: allocation.id })).id;
      await v(d + "/claim", {});
      await s("requests/" + id + "/cancel", {
        ...(await version("requests/" + id)),
        quantity: 0,
        reason: "Cancelled",
      });
      await admin(
        "requests/" + id + "/accept-change",
        await version("requests/" + id),
      );
      assert.equal((await admin(d)).status, "CANCELLED");
      assert.equal((await stock()).available, 1);
      const another = await s2("requests", lines[0]);
      await admin("requests/" + another.id + "/approve", { version: 1 });
      await admin("allocations/" + another.id + "/approve", {
        token: (await recommend()).token,
      });
      const delivery = (await admin("allocations")).items.find(
        (a: { requestId: string }) => a.requestId === another.id,
      );
      const next =
        "deliveries/" +
        (await admin("deliveries", { allocationId: delivery.id })).id;
      await v(next + "/claim", {});
      await v(next + "/collect", {});
      await v(next + "/dispatch", {});
      await v(next + "/request-confirmation", {});
      const old = await s2(next + "/generate-code", { received: 1 });
      await admin(next + "/handoff", {
        volunteerId: wid,
        reason: "Transferred at shelter",
      });
      await v(next + "/confirm", { code: old.code }, 403);
      await w(next + "/confirm", { code: old.code }, 400);
      const zero = await s2(next + "/generate-code", { received: 0 });
      await w(next + "/confirm", { code: zero.code });
      const issue = (await admin("discrepancies")).items.find(
        (i: { status: string }) => i.status === "PENDING",
      );
      await admin("discrepancies/" + issue.id + "/resolve", {
        resolution: "redeliver",
        reason: "Recount",
      });
      const followup = await s2(next + "/generate-code", { received: 1 });
      await w(next + "/confirm", { code: followup.code });
      assert.equal((await stock()).delivered, 9);
    },
  );
  for (const resolution of ["lost", "damaged"] as const) {
    await t.test(
      "expired delivery reopens before collection and resolves " +
        resolution +
        " units",
      async () => {
        await admin("inventory/" + inv.id + "/correct", {
          decision: "add",
          quantity: 2,
          reason: "Verified physical count",
        });
        const created = await s("requests", {
          ...item,
          quantity: 2,
          priority: "High",
          due,
        });
        await admin("requests/" + created.id + "/approve", { version: 1 });
        await admin("allocations/" + created.id + "/approve", {
          token: (await recommend()).token,
        });
        const a = (await admin("allocations")).items.find(
          (a: { requestId: string }) => a.requestId === created.id,
        );
        const d =
          "deliveries/" +
          (await admin("deliveries", { allocationId: a.id })).id;
        await v(d + "/claim", {});
        const { reminders } = await import("../src/jobs/reminders");
        await reminders(Date.now() + 8 * 86400000);
        assert.equal((await admin(d)).status, "OPEN");
        await w(d + "/claim", {});
        await w(d + "/collect", {});
        await reminders(Date.now() + 8 * 86400000);
        await reminders(Date.now() + 8 * 86400000);
        assert.equal((await admin(d)).status, "COLLECTED");
        const { list } = await import("../src/repositories/store");
        const notices = await list(
          "notifications",
          "groupKey",
          d.split("/")[1],
        );
        const overdue = notices.filter((n) => n.message === "Overdue delivery");
        assert.deepEqual(
          overdue.map((n) => n.audience).sort(),
          ["Coordinator", wid, shelterId].sort(),
        );
        assert.equal(
          notices.filter(
            (n) => n.message === "Assignment expired" && n.audience === vid,
          ).length,
          1,
        );
        await w(d + "/dispatch", {});
        await w(d + "/request-confirmation", {});
        const { code } = await s(d + "/generate-code", { received: 0 });
        await w(d + "/confirm", { code });
        const issue = (await admin("discrepancies")).items.find(
          (i: { status: string }) => i.status === "PENDING",
        );
        await admin("discrepancies/" + issue.id + "/resolve", {
          resolution,
          reason: "Reviewed incident",
        });
        assert.equal((await stock())[resolution], 2);
        assert.equal((await stock()).inTransit, 0);
        assert.equal((await admin("requests/" + created.id)).committed, 0);
        await s("requests/" + created.id + "/cancel", {
          ...(await version("requests/" + created.id)),
          quantity: 0,
          reason: "Need ended",
        });
      },
    );
  }
  await admin("users/" + vid, { version: 1, active: false });
  await v("auth/me", undefined, 401);
});

import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { fixture, allowRateWindow } from "./fixture";
import { center, location, user, blankets, donation, due } from "./scenarios";
import { bins, type Proposal, type Bin } from "../../shared/model";

async function winner(attempts: Promise<unknown>[]) {
  const results = await Promise.allSettled(attempts);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  for (const result of results)
    if (result.status === "rejected")
      assert.match(result.reason.message, /got 409/);
  return results.findIndex((x) => x.status === "fulfilled");
}
test("database contention and conservation", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const a = f.admin,
    b = (await user(f, "Coordinator", "coordinator2")).call;
  const { list, must, Tx, get } = await import("../src/repositories/store");
  const volunteers: Awaited<ReturnType<typeof user>>[] = [];
  for (let i = 0; i < 10; i++)
    volunteers.push(await user(f, "Volunteer", "runner" + i));
  const [v, w] = volunteers.map((v) => v.call);
  const shelters = [],
    points: string[] = [];
  for (let i = 0; i < 4; i++) {
    const { id } = await a("shelters", { ...location, name: "Shelter " + i });
    shelters.push(await user(f, "Shelter", "shelter" + i, id));
    points.push(
      (await a("collection-points", { ...center, name: "Depot " + i })).id,
    );
  }
  const [s, s2] = shelters.map((r) => r.call);
  const ids: string[] = [];
  for (let i = 0; i < 25; i++)
    ids.push(
      (await a("pickups", { ...donation(), donor: "Example donor " + i })).id,
    );
  for (const n of [2, 5, 10, 20])
    await t.test(n + " simultaneous claim requests", async () => {
      const id = ids.pop()!,
        path = "pickups/" + id;
      const i = await winner(
        Array.from({ length: n }, (_, i) =>
          volunteers[i % 10].call(path + "/claim", {}),
        ),
      );
      const p = await must("pickups", id);
      assert.equal(p.volunteerId, volunteers[i % 10].id);
      assert.equal(p.status, "CLAIMED");
      assert.equal(
        (await list("audit", "groupKey", id)).filter(
          (e) => e.action === "Pickup assigned",
        ).length,
        1,
      );
      assert.equal(
        (await list("notifications", "groupKey", id)).filter(
          (e) => e.message === "Pickup assigned",
        ).length,
        2,
      );
      await volunteers[i % 10].call(path + "/claim", {}, 409);
      await a(path + "/release", {});
      await a(path + "/release", {}, 409);
      await v(path + "/claim", {});
      await w(path, undefined, 404);
      const [released, claim] = await Promise.allSettled([
        v(path + "/release", {}),
        w(path + "/claim", {}),
      ]);
      assert.equal(released.status, "fulfilled");
      if (claim.status === "rejected")
        assert.match(claim.reason.message, /got 409/);
      assert.equal(
        (await must("pickups", id)).status,
        claim.status === "fulfilled" ? "CLAIMED" : "OPEN",
      );
    });
  const stock = async () =>
    (await list("inventory")).find(
      (x) => x.pointId === points[0] && x.category === "Blankets",
    )!;
  async function reconcile() {
    const movements = await list("movements"),
      events = await list("audit");
    const allocations = await list("allocations"),
      deliveries = await list("deliveries");
    for (const s of await list("inventory")) {
      const balance = Object.fromEntries(bins.map((bin) => [bin, 0])) as Record<
        Bin,
        number
      >;
      for (const m of movements.filter((m) => m.stockId === s.id)) {
        assert.ok(
          events.some((e) => e.entity === m.entity && e.actor === m.actor),
        );
        if (Object.hasOwn(balance, m.source))
          balance[m.source as Bin] -= m.quantity;
        if (Object.hasOwn(balance, m.destination))
          balance[m.destination as Bin] += m.quantity;
      }
      for (const bin of bins) {
        assert.ok(s[bin] >= 0);
        assert.equal(s[bin], balance[bin], bin);
      }
    }
    for (const r of await list("requests")) {
      const rows = allocations.filter(
        (a) =>
          a.requestId === r.id && ["RESERVED", "IN_TRANSIT"].includes(a.status),
      );
      assert.equal(
        r.committed,
        rows.reduce(
          (n, a) => n + a.quantity - a.delivered - (a.writtenOff ?? 0),
          0,
        ),
      );
      assert.equal(
        r.delivered,
        deliveries
          .filter((d) => d.requestId === r.id)
          .reduce((n, d) => n + d.received, 0),
      );
      assert.ok(r.quantity - r.delivered >= r.committed);
    }
  }
  await t.test(
    "inspection race and exact 15 / 2 / 1 classification",
    async () => {
      const p = "pickups/" + ids.pop();
      await v(p + "/claim", {});
      const lines = [
        ["Good", 15],
        ["Needs cleaning", 2],
        ["Damaged", 1],
      ].map(([condition, quantity]) => ({
        ...blankets,
        pointId: points[0],
        condition,
        quantity,
      }));
      await v(p + "/collect", { lines });
      await v(p + "/collect", { lines }, 409);
      await v(p + "/submit", {});
      await v(p + "/submit", {}, 409);
      await v(p + "/inspect", {}, 403);
      await a(p + "/inspect", { conditions: ["New"] }, 400);
      await winner([a(p + "/inspect", {}), b(p + "/inspect", {})]);
      await v(p + "/claim", {}, 409);
      const stored = await a(p);
      assert.equal(stored.items[0].quantity, 20);
      assert.deepEqual(
        stored.lines.map((l: { quantity: number }) => l.quantity),
        [15, 2, 1],
      );
      const st = await stock();
      assert.deepEqual([st.available, st.quarantined, st.rejected], [15, 2, 1]);
      const path = "inventory/" + st.id + "/reinspect",
        input = { decision: "approve", quantity: 1, reason: "Cleaned" },
        key = randomUUID();
      await a(path, { ...input, quantity: 3 }, 409);
      await a(path, input, 200, key);
      await a(path, input, 409, key);
      await a(path, { ...input, decision: "reject", reason: "Torn" });
      await a(path, input, 409);
      const correction = "inventory/" + st.id + "/correct";
      await a(correction, { ...input, decision: "add", reason: "  " }, 400);
      await v(correction, { ...input, decision: "add" }, 403);
      await a(correction, { ...input, decision: "remove", reason: "Recount" });
      await reconcile();
    },
  );
  const next = "pickups/" + ids.pop();
  await v(next + "/claim", {});
  await v(next + "/collect", {
    lines: [
      { ...blankets, quantity: 35, pointId: points[0], condition: "New" },
      {
        category: "Jackets",
        size: "L",
        quantity: 10,
        pointId: points[1],
        condition: "Good",
      },
    ],
  });
  await v(next + "/submit", {});
  await a(next + "/inspect", { conditions: ["Good", "New"] });
  const create = async (rep: typeof s, quantity: number, priority: string) => {
    const { id } = await rep("requests", {
      ...blankets,
      priority,
      due: due(),
      quantity,
    });
    await a("requests/" + id + "/approve", { version: 1 });
    return id;
  };
  const x = await create(s, 40, "Critical"),
    y = await create(s2, 30, "Normal");
  const plans = async (): Promise<Proposal[]> => a("allocations/recommend");
  const approve = (actor: typeof a, p: Proposal) =>
    actor("allocations/" + p.need.id + "/approve", { token: p.token });
  await t.test(
    "40 plus 30 compete for 50, then release races approval",
    async () => {
      const before = await stock(),
        p = await plans();
      assert.equal(before.available, 50);
      assert.deepEqual(p, await plans());
      assert.deepEqual(await stock(), before);
      assert.deepEqual(
        p.map((i) => i.shortage),
        [0, 20],
      );
      // A valid proposal with an already committed operation ID must roll back in full.
      const duplicateKey = randomUUID();
      await a("notifications/all", {}, 200, duplicateKey);
      const balances = () =>
        Promise.all([
          list("requests"),
          list("inventory"),
          list("allocations"),
          list("movements"),
          list("notifications"),
          list("audit"),
          must("meta", "plan"),
        ]);
      const unchanged = await balances();
      await a(
        "allocations/" + x + "/approve",
        { token: p[0].token },
        409,
        duplicateKey,
      );
      assert.deepEqual(await balances(), unchanged);
      const i = await winner([approve(a, p[0]), approve(b, p[1])]);
      assert.equal((await stock()).reserved, i === 0 ? 40 : 10);
      await approve(
        a,
        (await plans()).find((p) => p.sources.length)!,
      );
      assert.equal((await stock()).reserved, 50);
      await reconcile();
      const reservations = await list("allocations");
      const release = (id: string) =>
        a("allocations/" + id + "/release", { reason: "Re-plan" });
      await release(reservations[0].id);
      const proposal = (await plans()).find((p) => p.sources.length)!;
      await winner([release(reservations[1].id), approve(b, proposal)]);
      await reconcile();
      for (const r of await list("allocations"))
        if (r.status === "RESERVED") await release(r.id);
      assert.equal((await stock()).available, 50);
      const duplicate = randomUUID();
      const original = await stock();
      const stale = new Tx();
      stale.put("keys", { ...original, id: duplicate, version: 0 });
      stale.put("inventory", {
        ...original,
        available: 0,
        version: original.version - 1,
      });
      await assert.rejects(stale.commit());
      assert.deepEqual(await stock(), original);
      assert.equal(await get("keys", duplicate), undefined);
    },
  );
  await t.test("simultaneous request changes and stale preview", async () => {
    const path = "requests/" + x;
    const input = { quantity: 30, reason: "Count revised" };
    const preview = await s(path + "/preview", input);
    await s(path + "/change", { ...input, version: 0 }, 409);
    await winner([
      s(path + "/change", { ...input, version: preview.version }),
      s(path + "/change", { ...input, version: preview.version, quantity: 31 }),
    ]);
    await s(
      path + "/change",
      { ...input, version: preview.version, quantity: 32 },
      409,
    );
    if ((await a(path)).quantity !== 30)
      await s(path + "/change", { ...input, version: (await a(path)).version });
    await approve(a, (await plans())[0]);
    await reconcile();
  });
  await t.test(
    "inactive shelters and pending changes pause new work, preserving history",
    async () => {
      const allocation = (await list("allocations")).find(
        (r) => r.requestId === x && r.status === "RESERVED",
      )!;
      const path =
        "deliveries/" +
        (await a("deliveries", { allocationId: allocation.id })).id;
      const destination = "shelters/" + allocation.shelterId;
      const saved = await a(destination);
      const original = await stock();
      const pause = async () => {
        await v(path, undefined, 404);
        await v(path + "/claim", {}, 409);
        assert.equal((await a(path)).status, "OPEN");
        assert.equal((await v("dashboard")).deliveries.length, 0);
        assert.deepEqual(await stock(), original);
      };
      await a(destination, {
        ...saved,
        version: (await a(destination)).version,
        active: false,
      });
      await s(
        "requests/" + x + "/change",
        {
          version: (await must("requests", x)).version,
          quantity: 31,
          reason: "Larger census",
        },
        409,
      );
      await pause();
      await a(destination, {
        ...saved,
        version: (await a(destination)).version,
        active: true,
      });
      await s("requests/" + x + "/change", {
        version: (await must("requests", x)).version,
        quantity: 29,
        reason: "Lower census",
      });
      await pause();
      await a("requests/" + x + "/decline-change", {
        version: (await must("requests", x)).version,
      });
      await v(path + "/collect", {}, 403);
      await v(path + "/claim", {});
      await a(destination, {
        ...saved,
        version: (await a(destination)).version,
        active: false,
      });
      await v(path + "/collect", {}, 409);
      assert.equal((await v(path)).status, "CLAIMED");
      await v(path + "/release", {});
      await a(path + "/cancel", {});
      await a(destination, {
        ...saved,
        version: (await a(destination)).version,
        active: true,
      });
      assert.equal((await a(path)).status, "CANCELLED");
      assert.deepEqual(await stock(), original);
      await reconcile();
    },
  );
  await t.test(
    "delivery claim and confirm races, 25 of 30, concurrent return",
    async () => {
      const r = (await list("allocations")).find(
        (r) => r.requestId === x && r.status === "RESERVED",
      )!;
      const id = (await a("deliveries", { allocationId: r.id })).id;
      const path = "deliveries/" + id + "/";
      await a("collection-points/" + points[0], {
        ...center,
        version: 1,
        name: "Depot 0",
        active: false,
      });
      await v(path + "claim", {}, 409);
      await v("deliveries/" + id, undefined, 404);
      await a("collection-points/" + points[0], {
        ...center,
        version: 2,
        name: "Depot 0",
      });
      const i = await winner(volunteers.map((r) => r.call(path + "claim", {})));
      const actor = volunteers[i].call;
      await actor(path + "confirm", { code: "000000" }, 409);
      await actor(path + "collect", { quantity: 31 }, 400);
      await actor(path + "collect", {});
      await reconcile();
      await actor(path + "release", {}, 409);
      await a(path + "cancel", {}, 409);
      await s(
        "requests/" + x + "/cancel",
        {
          version: (await must("requests", x)).version,
          quantity: 0,
          reason: "Invalid",
        },
        409,
      );
      await actor(path + "dispatch", {});
      await actor(path + "request-confirmation", {});
      const issue = (received: number) =>
        s(path + "generate-code", { received });
      await allowRateWindow(600);
      await issue(28);
      await issue(27);
      await issue(26);
      const old = await issue(29),
        fresh = await issue(25);
      await s(path + "generate-code", { received: 25 }, 429);
      assert.notEqual(old.code, fresh.code);
      await actor(path + "confirm", { code: old.code }, 400);
      const otp = await must("otp", id);
      assert.equal(otp.received, 25);
      assert.ok(!("code" in otp) && otp.digest !== fresh.code);
      assert.ok(!("code" in (await actor("deliveries/" + id))));
      const confirm = () => actor(path + "confirm", { code: fresh.code });
      await winner([confirm(), confirm(), confirm()]);
      assert.equal((await stock()).inTransit, 5);
      assert.equal((await stock()).delivered, 25);
      assert.equal((await must("requests", x)).committed, 5);
      await s(
        "requests/" + x + "/change",
        {
          version: (await must("requests", x)).version,
          quantity: 24,
          reason: "Below confirmed",
        },
        409,
      );
      await reconcile();
      const [issueRecord] = await list("discrepancies");
      let left = 5;
      const identified = r.parts!.map((part) => {
        const returned = Math.min(left, part.quantity);
        left -= returned;
        return { id: part.id, returned, lost: 0, damaged: 0 };
      });
      const resolve = (actor: typeof a) =>
        actor("discrepancies/" + issueRecord.id + "/resolve", {
          resolution: "returned",
          identified,
          reason: "Count verified",
        });
      await winner([resolve(a), resolve(b)]);
      assert.equal((await stock()).quarantined, 5);
      assert.equal((await stock()).available, 20);
      assert.equal((await must("requests", x)).committed, 0);
      assert.equal((await must("requests", y)).committed, 0);
      const notices = await list("notifications");
      for (const message of [
        "Pickup assigned",
        "Assignment released",
        "Donation collected",
        "Inspection pending",
        "New shelter request",
        "Reserved ",
        "Delivery assigned",
        "Confirmed 25",
        "Inventory shortage",
        "units unreceived",
        "Changed ·",
      ])
        assert.ok(
          notices.some((n) => n.message.includes(message)),
          message,
        );
      const shelter = (await s("auth/me")).shelterId;
      const other = notices.find((n) => n.audience === shelter)!;
      await s2("notifications/" + other.id, undefined, 404);
      await s2("notifications/" + other.id, {}, 403);
      await reconcile();
    },
  );
});

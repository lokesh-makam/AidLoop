import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./fixture";
import { user, center, location, donation, blankets, due } from "./scenarios";
import type { Proposal } from "../../shared/model";

test("independent review regressions", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const { list, must, Tx } = await import("../src/repositories/store");
  const a = f.admin,
    second = await user(f, "Coordinator", "casey");
  const points: string[] = [];
  for (let i = 0; i < 11; i++)
    points.push(
      (
        await a("collection-points", {
          ...center,
          name: "Point " + i,
          address: "Depot private " + i,
        })
      ).id,
    );
  const h = (await a("shelters", { ...location, address: "Private haven" })).id;
  const h2 = (await a("shelters", { ...location, name: "Other shelter" })).id;
  const rep = await user(f, "Shelter", "receiver", h),
    s = rep.call,
    other = (await user(f, "Shelter", "other", h2)).call;
  const runner = await user(f, "Volunteer", "primary"),
    v = runner.call,
    backup = await user(f, "Volunteer", "backup"),
    w = backup.call;
  const version = async (path: string) => ({
    version: (await a(path)).version,
  });
  const plans = async (): Promise<Proposal[]> => a("allocations/recommend");
  const plan = async (id: string) =>
    (await plans()).find((p) => p.need.id === id)!;
  const offer = async (lines: object[]) => {
    const p =
      "pickups/" +
      (await a("pickups", { ...donation(), notes: "Private instructions" })).id;
    await v(p + "/claim", {});
    await v(p + "/collect", { lines });
    await v(p + "/submit", {});
    return p;
  };
  const create = async (
    quantity: number,
    priority: string,
    actor = s,
    category = "Blankets",
  ) => {
    const id = (
      await actor("requests", {
        ...blankets,
        category,
        quantity,
        priority,
        due: due(),
      })
    ).id;
    await a("requests/" + id + "/approve", { version: 1 });
    return id;
  };
  const decide = async (id: string, action: string) =>
    a("allocations/" + id + "/" + action, { token: (await plan(id)).token });
  const hidden = async (actor: typeof a, paths: string[], values: string[]) => {
    for (const path of paths) {
      const payload = JSON.stringify(await actor(path));
      for (const value of values)
        assert.ok(
          !payload.includes(value),
          path + " exposed a restricted field",
        );
    }
  };
  await t.test(
    "versions, redaction of donor data, expiry and legacy locality",
    async () => {
      for (const path of ["shelters/" + h, "collection-points/" + points[0]]) {
        const old = await a(path);
        await a(path, { ...old, contactPerson: "Changed" });
        await a(path, old, 409);
        assert.equal((await a(path)).contactPerson, "Changed");
      }
      const p =
        "pickups/" +
        (await a("pickups", { ...donation(), notes: "Private instructions" }))
          .id;
      const check = (actor: typeof a) =>
        hidden(
          actor,
          [
            "dashboard",
            "pickups",
            p,
            "pickups?q=Winter",
            "notifications",
            "audit",
          ],
          [
            "Sam Winter",
            "sam@example.org",
            "4 North Example Road",
            "Private instructions",
          ],
        );
      await check(w);
      assert.equal((await w("pickups?q=westside")).total, 1);
      await v(p + "/claim", {});
      assert.equal((await v(p)).contact, donation().contact);
      await w(p, undefined, 404);
      const record = await must("pickups", p.split("/")[1]);
      const tx = new Tx();
      tx.put("pickups", { ...record, expires: Date.now() - 1 });
      await tx.commit();
      await check(v);
      await v(p + "/release", {});
      await check(v);
      await w(p + "/claim", {});
      await a(p + "/cancel", {});
      await check(w);
      const old = { ...donation(), area: undefined, city: undefined };
      const legacy = "pickups/" + (await a("pickups", old)).id;
      assert.equal((await v(legacy)).area, undefined);
      assert.equal((await v(legacy)).address, undefined);
    },
  );
  await t.test(
    "11 sources, multiple durable rejections, race and second batch",
    async () => {
      const p = await offer(
        points.map((pointId) => ({
          ...blankets,
          quantity: 1,
          condition: "Good",
          pointId,
        })),
      );
      await a(p + "/inspect", {});
      await hidden(
        v,
        [p, "pickups", "dashboard", "audit", "notifications"],
        ["Private instructions", "Sam Winter", "4 North Example Road"],
      );
      const high = await create(11, "Critical"),
        mid = await create(1, "High", other),
        low = await create(1, "Normal");
      const first = await plan(high);
      assert.deepEqual(
        [first.sources.length, first.shortage, first.deferred],
        [10, 0, 1],
      );
      assert.equal((await plan(mid)).sources.length, 1);
      await decide(high, "reject");
      await decide(mid, "reject");
      await a("collection-points", { ...center, name: "Unrelated" });
      assert.ok((await plan(high)).declined && (await plan(mid)).declined);
      assert.equal((await plan(low)).sources.length, 1);
      await a("allocations/" + high + "/approve", { token: first.token }, 409);
      const token = (await plan(high)).token;
      const race = async (action: string, token: string) => {
        const results = await Promise.allSettled(
          [a, second.call].map((actor) =>
            actor("allocations/" + high + "/" + action, { token }),
          ),
        );
        assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
        assert.ok(
          results.some(
            (r) => r.status === "rejected" && /got 409/.test(r.reason.message),
          ),
        );
      };
      await race("reconsider", token);
      await race("approve", (await plan(high)).token);
      assert.equal((await plan(high)).slots, 0);
      const held = (await list("allocations")).filter(
        (r) => r.requestId === high,
      );
      assert.equal(held.length, 10);
      const d =
        "deliveries/" +
        (await a("deliveries", { allocationId: held[0].id })).id;
      await v(d + "/claim", {});
      await v(d + "/collect", {});
      assert.equal((await plan(high)).slots, 1);
      await decide(high, "approve");
      assert.equal((await must("requests", high)).committed, 11);
      assert.equal(
        (await list("inventory")).reduce((n, i) => n + i.reserved, 0),
        10,
      );
      assert.ok((await plan(mid)).declined);
    },
  );
  const pointId = points[0],
    gloves = { category: "Gloves", quantity: 18 };
  await t.test(
    "split quantities, reasoned counts, classifications and concurrent inspection",
    async () => {
      const p = await offer([
        { ...gloves, pointId, condition: "Good" },
        {
          category: "Jackets",
          size: "M",
          quantity: 6,
          pointId,
          condition: "New",
        },
      ]);
      const single = {
        quantity: 18,
        counts: { New: 0, Good: 15, "Needs cleaning": 2, Damaged: 1 },
      };
      const corrected = {
        quantity: 5,
        counts: { New: 2, Good: 3, "Needs cleaning": 0, Damaged: 0 },
      };
      await a(p + "/inspect", { inspection: [single, corrected] }, 400);
      const other = { ...corrected, reason: "Physical recount" };
      for (const Good of [14, 16, -1, 1.5])
        await a(
          p + "/inspect",
          {
            inspection: [
              { ...single, counts: { ...single.counts, Good } },
              other,
            ],
          },
          400,
        );
      const input = { inspection: [single, other] };
      const results = await Promise.allSettled([
        a(p + "/inspect", input),
        second.call(p + "/inspect", input),
      ]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      await a(p + "/inspect", input, 409);
      const saved = await a(p);
      assert.equal(saved.lines[1].quantity, 6);
      assert.deepEqual(saved.inspection, input.inspection);
      const stocks = await list("inventory"),
        g = stocks.find((x) => x.category === "Gloves")!;
      assert.deepEqual([g.available, g.quarantined, g.rejected], [15, 2, 1]);
      assert.equal(stocks.find((x) => x.size === "M")!.available, 5);
    },
  );
  const id = await create(11, "Critical", s, "Gloves"),
    req = "requests/" + id;
  const amend = async (quantity: number) =>
    s(req + "/change", {
      quantity,
      reason: "Census change",
      ...(await version(req)),
    });
  const review = async (action: string) =>
    a(req + "/" + action, await version(req));
  await t.test(
    "increases require review, decline preserves original and approval is versioned",
    async () => {
      await amend(100);
      assert.equal((await a(req)).quantity, 11);
      assert.equal((await plan(id)).sources[0].quantity, 11);
      assert.equal((await a(req)).change.additionalShortage, 85);
      const stale = await version(req);
      await review("decline-change");
      assert.equal((await a(req)).quantity, 11);
      await amend(30);
      await a(req + "/accept-change", stale, 409);
      await review("accept-change");
      assert.equal((await plan(id)).shortage, 15);
      await decide(id, "approve");
      await amend(32);
      assert.equal((await a(req)).committed, 15);
      await review("decline-change");
      await amend(15);
      assert.equal((await a(req)).status, "ALLOCATED");
      await amend(18);
      assert.equal((await a(req)).quantity, 15);
      for (const term of [
        "Change pending",
        "Change approved",
        "Change rejected",
      ]) {
        for (const audience of [h, "Coordinator"])
          assert.ok(
            (await list("notifications")).some(
              (n) => n.audience === audience && n.message.startsWith(term),
            ),
          );
      }
    },
  );
  const allocation = (await list("allocations")).find(
    (x) => x.requestId === id,
  )!;
  const d =
    "deliveries/" +
    (
      await a("deliveries", {
        allocationId: allocation.id,
        notes: "Confidential route",
      })
    ).id;
  await t.test(
    "delivery privacy, custody transfer, deactivation barriers and code revocation",
    async () => {
      const safe = async (actor: typeof a) =>
        hidden(
          actor,
          [
            "dashboard",
            "deliveries",
            "deliveries?q=Confidential",
            "notifications",
            "audit",
            "collection-points",
            "shelters",
          ],
          [
            "Confidential route",
            "Private haven",
            "Depot private 0",
            "Sensitive handoff",
          ],
        );
      await safe(w);
      assert.ok(!(await w(d)).notes);
      await w(d + "/claim", {});
      assert.equal((await w(d)).notes, "Confidential route");
      await w(d + "/release", {});
      await safe(w);
      await w(d + "/claim", {});
      await review("decline-change");
      await amend(16);
      await w(d + "/collect", {});
      await review("decline-change");
      for (const path of [
        "users/" + backup.id,
        "users/" + rep.id,
        "shelters/" + h,
        "collection-points/" + pointId,
      ]) {
        await a(path, { ...(await a(path)), active: false }, 409);
        assert.ok((await a(path)).active);
      }
      await a(d + "/handoff", {
        volunteerId: runner.id,
        reason: "Sensitive handoff",
      });
      await safe(w);
      await w(d, undefined, 404);
      await v(d + "/dispatch", {});
      await v(d + "/request-confirmation", {});
      const another = await user(f, "Shelter", "alternate", h);
      const key = randomUUID(),
        proof = await another.call(
          d + "/generate-code",
          { received: 10 },
          200,
          key,
        );
      const replay = await another.call(
        d + "/generate-code",
        { received: 10 },
        409,
        key,
      );
      assert.ok(replay.processed && replay.regenerate && !replay.code);
      await a("users/" + another.id, { active: false, version: 1 });
      await another.call("auth/me", undefined, 401);
      await a("users/" + another.id, { active: true, version: 1 }, 409);
      await a("users/" + another.id, { active: true, version: 2 });
      await v(d + "/confirm", { code: proof.code }, 400);
      await other(d + "/generate-code", { received: 10 }, 403);
      const site = await must("shelters", h);
      const off = new Tx();
      off.put("shelters", { ...site, active: false });
      await off.commit();
      await s(d + "/generate-code", { received: 10 }, 409);
      const on = new Tx();
      on.put("shelters", { ...(await must("shelters", h)), active: true });
      await on.commit();
      const fresh = await s(d + "/generate-code", { received: 10 });
      const wrong = { code: fresh.code === "000000" ? "111111" : "000000" };
      const badKey = randomUUID();
      await v(d + "/confirm", wrong, 400, badKey);
      await v(d + "/confirm", wrong, 400, badKey);
      assert.equal((await must("otp", d.split("/")[1])).attempts, 1);
      await v(d + "/confirm", { code: fresh.code });
    },
  );
  await t.test(
    "mixed partial return, loss, damage and verified subsequent delivery",
    async () => {
      const issue = (await list("discrepancies")).find(
        (x) => x.deliveryId === d.split("/")[1],
      )!;
      const path = "discrepancies/" + issue.id;
      assert.equal(issue.remaining, 5);
      await amend(20);
      await review("decline-change");
      const resolve = (
        returned: number,
        lost: number,
        damaged: number,
        redeliver: number,
        version: number,
        status = 200,
      ) =>
        a(
          path + "/resolve",
          {
            version,
            reason: "Verified",
            quantities: { returned, lost, damaged, redeliver },
          },
          status,
        );
      await resolve(3, 3, 0, 0, 1, 400);
      await resolve(1, 1, 0, 0, 1);
      await resolve(1, 1, 0, 0, 1, 409);
      assert.equal((await a(path)).remaining, 3);
      await resolve(1, 0, 1, 1, 2);
      await s(d + "/generate-code", { received: 12 }, 400);
      const proof = await s(d + "/generate-code", { received: 11 });
      await v(d + "/confirm", { code: proof.code });
      assert.equal((await a(path)).remaining, 0);
      assert.equal((await a(path)).history.length, 3);
      const stock = (await list("inventory")).find(
        (r) => r.category === "Gloves",
      )!;
      assert.deepEqual(
        [
          stock.delivered,
          stock.quarantined,
          stock.rejected,
          stock.lost,
          stock.damaged,
          stock.inTransit,
        ],
        [11, 4, 1, 1, 1, 0],
      );
      assert.equal((await a(req)).committed, 0);
      assert.equal((await plan(id)).shortage, 4);
      assert.ok(!(await v(d)).notes);
      assert.equal((await a(d + "/timeline")).entries[0].label, "Created");
    },
  );
  await t.test(
    "pending edits, approval races and closed CSV demand",
    async () => {
      const make = async () =>
        "requests/" +
        (
          await s("requests", {
            category: "Socks",
            priority: "High",
            quantity: 7,
            due: due(),
          })
        ).id;
      const p = await make(),
        cancelled = await make(),
        rejected = await make(),
        pending = await make();
      await s(p + "/change", { quantity: 12, reason: "More", version: 1 });
      await a(p + "/approve", { version: 1 }, 409);
      await s(p + "/change", { quantity: 9, reason: "Fewer", version: 2 });
      assert.equal((await a(p)).status, "PENDING");
      await a(p + "/approve", { version: 3 });
      await s(p + "/change", { quantity: 14, reason: "More", version: 4 });
      const reviews = await Promise.allSettled([
        a(p + "/accept-change", { version: 5 }),
        second.call(p + "/decline-change", { version: 5 }),
      ]);
      assert.equal(reviews.filter((r) => r.status === "fulfilled").length, 1);
      assert.ok(
        reviews.some(
          (r) => r.status === "rejected" && /got 409/.test(r.reason.message),
        ),
      );
      await s(cancelled + "/cancel", {
        quantity: 0,
        reason: "Closed",
        version: 1,
      });
      await a(rejected + "/reject", { version: 1 });
      const login = await fetch(f.url + "auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Blanket-Run": "1" },
        body: JSON.stringify({
          email: "coord@example.org",
          password: f.password,
        }),
      });
      const res = await fetch(f.url + "reports/requests?category=Socks", {
        headers: { cookie: login.headers.get("set-cookie")!.split(";")[0] },
      });
      assert.equal(res.status, 200);
      const [header, ...lines] = (await res.text()).split("\r\n");
      const rows = lines.map((line) =>
        Object.fromEntries(
          line.split(",").map((v, i) => [header.split(",")[i], JSON.parse(v)]),
        ),
      );
      assert.equal(rows.length, 4);
      const find = (path: string) =>
        rows.find((r) => r.id === path.split("/")[1])!;
      for (const path of [cancelled, rejected, pending]) {
        const item = find(path);
        assert.deepEqual(
          [
            item.quantity,
            item.outstanding,
            item.unallocated,
            item.pendingApproval,
          ],
          ["7", "0", "0", path === pending ? "7" : "0"],
        );
        assert.ok(!(await plans()).some((plan) => plan.need.id === item.id));
      }
      assert.equal(Number(find(p).outstanding), (await a(p)).quantity);
    },
  );
  await t.test(
    "20 mixed inspection lines fit one transaction and pending inspection protects site",
    async () => {
      const p = await offer(
        Array.from({ length: 20 }, (_, i) => ({
          category: "Caps",
          size: "size" + i,
          pointId,
          quantity: 4,
          condition: "Good",
        })),
      );
      const site = "collection-points/" + pointId;
      await a(site, { ...(await a(site)), active: false }, 409);
      const inspection = Array.from({ length: 20 }, () => ({
        quantity: 4,
        counts: { New: 1, Good: 1, "Needs cleaning": 1, Damaged: 1 },
      }));
      await a(p + "/inspect", { inspection });
      const stocks = (await list("inventory")).filter(
        (r) => r.category === "Caps",
      );
      assert.equal(stocks.length, 20);
      for (const row of stocks)
        assert.deepEqual(
          [row.available, row.quarantined, row.rejected],
          [2, 1, 1],
        );
    },
  );
  await t.test(
    "operation keys bind normalized payloads, path and actor without retaining secrets",
    async () => {
      const key = randomUUID(),
        body = donation();
      await a("pickups", body, 201, key);
      const replay = await a(
        "pickups",
        Object.fromEntries(Object.entries(body).reverse()),
        409,
        key,
      );
      assert.equal(replay.processed, true);
      assert.ok(
        !(await a("pickups", { ...body, donor: "Different" }, 409, key))
          .processed,
      );
      assert.ok(!(await a("shelters", location, 409, key)).processed);
      await second.call("pickups", body, 201, key);
      const rows = (await list("keys")).filter((k) => k.id.endsWith(key));
      assert.equal(rows.length, 2);
      assert.ok(rows.every((k) => k.fingerprint?.length === 64));
      assert.ok(!JSON.stringify(rows).includes(body.contact));
    },
  );
});

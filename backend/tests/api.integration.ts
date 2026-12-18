import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture, secret } from "./fixture";
import { blankets, center, location, donation, user, due } from "./scenarios";
test("API and session security", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const { admin: a } = f;
  const { Tx, must, list, sha } = await import("../src/repositories/store");
  const path = (p: string) => f.url + p;
  const headers = {
    "Content-Type": "application/json",
    "X-Blanket-Run": "1",
    "Idempotency-Key": randomUUID(),
  };
  const login = { email: "coord@example.org", password: f.password };
  await t.test(
    "invalid credentials, JSON, cross-origin requests, headers and expiry",
    async () => {
      for (const body of [
        {},
        { email: "not an email", password: secret() },
        { email: login.email, password: "" },
        { ...login, email: { $ne: null } },
      ])
        await f.agent()("auth/login", body, 400);
      for (const endpoint of [
        "dashboard",
        "users",
        "reports/inventory",
        "pickups",
        "audit",
        "deliveries",
      ])
        await f.agent()(endpoint, undefined, 401);
      const raw = async (body: string, origin = "") =>
        fetch(path("auth/login"), {
          method: "POST",
          headers: { ...headers, Origin: origin },
          body,
        });
      const malformed = await raw("{");
      assert.equal(malformed.status, 400);
      assert.doesNotMatch(
        await malformed.text(),
        /stack|SyntaxError|at .*\.ts/,
      );
      const cross = await raw(
        JSON.stringify(login),
        "https://untrusted.example",
      );
      assert.equal(cross.status, 403);
      assert.equal(cross.headers.get("access-control-allow-origin"), null);
      const response = await raw(JSON.stringify(login));
      const cookie = response.headers.get("set-cookie")!;
      assert.match(cookie, /HttpOnly/i);
      assert.match(cookie, /SameSite=Strict/i);
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.equal(response.headers.get("cache-control"), "no-store");
      const token = cookie.split(";")[0].split("=")[1];
      const payload = await response.json();
      assert.ok(
        !("hash" in payload) && !JSON.stringify(payload).includes(token),
      );
      const session = await must("sessions", sha(token));
      const tx = new Tx();
      tx.put("sessions", { ...session, expires: Date.now() - 1 });
      await tx.commit();
      for (const value of [token, secret()])
        assert.equal(
          (
            await fetch(path("auth/me"), {
              headers: { cookie: "blanket_session=" + value },
            })
          ).status,
          401,
        );
      await a(
        "auth/change-password",
        { current: secret(), password: secret() },
        400,
      );
      await a(
        "users",
        {
          name: "Casey",
          role: "Volunteer",
          email: "new@example.org",
          password: " ".repeat(12),
        },
        400,
      );
      await a("users", { ...login, role: "Coordinator", name: "Invalid" }, 400);
      await a("users", { ...login, role: "Volunteer", name: "Duplicate" }, 409);
    },
  );
  const { id: shelterId } = await a("shelters", location);
  const { id: pointId } = await a("collection-points", center);
  const volunteer = await user(f, "Volunteer", "pat");
  const { call: v } = volunteer;
  const { call: s } = await user(f, "Shelter", "taylor", shelterId);
  await t.test(
    "directory validation, normalized duplicates, state and ownership",
    async () => {
      for (const key of ["collection-points", "shelters"]) {
        for (const changes of [
          { name: " " },
          { name: "x".repeat(161) },
          { address: "" },
          { contact: "abc@" },
          { latitude: 91, longitude: 2 },
          { latitude: 0 },
          { latitude: 0, longitude: -181 },
        ])
          await a(key, { ...center, ...changes }, 400);
        await a(key, { ...center, name: "  river   house " }, 409);
        const recordId = key === "shelters" ? shelterId : pointId;
        const full = key + "/" + recordId;
        await a(full, {
          ...center,
          version: 1,
          latitude: 90,
          longitude: -180,
          active: false,
        });
        assert.equal((await a(full)).active, false);
        assert.equal((await a(key + "?q=northport&limit=1")).total, 1);
        if (key === "shelters")
          await s(
            "requests",
            { ...blankets, due: due(), priority: "Normal" },
            409,
          );
        await a(full, { ...center, version: 2, latitude: -90, longitude: 180 });
        assert.equal((await a(full)).latitude, -90);
        await a(key + "/" + randomUUID(), center, 404);
      }
      for (const actor of [v, s]) {
        for (const p of [
          "users",
          "inventory",
          "reports/requests",
          "movements",
          "allocations/recommend",
        ])
          await actor(p, undefined, 403);
        for (const p of [
          "inventory/none/correct",
          "users",
          "users/" + volunteer.id,
          "shelters",
          "allocations/none/approve",
          "collection-points",
        ])
          await actor(p, { ...center, role: "Coordinator", active: true }, 403);
      }
      await a("users/" + volunteer.id, { version: 1, active: false });
      await v("pickups/" + randomUUID() + "/claim", {}, 401);
      await f.agent()(
        "auth/login",
        { email: volunteer.email, password: volunteer.password },
        401,
      );
      await a("users/" + volunteer.id, { version: 2, active: true });
      await v("auth/me", undefined, 401);
      await v("auth/login", {
        email: volunteer.email,
        password: volunteer.password,
      });
      const data = await a("dashboard");
      assert.ok(
        data.users.every((u: object) => !("hash" in u) && !("epoch" in u)),
      );
    },
  );
  await t.test(
    "CSV row counts, quoting, formula protection and category filters",
    async () => {
      const { id } = await a("pickups", {
        ...donation(),
        items: [
          blankets,
          { category: "Other", supply: '=gear,"camp"', quantity: 2 },
        ],
      });
      const p = "pickups/" + id;
      await v(p + "/claim", {});
      await v(p + "/collect", {
        lines: [
          { ...blankets, pointId, condition: "Good" },
          {
            category: "Other",
            supply: '=gear,"camp"',
            size: "+test",
            quantity: 2,
            pointId,
            condition: "Good",
          },
        ],
      });
      await v(p + "/submit", {});
      await a(p + "/inspect", {});
      const res = await fetch(path("auth/login"), {
        method: "POST",
        headers,
        body: JSON.stringify(login),
      });
      const read = async (query: string) => {
        const result = await fetch(path("reports/inventory" + query), {
          headers: { cookie: res.headers.get("set-cookie")!.split(";")[0] },
        });
        assert.equal(result.status, 200);
        return (await result.text()).split("\r\n");
      };
      assert.equal((await read("")).length, 3);
      const rows = await read("?category=Other");
      assert.equal(rows.length, 2);
      assert.ok(rows[1].includes(`"'=gear,""camp"""`));
      assert.ok(rows[1].includes(`"'+TEST"`));
      assert.ok(!rows[1].includes("Blankets") && rows[1].includes('"2"'));
      assert.equal((await read("?category=Caps")).length, 1);
    },
  );
  await t.test(
    "offers, updates, cancellation, invalid inputs and protected claims",
    async () => {
      const offer = donation();
      const past = new Date(0).toISOString();
      for (const patch of [
        { donor: " " },
        { address: " " },
        { contact: "invalid" },
        { pickupAt: "no" },
        { pickupAt: past },
        { items: [] },
        { items: [{ quantity: 1 }] },
      ])
        await a("pickups", { ...offer, ...patch }, 400);
      for (const quantity of [0, -1, 2.5, 1000001, {}, null]) {
        const item = { ...blankets, quantity };
        await a("pickups", { ...offer, items: [item] }, 400);
        await s("requests", { ...item, priority: "Normal", due: due() }, 400);
      }
      await s("requests", { ...blankets, priority: "High", due: past }, 400);
      const key = randomUUID();
      const { id } = await s(
        "requests",
        {
          ...blankets,
          priority: "Normal",
          due: due(),
          shelterId: randomUUID(),
          status: "FULFILLED",
        },
        201,
        key,
      );
      await s(
        "requests",
        { ...blankets, priority: "Normal", due: due() },
        409,
        key,
      );
      const r = await must("requests", id);
      assert.equal(r.shelterId, shelterId);
      assert.equal(r.status, "PENDING");
      const preview = "requests/" + id + "/preview";
      const change = { quantity: r.quantity - 1, reason: "Updated count" };
      await s(preview, { ...change, quantity: r.quantity }, 400);
      await s(preview, { ...change, version: 0 }, 409);
      await v(preview, change, 403);
      assert.equal(
        (await s(preview, { ...change, version: r.version })).version,
        r.version,
      );
      await v("requests/" + id + "/approve", {}, 403);
      await a("requests/" + id + "/reject", { version: 1 });
      assert.equal((await must("requests", id)).status, "REJECTED");
      const before = await list("inventory");
      const p = "pickups/" + (await a("pickups", offer)).id;
      const edit = {
        ...offer,
        version: 1,
        items: [blankets, { category: "Gloves", quantity: 5, size: "m" }],
        notes: "Gate two",
      };
      await v(p + "/edit", edit, 403);
      await a(p + "/edit", edit);
      await a(p + "/edit", edit, 409);
      assert.equal((await a(p)).items[1].size, "M");
      assert.equal(before.length, 2);
      assert.deepEqual(await list("inventory"), before);
      await s(p + "/claim", {}, 403);
      await v("pickups/" + randomUUID() + "/claim", {}, 404);
      await v(p + "/claim", {});
      await a(p + "/edit", { ...edit, version: 3 }, 409);
      await v(
        p + "/collect",
        { lines: [{ ...blankets, condition: "New", pointId: randomUUID() }] },
        404,
      );
      await v(
        p + "/collect",
        { lines: [{ ...blankets, condition: "New", pointId, quantity: -3 }] },
        400,
      );
      await a(p + "/cancel", {});
      await v(p + "/claim", {}, 409);
      assert.equal((await a(p)).status, "CANCELLED");
    },
  );
});

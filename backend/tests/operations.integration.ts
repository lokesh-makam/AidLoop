import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { allowRateWindow, fixture, secret } from "./fixture";
import type { Notice } from "../../shared/model";
test("job deduplication, operation IDs, rollback and persisted access", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const { admin } = f;
  const { reminders } = await import("../src/jobs/reminders");
  const { Tx, row, get, list, must } =
    await import("../src/repositories/store");
  const password = secret();
  const credentials = { email: "task@example.org", password };
  const { id } = await admin("users", {
    ...credentials,
    name: "Runner",
    role: "Volunteer",
  });
  const v = f.agent();
  await v("auth/login", credentials);
  const offer = {
    donor: "Desk",
    address: "Test",
    contact: "reception@example.org",
    items: [{ category: "Caps", quantity: 3 }],
    pickupAt: new Date(Date.now() + 60000).toISOString(),
  };
  const key = randomUUID();
  const pickup = await admin("pickups", offer, 201, key);
  await admin("pickups", offer, 409, key);
  assert.equal((await list("pickups")).length, 1);
  const path = "pickups/" + pickup.id;
  await v(path + "/claim", {});
  await reminders(Date.now() + 70000);
  await reminders(Date.now() + 70000);
  const later = Date.now() + 8 * 86400000;
  await reminders(later);
  await reminders(later);
  await reminders(later);
  assert.equal((await v(path)).status, "OPEN");
  const notices: Notice[] = (await v("notifications")).items;
  assert.equal(
    notices.filter((n) => n.message === "Assignment expired").length,
    1,
  );
  assert.equal(notices.filter((n) => n.message === "Overdue pickup").length, 1);
  await v("notifications/" + notices[0].id, {});
  assert.equal((await v("notifications/" + notices[0].id)).read, true);
  await v("notifications/all", {});
  assert.ok((await v("notifications")).items.every((n: Notice) => n.read));
  const tx = new Tx(),
    marker = row();
  tx.put("keys", marker);
  const m = await must("users", id);
  tx.put("users", { ...m, version: m.version + 1, active: false });
  await assert.rejects(() => tx.commit());
  assert.equal(await get("keys", marker.id), undefined);
  assert.ok((await v("auth/me")).active);
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      'import {must} from "./backend/src/repositories/store.ts"; console.log((await must("pickups",process.env.PICKUP_ID)).status)',
    ],
    { env: { ...process.env, PICKUP_ID: pickup.id } },
  );
  let out = "";
  child.stdout.on("data", (b) => (out += b));
  assert.equal((await once(child, "close"))[0], 0);
  assert.equal(out.trim(), "OPEN");
  const url = f.url;
  const login = await fetch(url + "auth/login", {
    method: "POST",
    headers: { "X-Blanket-Run": "1", "Content-Type": "application/json" },
    body: JSON.stringify({ email: "coord@example.org", password: f.password }),
  });
  for (const name of ["deliveries", "inventory", "requests"]) {
    const res = await fetch(url + "reports/" + name, {
      headers: { cookie: login.headers.get("set-cookie")!.split(";")[0] },
    });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /^id,category/);
  }
  await allowRateWindow(300);
  for (let i = 0; i < 10; i++)
    await f.agent()(
      "auth/login",
      { email: "missing@example.org", password },
      401,
    );
  await f.agent()(
    "auth/login",
    { email: "missing@example.org", password },
    429,
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import { fixture, secret } from "./fixture";
test("setup lock, cookie session, CSRF, password revocation and logout", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const { setup } = await import("../src/auth/password");
  await assert.rejects(() => setup("Another", "admin@example.org", secret()));
  await f.agent()("auth/me", undefined, 401);
  const credentials = { email: "coord@example.org", password: f.password };
  assert.equal(
    (
      await fetch(f.url + "auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials),
      })
    ).status,
    403,
  );
  const me = await f.admin("auth/me");
  assert.equal(me.role, "Coordinator");
  assert.ok(!me.hash);
  const second = f.agent();
  await second("auth/login", credentials);
  const next = secret();
  await f.admin("auth/change-password", {
    current: f.password,
    password: next,
  });
  await second("auth/me", undefined, 401);
  await second("auth/login", credentials, 401);
  await second("auth/login", { ...credentials, password: next });
  await second("auth/logout", {});
  await second("auth/me", undefined, 401);
});

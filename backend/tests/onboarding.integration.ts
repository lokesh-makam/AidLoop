import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, secret } from "./fixture";
import { profile, org } from "./scenarios";
test("registration, approval, single-use links and owner migration", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const { get, Tx, must, sha } = await import("../src/repositories/store");
  const { migrateOwner } = await import("../src/auth/password");
  const admin = f.admin,
    owner = await admin("auth/me");
  const old = new Tx();
  old.put("users", { ...(await must("users", owner.id)), isOwner: undefined });
  old.put("meta", { ...(await must("meta", "coordinator")), number: 1 });
  await old.commit();
  await migrateOwner();
  await migrateOwner();
  assert.equal((await admin("auth/me")).isOwner, true);
  const { row } = await import("../src/repositories/store");
  const stock = {
    ...row(),
    pointId: "legacy",
    category: "Blankets" as const,
    size: "",
    supply: "",
    available: 8,
    reserved: 2,
    quarantined: 1,
    delivered: 3,
    inTransit: 4,
    damaged: 0,
    lost: 0,
    rejected: 0,
  };
  const seed = new Tx();
  seed.put("inventory", stock);
  await seed.commit();
  await admin("inventory/" + stock.id + "/correct", {
    decision: "remove",
    quantity: 1,
    reason: "Verified count",
  });
  const [legacy] = await admin("batches/" + stock.id);
  assert.deepEqual(
    [
      legacy.id,
      legacy.available,
      legacy.reserved,
      legacy.inTransit,
      legacy.delivered,
      legacy.quarantined,
      legacy.offerId,
    ],
    ["legacy", 7, 2, 4, 3, 1, undefined],
  );
  await admin("organisation", org);
  const guest = f.agent();
  assert.equal((await guest("public/organisation")).profile.name, org.name);
  const password = secret(),
    credentials = {
      email: "donor@example.org",
      password,
      confirm: password,
      profile,
    };
  await guest(
    "auth/register/donor",
    { ...credentials, role: "Coordinator" },
    400,
  );
  const donor = await guest("auth/register/donor", credentials);
  assert.equal(donor.role, "Donor");
  assert.ok(!donor.hash);
  await guest("auth/register/donor", credentials, 409);
  for (const path of [
    "requests",
    "deliveries",
    "shelters",
    "users",
    "pickups",
    "audit",
    "inventory",
    "allocations",
    "organisation",
  ])
    await guest(path, undefined, 403);
  await guest("requests", {}, 403);
  await guest("applications/" + donor.id, {}, 403);
  for (const kind of ["volunteer", "shelter"]) {
    const user = f.agent(),
      fields =
        kind === "volunteer"
          ? { ...profile, localities: "Central" }
          : {
              ...profile,
              shelterName: "Harbor",
              shelterType: "Family",
              address: "1 Example St",
            };
    const path = "auth/register/" + kind,
      input = { ...credentials, profile: fields, email: kind + "@example.org" };
    await user(path, { ...input, shelterId: "abc" }, 400);
    const m = await user(path, input);
    assert.equal(m.approval, "PENDING");
    await user("dashboard", undefined, 403);
    await user("pickups", undefined, 403);
    await user("notifications");
    await user(
      "applications/" + m.id,
      { decision: "APPROVED", version: 1 },
      403,
    );
    await admin("applications/" + m.id, {
      decision: "CHANGES_REQUESTED",
      reason: "Check name",
      version: 1,
    });
    await user("application", { profile: fields, version: 2 });
    await admin("applications/" + m.id, { decision: "APPROVED", version: 3 });
    const accepted = await user("auth/me");
    assert.equal(accepted.approval, "APPROVED");
    if (kind === "shelter") assert.ok(accepted.shelterId);
    await user("dashboard");
    await admin("users/" + m.id, { active: false, version: 4 });
    await user("dashboard", undefined, 401);
    await admin("users/" + m.id, { active: true, version: 5 });
    await user("dashboard", undefined, 401);
  }
  const stale = await admin("team-links", {
    email: "expired@example.org",
    name: "Expired",
  });
  const invalidate = new Tx();
  invalidate.put("tokens", {
    ...(await must("tokens", sha(stale.token))),
    expires: 0,
  });
  await invalidate.commit();
  await guest(
    "auth/reset-password",
    { password, confirm: password, token: stale.token },
    400,
  );
  const otherRep = f.agent();
  const candidate = await otherRep("auth/register/shelter", {
    ...credentials,
    email: "same@example.org",
    profile: {
      ...profile,
      shelterName: "Harbor",
      shelterType: "Family",
      address: "1 Example St",
    },
  });
  assert.ok(!candidate.shelterId);
  await admin(
    "applications/" + candidate.id,
    { version: 1, decision: "APPROVED" },
    409,
  );
  const existing = (await admin("shelters")).items[0].id;
  await admin("applications/" + candidate.id, {
    version: 1,
    decision: "APPROVED",
    shelterId: existing,
  });
  assert.equal((await otherRep("auth/me")).shelterId, existing);
  const rejected = f.agent();
  const application = await rejected("auth/register/volunteer", {
    ...credentials,
    email: "unavailable@example.org",
    profile: { ...profile, localities: "Far" },
  });
  await admin("applications/" + application.id, {
    version: 1,
    decision: "REJECTED",
    reason: "Outside service area",
  });
  await rejected("dashboard", undefined, 403);
  assert.equal((await rejected("auth/me")).approval, "REJECTED");
  const email = "admin2@example.org",
    invite = await admin("team-links", { email, name: "Sam" });
  const redeem = { token: invite.token, password, confirm: password };
  await guest("auth/reset-password", redeem);
  await guest("auth/reset-password", redeem, 400);
  const second = f.agent();
  assert.equal(
    (await second("auth/login", { email, password })).role,
    "Coordinator",
  );
  await second("team-links", { name: "Sam", email }, 403);
  await second("users/" + owner.id, { active: false, version: 3 }, 409);
  await guest("auth/forgot-password", { email: donor.email });
  const link = await admin("team-links", { userId: donor.id });
  const tx = new Tx();
  tx.put("tokens", {
    ...(await must("tokens", sha(link.token))),
    expires: Date.now() - 1,
  });
  await tx.commit();
  await guest("auth/reset-password", { ...redeem, token: link.token }, 400);
  const reset = await admin("team-links", { userId: donor.id });
  await guest("auth/reset-password", { ...redeem, token: reset.token });
  assert.equal(await get("tokens", sha(reset.token)), undefined);
  await guest("auth/me", undefined, 401);
});

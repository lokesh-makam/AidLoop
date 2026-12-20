import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { org, profile } from "../backend/tests/scenarios";
import { fixture, secret } from "../backend/tests/fixture";
import type { Proposal } from "../shared/model";
function composeNetwork() {
  const docker = (...args: string[]) =>
    execFileSync("docker", args, { encoding: "utf8" }).trim();
  const id = docker("compose", "ps", "-q", "dynamodb");
  if (!id) throw Error("Start DynamoDB with npm run db:start first.");
  const networks = JSON.parse(
    docker("inspect", "--format", "{{json .NetworkSettings.Networks}}", id),
  );
  const network = Object.keys(networks).find((name) =>
    networks[name].Aliases?.includes("dynamodb"),
  );
  if (!network)
    throw Error(
      "Set SAM_NETWORK to the Compose network with a dynamodb alias.",
    );
  return network;
}
const network = process.env.SAM_NETWORK || composeNetwork();
const f = await fixture();
const dir = mkdtempSync(join(tmpdir(), "sahaay-sam-"));
const file = join(dir, "local.json");
const table = process.env.TABLE_NAME!;
assert.match(table, /^Test_[a-f0-9]{40}$/);
writeFileSync(
  file,
  JSON.stringify({
    Application: { TABLE_NAME: table, OTP_KEY: secret() },
    Scheduler: { TABLE_NAME: table },
  }),
  { mode: 0o600 },
);

console.log("SAM Docker network", network, "· temporary DynamoDB table", table);
function command(fn: string) {
  const args = [
    "local",
    "invoke",
    "--skip-pull-image",
    fn,
    "--docker-network",
    network,
    "--env-vars",
    file,
    "-e",
    "-",
  ];
  const options = {
    encoding: "utf8" as const,
    timeout: 120000,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      TMPDIR: process.env.TMPDIR,
      DOCKER_HOST: process.env.DOCKER_HOST,
      SAM_CLI_TELEMETRY: "0",
      AWS_DEFAULT_REGION: "us-east-1",
      AWS_REGION: "us-east-1",
      AWS_EC2_METADATA_DISABLED: "true",
      AWS_CONFIG_FILE: "/dev/null",
      AWS_SHARED_CREDENTIALS_FILE: "/dev/null",
    },
  };
  return { args, options };
}
function concurrentClaim(event: object): Promise<number> {
  const { args, options } = command("Application");
  return new Promise((resolve, reject) => {
    const proc = execFile("sam", args, options, (error, out) => {
      if (error) return reject(new Error("Concurrent SAM invocation failed"));
      try {
        resolve(JSON.parse(out.trim().split("\n").at(-1)!).statusCode);
      } catch {
        reject(new Error("Invalid SAM response"));
      }
    });
    proc.stdin!.end(JSON.stringify(event));
  });
}
function invoke(event: object, fn = "Application") {
  let output: string;
  try {
    const { args, options } = command(fn);
    output = execFileSync("sam", args, {
      ...options,
      input: JSON.stringify(event),
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (error) {
    const status =
      error && typeof error === "object" && "status" in error
        ? error.status
        : "unknown";
    throw Error(
      "SAM " +
        fn +
        " invocation failed (" +
        status +
        "). Check the local runtime image, network and Docker.",
    );
  }
  const result = JSON.parse(output.trim().split("\n").at(-1)!);
  if (fn === "Scheduler") console.log("SAM Scheduler", result.ok);
  return result;
}
try {
  const { row, sha, Tx, list, must } =
    await import("../backend/src/repositories/store");
  const { addUser } = await import("../backend/src/auth/password");
  async function gateway(userId?: string) {
    const tx = new Tx(),
      sub = randomUUID();
    if (userId) tx.put("emails", { ...row(sha("cognito:" + sub)), userId });
    await tx.commit();
    const event = (path: string, body?: unknown) => {
      const rawPath = "/api/" + path,
        method = body ? "POST" : "GET";
      return {
        version: "2.0",
        routeKey: "ANY /api/{proxy+}",
        rawPath,
        rawQueryString: "",
        headers: {
          host: "localhost",
          "x-blanket-run": "1",
          "idempotency-key": randomUUID(),
          "content-type": "application/json",
        },
        requestContext: {
          authorizer: userId ? { jwt: { claims: { sub } } } : undefined,
          http: {
            method,
            path: rawPath,
            sourceIp: "127.0.0.1",
            protocol: "HTTP/1.1",
          },
        },
        body: JSON.stringify(body),
        isBase64Encoded: false,
      };
    };
    const call = (path: string, body?: unknown, status = 200) => {
      const r = invoke(event(path, body));
      assert.equal(
        r.statusCode,
        status,
        path +
          " returned " +
          r.statusCode +
          " " +
          (r.statusCode >= 400 ? r.body : ""),
      );
      console.log("SAM", body ? "POST" : "GET", path, r.statusCode);
      return JSON.parse(r.body);
    };
    return Object.assign(call, { event });
  }
  const admin = await gateway((await f.admin("auth/me")).id);
  const guest = await gateway();
  const health = guest("health");
  assert.deepEqual(health, { ready: true, setup: false });
  console.log("SAM health", health);
  guest("dashboard", undefined, 401);
  admin("organisation", org);
  assert.equal(guest("public/organisation").profile.name, org.name);
  const password = secret();
  const person = guest(
    "auth/register/donor",
    { email: "samhiker@example.org", password, confirm: password, profile },
    201,
  );
  const donor = await gateway(person.id);
  donor("inventory", undefined, 403);
  const personV = guest(
    "auth/register/volunteer",
    {
      email: "pending@example.org",
      password,
      confirm: password,
      profile: { ...profile, localities: "North" },
    },
    201,
  );
  const pending = await gateway(personV.id);
  pending("dashboard", undefined, 403);
  admin("applications/" + personV.id, { version: 1, decision: "APPROVED" });
  assert.ok(pending("dashboard").pickups);
  const place = {
    name: "Distribution centre",
    address: "1 Example Lane",
    contact: "team@example.org",
    contactPerson: "Kim",
    active: true,
    city: "North",
  };
  const { id: pointId } = admin(
    "collection-points",
    { ...place, hours: "09–17", postalCode: "10001" },
    201,
  );
  const { id: shelterId } = admin("shelters", { ...place, name: "Haven" }, 201);
  const tx = new Tx();
  const vol = await addUser(tx, {
    role: "Volunteer",
    name: "Alex",
    email: "alex@example.org",
  });
  const rep = await addUser(tx, {
    role: "Shelter",
    name: "Rae",
    email: "rae@example.org",
    shelterId,
  });
  await tx.commit();
  const v = await gateway(vol.id),
    s = await gateway(rep.id);
  v("inventory", undefined, 403);
  const due = new Date(Date.now() + 3600000).toISOString(),
    item = { category: "Blankets", quantity: 20 };
  const campaign = admin(
    "campaigns",
    {
      ...item,
      title: "Warm nights",
      description: "Winter appeal",
      priority: "Critical",
      area: "North",
      due,
    },
    201,
  );
  assert.equal(guest("public/needs")[0].id, campaign.id);
  const offer = donor(
    "offers",
    {
      method: "Pickup",
      items: [{ ...item, condition: "Good" }],
      campaignId: campaign.id,
      area: "East",
      city: "North",
      contact: profile.phone,
      address: "1 Private Place",
      scheduled: due,
    },
    201,
  );
  admin("offers/" + offer.id + "/accept", { pointId, version: 1 });
  assert.equal(donor("offers/" + offer.id).status, "SCHEDULED");
  assert.equal((await list("inventory")).length, 0);
  const donated = (await must("offers", offer.id)).taskId!;
  const claim = "pickups/" + donated + "/claim";
  const results = await Promise.all([
    concurrentClaim(v.event(claim, {})),
    concurrentClaim(pending.event(claim, {})),
  ]);
  assert.deepEqual([...results].sort(), [200, 409]);
  assert.equal(
    (await must("pickups", donated)).volunteerId,
    results[0] === 200 ? vol.id : personV.id,
  );
  console.log("SAM simultaneous pickup claims", results, "one verified owner");
  const { id } = admin(
    "pickups",
    {
      donor: "Fictional donor",
      contact: "donor@example.org",
      address: "1 Example Lane",
      pickupAt: due,
      items: [item],
    },
    201,
  );
  const path = "pickups/" + id;
  v(path + "/claim", {});
  v(path + "/collect", { lines: [{ ...item, condition: "Good", pointId }] });
  v(path + "/submit", {});
  admin(path + "/inspect", { conditions: ["Good"] });
  const { id: requestId } = s(
    "requests",
    { ...item, quantity: 15, priority: "Critical", due },
    201,
  );
  admin("requests/" + requestId + "/approve", { version: 1 });
  const [proposal]: Proposal[] = admin("allocations/recommend");
  admin("allocations/" + requestId + "/approve", { token: proposal.token });
  const [stock] = await list("inventory");
  assert.deepEqual([stock.available, stock.reserved], [5, 15]);
  assert.equal((await must("requests", requestId)).committed, 15);
  assert.equal((await must("pickups", id)).status, "COMPLETED");
  assert.equal((await list("movements")).length, 2);
  assert.equal((await list("allocations")).length, 1);
  assert.equal(invoke({}, "Scheduler").ok, true);
  assert.ok(
    (await list("notifications")).some((n) => n.message.includes("deadline")),
  );
  const [a] = await list("allocations");
  const task = admin("deliveries", { allocationId: a.id }, 201);
  const d = "deliveries/" + task.id + "/";
  for (const step of ["claim", "collect", "dispatch", "request-confirmation"])
    v(d + step, {});
  const [inFlight] = await list("inventory");
  assert.deepEqual([inFlight.reserved, inFlight.inTransit], [0, 15]);
  const proof = s(d + "generate-code", { received: 15 });
  assert.equal(typeof proof.code, "string");
  v(d + "confirm", { code: proof.code });
  const [final] = await list("inventory");
  assert.deepEqual(
    [final.available, final.reserved, final.inTransit, final.delivered],
    [5, 0, 0, 15],
  );
  assert.equal((await must("requests", requestId)).status, "FULFILLED");
  assert.equal((await must("allocations", a.id)).status, "CLOSED");
  assert.equal((await must("deliveries", task.id)).status, "DELIVERED");
  assert.equal((await list("otp")).length, 0);
  const [lot] = admin("batches/" + stock.id);
  assert.deepEqual([lot.available, lot.delivered], [5, 15]);
  assert.equal((await list("movements")).length, 4);
  assert.equal(invoke({}, "Scheduler").ok, true);
  console.log(
    "SAM workflow passed, 5 available, 15 delivered, challenge consumed, reminder recorded",
  );
  const second = admin(
    "shelters",
    { ...place, name: "Second Haven", address: "2 Example Lane" },
    201,
  );
  const more = new Tx();
  const partner = await addUser(more, {
    role: "Shelter",
    name: "River",
    email: "river@example.org",
    shelterId: second.id,
  });
  await more.commit();
  const other = await gateway(partner.id);
  const left = s(
    "requests",
    { ...item, quantity: 6, priority: "High", due },
    201,
  );
  const right = other(
    "requests",
    {
      ...item,
      quantity: 4,
      priority: "High",
      due: new Date(Date.now() + 7200000).toISOString(),
    },
    201,
  );
  for (const req of [left, right])
    admin("requests/" + req.id + "/approve", { version: 1 });
  const [choice]: Proposal[] = admin("allocations/recommend");
  assert.ok(choice.split);
  const share = "allocations/" + choice.need.id + "/share";
  admin(share, { token: choice.split.token });
  admin(share, { token: choice.split.token }, 409);
  assert.deepEqual(
    [
      (await must("requests", left.id)).committed,
      (await must("requests", right.id)).committed,
    ],
    [3, 2],
  );
  console.log(
    "SAM proportional reservation: 5 available for 6 + 4 requested, split 3 + 2",
  );
  const part = (await list("allocations")).find(
    (x) => x.requestId === left.id,
  )!;
  const next = admin("deliveries", { allocationId: part.id }, 201);
  const route = "deliveries/" + next.id + "/";
  for (const step of ["claim", "collect", "dispatch", "request-confirmation"])
    v(route + step, {});
  const partial = s(route + "generate-code", { received: 2 });
  v(route + "confirm", { code: partial.code });
  const [issue] = await list("discrepancies");
  assert.equal(issue.quantity, 1);
  assert.equal((await must("inventory", stock.id)).inTransit, 1);
  admin("discrepancies/" + issue.id + "/resolve", {
    resolution: "returned",
    reason: "One blanket returned to depot",
  });
  const balance = admin("inventory/" + stock.id);
  assert.deepEqual(
    [
      balance.available,
      balance.reserved,
      balance.inTransit,
      balance.delivered,
      balance.quarantined,
    ],
    [0, 2, 0, 17, 1],
  );
  assert.equal((await must("deliveries", next.id)).status, "RETURNED");
  assert.equal((await list("otp")).length, 0);
  const [batch] = admin("batches/" + stock.id);
  for (const key of [
    "available",
    "reserved",
    "inTransit",
    "delivered",
    "quarantined",
  ])
    assert.equal(batch[key], balance[key]);
  console.log(
    "SAM final: 20 inspected = 17 delivered + 2 reserved + 1 quarantined, zero available or in transit",
  );
} finally {
  unlinkSync(file);
  rmdirSync(dir);
  await f.close();
}

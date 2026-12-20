import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { chromium, expect, type Page } from "@playwright/test";
import { secret } from "../backend/tests/fixture";
import { workflow } from "../e2e/workflow";
const project = "sahaayqa" + secret().slice(0, 10);
const table = "Test_" + secret();
const url = "http://127.0.0.1:15176";
const env = {
  ...process.env,
  COMPOSE_PROJECT_NAME: project,
  TABLE_NAME: table,
  WEB_PORT: "15176",
  PORT: "14131",
  DB_PORT: "18131",
};
const command = (program: string, ...args: string[]) =>
  execFileSync(program, args, { env, stdio: "inherit", timeout: 120000 });
const docker = (...args: string[]) =>
  command("docker", "compose", "-p", project, ...args);
let dev: ChildProcess | undefined;
async function stop() {
  if (dev?.pid && dev.exitCode === null && dev.signalCode === null) {
    const done = once(dev, "exit");
    process.kill(-dev.pid, "SIGTERM");
    await done;
  }
  dev = undefined;
}
async function start() {
  dev = spawn("npm", ["run", "dev"], { env, stdio: "inherit", detached: true });
  for (let i = 0; i < 80; i++) {
    assert.equal(dev.exitCode, null, "dev exited during startup");
    try {
      const api = await fetch("http://127.0.0.1:14131/api/health");
      assert.equal(api.status, 200);
      const r = await fetch(url + "/api/health");
      if (r.ok && (await r.json()).ready) return;
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    await delay(250);
  }
  throw Error("Dev server failed to start");
}
async function setup(password: string) {
  const child = spawn("npm", ["run", "setup"], { env, timeout: 30000 });
  const replies = [
    "Coordinator",
    "coord@example.org",
    password,
    password,
    "Test Relief",
    "Community supplies",
    "public@example.org",
    "+12025550123",
    "North",
    "East, West",
    "",
  ];
  const prompts = [
    "Full name: ",
    "Email: ",
    "characters): ",
    "Confirm password: ",
    "Organisation name: ",
    "Description: ",
    "Public email: ",
    "Public phone: ",
    "City: ",
    "Service areas: ",
    "blank for all): ",
  ];
  let output = "";
  child.stdout.on("data", (data) => {
    output += data;
    if (prompts.length && output.includes(prompts[0])) {
      prompts.shift();
      child.stdin.write(replies.shift() + "\n");
      if (!prompts.length) child.stdin.end();
    }
  });
  child.stderr.on("data", (data) => (output += data));
  assert.equal((await once(child, "close"))[0], 0);
  assert.ok(
    !output.includes(password) && output.includes("Coordinator created"),
  );
}
try {
  command("npm", "run", "db:start");
  command("npm", "run", "db:init");
  const password = secret();
  await setup(password);
  await start();
  const browser = await chromium.launch({
    channel: existsSync("/Applications/Google Chrome.app")
      ? "chrome"
      : undefined,
  });
  try {
    await workflow(browser, password, url);
    const demo = await browser.newPage();
    await demo.goto(url + "/demo");
    await demo.getByRole("button", { name: "Explore as Coordinator" }).click();
    await expect(demo.getByText("Compare allocations")).toBeVisible();
    const p = await browser.newPage();
    await p.goto(url + "/login");
    await p.locator("input[name=email]").fill("coord@example.org");
    await p.locator("input[name=password]").fill(password);
    await p.getByRole("button", { name: "Sign in" }).click();
    await expect(p.locator(".metrics")).toBeVisible();
    const donor = await browser.newPage();
    const post = async (page: Page, path: string, data: object) => {
      const r = await page.request.post(url + "/api/" + path, {
        headers: { "X-Blanket-Run": "1", "Idempotency-Key": randomUUID() },
        data,
      });
      assert.ok(r.ok(), path + " " + r.status());
      return r.json();
    };
    const secretValue = secret();
    await post(donor, "auth/register/donor", {
      profile: { name: "Winter donor", phone: "+12025550122", city: "Town" },
      email: "visitor@example.org",
      password: secretValue,
      confirm: secretValue,
    });
    const point = await post(p, "collection-points", {
      name: "Public depot",
      address: "Test Street",
      city: "Town",
      postalCode: "00100",
      contactPerson: "Desk",
      contact: "desk@example.org",
      active: true,
      publicDrop: true,
      hours: "Daytime",
    });
    const due = new Date(Date.now() + 4 * 86400000).toISOString();
    const item = { category: "Blankets", quantity: 5 };
    const need = await post(p, "campaigns", {
      ...item,
      title: "Blankets",
      area: "Town",
      description: "Town shelters",
      priority: "Normal",
      due,
    });
    const offer = await post(donor, "offers", {
      items: [{ ...item, condition: "Good" }],
      method: "Self-drop",
      pointId: point.id,
      campaignId: need.id,
      scheduled: due,
    });
    await post(p, "offers/" + offer.id + "/accept", { version: 1 });
    const snapshot = async () => {
      const response = await p.request.get(url + "/api/dashboard");
      assert.equal(response.status(), 200);
      const data = await response.json();
      for (const key of ["organisation", "campaigns", "offers", "batches"]) {
        const path =
          key === "batches" ? "batches/" + data.inventory[0].id : key;
        const r = await (key === "offers" ? donor : p).request.get(
          url + "/api/" + path,
        );
        assert.equal(r.status(), 200);
        data[key] = await r.json();
      }
      assert.equal(data.offers[0].taskId, data.receipts[0].id);
      assert.equal(data.campaigns[0].offered, 5);
      assert.ok(data.batches.length);
      for (const key of ["audit", "movements"]) {
        const items = [];
        for (let page = 1; ; page++) {
          const r = await p.request.get(
            url + "/api/" + key + "?limit=100&page=" + page,
          );
          assert.equal(r.status(), 200);
          const result = await r.json();
          items.push(...result.items);
          if (items.length === result.total) break;
          assert.ok(result.items.length);
        }
        assert.ok(items.length);
        data[key] = items;
      }
      return data;
    };
    const before = await snapshot();
    assert.equal(before.inventory[0].delivered, 6);
    assert.equal(before.deliveries.length, 2);
    docker("stop", "dynamodb");
    const health = await fetch(url + "/api/health");
    assert.equal(health.status, 503);
    assert.equal((await demo.request.get(url + "/api/health")).status(), 503);
    const unavailable = await p.request.get(url + "/api/dashboard");
    assert.equal(unavailable.status(), 500);
    assert.doesNotMatch(await unavailable.text(), /stack|ECONN|node_modules/);
    await p.reload();
    await expect(p.getByRole("alert")).toContainText("Check database");
    await stop();
    await assert.rejects(() => fetch("http://127.0.0.1:14131/api/health"));
    docker("up", "-d", "--force-recreate", "--wait");
    await start();
    await p.reload();
    await expect(p.locator(".metrics")).toBeVisible();
    await demo.reload();
    await expect(demo.getByText("Compare allocations")).toBeVisible();
    const after = await snapshot();
    console.log(
      "New reminders after restart",
      after.notifications
        .filter(
          (n: { id: string }) =>
            !before.notifications.some((m: { id: string }) => m.id === n.id),
        )
        .map((n: { message: string }) => n.message),
    );
    for (const key of [
      "users",
      "inventory",
      "requests",
      "allocations",
      "deliveries",
      "pickups",
      "movements",
      "shelters",
      "collection-points",
      "discrepancies",
      "notifications",
      "audit",
      "organisation",
      "campaigns",
      "offers",
      "receipts",
      "batches",
    ])
      assert.deepEqual(after[key], before[key], key);
    console.log(
      "J · API failure, database outage, restart and 17 persisted collections passed",
    );
  } finally {
    await browser.close();
  }
} finally {
  await stop();
  docker("down", "--volumes");
}

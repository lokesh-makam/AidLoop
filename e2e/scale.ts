import { expect, type Browser } from "@playwright/test";
import { secret } from "../backend/tests/fixture";
import {
  center,
  location,
  due,
  type Scenario,
} from "../backend/tests/scenarios";
import type {
  Stock,
  Movement,
  Pickup,
  Delivery,
  Need,
  Allocation,
} from "../shared/model";
export async function scale(browser: Browser, f: Scenario) {
  const { list, Tx, row } = await import("../backend/src/repositories/store");
  const { stockId } = await import("../backend/src/services/operations");
  const { table } = await import("../backend/src/config");
  if (!/^Test_[a-f0-9]{40}$/.test(table))
    throw Error("Refusing non-test table");
  const admin = (await f.admin("auth/me")).id;
  const ids: string[] = [],
    shelters: string[] = [],
    points: string[] = [];
  for (let i = 0; i < 100; i++)
    ids.push(
      (
        await f.admin("users", {
          name: "Helper " + i,
          email: "helper" + i + "@example.org",
          password: secret(),
          role: "Volunteer",
        })
      ).id,
    );
  for (let i = 0; i < 25; i++)
    shelters.push(
      (await f.admin("shelters", { ...location, name: "Haven " + i })).id,
    );
  for (let i = 0; i < 4; i++)
    points.push(
      (await f.admin("collection-points", { ...center, name: "Depot " + i }))
        .id,
    );
  const item = { category: "Blankets" as const, size: "", supply: "" };
  const stocks: Stock[] = points.map((pointId) => ({
    ...row(stockId(pointId, item)),
    pointId,
    ...item,
    available: 0,
    reserved: 0,
    inTransit: 0,
    quarantined: 0,
    delivered: 0,
    rejected: 0,
    lost: 0,
    damaged: 0,
  }));
  const deadline = due();
  for (let start = 0; start < 500; start += 8) {
    const tx = new Tx();
    for (let i = start; i < Math.min(500, start + 8); i++) {
      const stock = stocks[i % 4],
        pointId = stock.pointId,
        volunteerId = ids[i % 100],
        shelterId = shelters[i % 25];
      const pickup: Pickup = {
        ...row(),
        donor: "Donor " + i,
        contact: "giver" + i + "@example.org",
        address: "Fictional Street " + i,
        volunteerId,
        claimedAt: new Date().toISOString(),
        pickupAt: deadline,
        notes: "",
        status: "COMPLETED",
        items: [{ ...item, quantity: 10 }],
        lines: [
          { ...item, quantity: 10, condition: "Good", pointId, notes: "" },
        ],
      };
      tx.put("pickups", pickup);
      function move(
        entity: string,
        source: string,
        destination: string,
        quantity: number,
        resource: string,
      ) {
        const movement: Movement = {
          ...row(),
          ...item,
          stockId: stock.id,
          pointId,
          source,
          destination,
          quantity,
          actor: admin,
          entity,
          reason: "Verified " + destination,
        };
        tx.put("movements", movement);
        tx.put("audit", {
          ...row(),
          entity,
          resource,
          actor: admin,
          action: movement.reason,
        });
      }
      move(pickup.id, "collection", "available", 10, "pickups");
      stock.available += 10;
      if (i < 250) {
        const request: Need = {
          ...row(),
          ...item,
          shelterId,
          quantity: 4,
          committed: 0,
          delivered: 4,
          status: "FULFILLED",
          due: deadline,
          priority: "High",
          notes: "",
        };
        const allocation: Allocation = {
          ...row(),
          ...item,
          requestId: request.id,
          pointId,
          stockId: stock.id,
          shelterId,
          quantity: 4,
          status: "CLOSED",
          delivered: 4,
        };
        const delivery: Delivery = {
          ...row(),
          ...item,
          status: "DELIVERED",
          allocationId: allocation.id,
          shelterId,
          pointId,
          requestId: request.id,
          quantity: 4,
          received: 4,
          due: deadline,
          notes: "",
          volunteerId,
          claimedAt: pickup.claimedAt,
        };
        allocation.deliveryId = delivery.id;
        tx.put("requests", request);
        tx.put("allocations", allocation);
        tx.put("deliveries", delivery);
        move(allocation.id, "available", "reserved", 4, "allocations");
        move(delivery.id, "reserved", "inTransit", 4, "deliveries");
        move(delivery.id, "inTransit", "delivered", 4, "deliveries");
        stock.available -= 4;
        stock.delivered += 4;
      }
    }
    await tx.commit();
  }
  const tx = new Tx();
  stocks.forEach((s) => tx.put("inventory", s));
  await tx.commit();
  expect((await list("users")).length).toBe(101);
  const started = performance.now();
  const data = await f.admin("dashboard");
  const dashboard = Math.round(performance.now() - started);
  expect([
    data.pickups.length,
    data.requests.length,
    data.deliveries.length,
    (await list("movements")).length,
    data.shelters.length,
  ]).toEqual([500, 250, 250, 1250, 25]);
  expect(data.movements).toHaveLength(0);
  expect(data.audit).toHaveLength(0);
  const history = await f.admin("movements?limit=10&page=25&status=delivered");
  expect(history.total).toBe(250);
  expect(history.items).toHaveLength(10);
  expect((await f.admin("movements?limit=10&page=125")).total).toBe(1250);
  const start = performance.now();
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      f.admin("pickups?page=" + (i + 1) + "&limit=10&q=Donor"),
    ),
  );
  const concurrent = Math.round(performance.now() - start);
  expect(results.every((r) => r.total === 500 && r.items.length === 10)).toBe(
    true,
  );
  expect(
    new Set(results.flatMap((r) => r.items.map((p: Pickup) => p.id))).size,
  ).toBe(100);
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors: string[] = [];
  p.on("pageerror", (err) => errors.push(err.message));
  await p.goto("http://127.0.0.1:" + process.env.WEB_PORT + "/login");
  await p.locator("input[name=email]").fill("coord@example.org");
  await p.locator("input[name=password]").fill(f.password);
  const loginTime = performance.now();
  await p.getByRole("button", { name: "Sign in" }).click();
  await expect(p.locator(".metrics strong").first()).toHaveText("4,000");
  const browserLoad = Math.round(performance.now() - loginTime);
  const before = performance.now();
  await p.getByRole("link", { name: "Donation pickups" }).click();
  await expect(p.locator(".row")).toHaveCount(10);
  const render = Math.round(performance.now() - before);
  const filterStart = performance.now();
  await p.getByLabel("Filter").selectOption("COMPLETED");
  await p.getByLabel("Search").fill("Donor 499");
  await expect(p.locator(".row")).toHaveCount(1);
  const filter = Math.round(performance.now() - filterStart);
  await p.getByLabel("Search").clear();
  await p.getByRole("button", { name: "Next" }).click();
  await expect(p.locator("footer")).toContainText("Page 2 of 50");
  await p.getByRole("button", { name: "Previous" }).click();
  await expect(p.locator("footer")).toContainText("Page 1 of 50");
  for (const tab of ["Active", "Completed", "All"]) {
    await p.getByRole("button", { name: tab, exact: true }).click();
    await expect(p.locator(".row")).toHaveCount(tab === "Active" ? 0 : 10);
  }
  await p.getByRole("link", { name: "Shelters", exact: true }).click();
  await p.getByLabel("Filter").selectOption("Active");
  for (const order of ["Earliest", "Name", "Newest"]) {
    await p.getByLabel("Sort").selectOption(order);
    const expected = [...data.shelters].sort((a, b) =>
      order === "Name"
        ? a.name.localeCompare(b.name)
        : order === "Earliest"
          ? a.createdAt.localeCompare(b.createdAt)
          : b.createdAt.localeCompare(a.createdAt),
    );
    await expect(p.locator(".row b")).toHaveText(
      expected.slice(0, 10).map((x) => x.name),
    );
  }
  await p.getByRole("button", { name: "Next" }).click();
  await expect(p.locator("footer")).toContainText("Page 2 of 3");
  await p.getByLabel("Search").fill("Haven 23");
  await expect(p.locator(".row")).toHaveCount(1);
  await p.locator(".row").click();
  await expect(p.locator(".detail")).toContainText("10 completed deliveries");
  await p.getByRole("link", { name: /All shelters/ }).click();
  await expect(p.getByLabel("Search")).toHaveValue("Haven 23");
  await expect(p.getByLabel("Filter")).toHaveValue("Active");
  await expect(p.locator(".row")).toHaveCount(1);
  await p.getByLabel("Search").clear();
  await expect(p.locator(".row")).toHaveCount(10);
  // Generated rows contain only simple values. Quoted commas and formulas are tested separately.
  for (const [report, field, total] of [
    ["inventory", "available", 4000],
    ["requests", "outstanding", 0],
    ["deliveries", "received", 1000],
  ] as const) {
    const res = await p.request.get(
      new URL("/api/reports/" + report + "?category=Blankets", p.url()).href,
    );
    expect(res.status()).toBe(200);
    const [header, ...lines] = (await res.text()).split("\r\n");
    const column = header.split(",").indexOf(field);
    expect(column).toBeGreaterThan(-1);
    expect(lines).toHaveLength(data[report].length);
    expect(
      lines.reduce(
        (sum, line) => sum + Number(JSON.parse(line.split(",")[column])),
        0,
      ),
    ).toBe(total);
  }
  expect((await f.admin("inventory?group=Blankets")).total).toBe(4);
  expect((await f.admin("inventory?owner=" + points[0])).total).toBe(1);
  expect(errors).toEqual([]);
  console.log(
    "Scale test ms",
    JSON.stringify({
      dashboard,
      concurrent,
      browserLoad,
      render,
      filter,
      rssMiB: Math.round(process.memoryUsage().rss / 1048576),
      responseBytes: Buffer.byteLength(JSON.stringify(data)),
    }),
  );
}

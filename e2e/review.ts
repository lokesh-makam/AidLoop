import { expect, type Browser, type Page } from "@playwright/test";
import {
  center,
  location,
  user,
  type Scenario,
} from "../backend/tests/scenarios";
import { dimensions } from "./ui";
async function widths(p: Page) {
  for (const [width, height] of dimensions) {
    await p.setViewportSize({ width, height });
    expect(
      await p.evaluate(() => {
        const modal = document.querySelector("dialog");
        return (
          document.documentElement.scrollWidth <= innerWidth + 1 &&
          (!modal ||
            (modal.scrollWidth <= modal.clientWidth + 1 &&
              modal.getBoundingClientRect().bottom <= innerHeight + 1))
        );
      }),
      p.url() + " width " + width,
    ).toBe(true);
  }
  await p.setViewportSize({ width: 390, height: 844 });
}
export async function review(browser: Browser, f: Scenario) {
  const { list, must } = await import("../backend/src/repositories/store");
  const a = f.admin;
  const point = (await a("collection-points", center)).id;
  const h = (await a("shelters", location)).id;
  const volunteer = await user(f, "Volunteer", "driver"),
    receiver = await user(f, "Shelter", "recipient", h);
  const errors: string[] = [];
  const url = "http://127.0.0.1:" + process.env.WEB_PORT;
  const click = (p: Page, name: string) =>
    p.getByRole("button", { name, exact: true }).click();
  const go = async (p: Page, path: string) => {
    await p.goto(url + "/" + path);
    await expect(p.locator("h1")).toBeVisible();
  };
  async function login(email: string, password: string) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const p = await context.newPage();
    p.setDefaultTimeout(9000);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (d) => d.accept());
    await go(p, "login");
    await expect(p).toHaveTitle("AidLoop · Relief Coordination Platform");
    await p.locator("[name=email]").fill(email);
    await p.locator("[name=password]").fill(password);
    await click(p, "Sign in");
    await expect(p.locator(".metrics")).toBeVisible();
    return p;
  }
  const c = await login("coord@example.org", f.password),
    v = await login(volunteer.email, volunteer.password),
    s = await login(receiver.email, receiver.password);
  const other = await c.context().newPage();
  other.on("dialog", (d) => d.accept());
  for (const p of [c, other]) {
    await go(p, "collection-points/" + point);
    await click(p, "Edit location");
    await p
      .getByLabel("Full address")
      .fill(p === c ? "First change" : "Unsaved address");
  }
  await click(c, "Save");
  await expect(c.locator("dialog")).toHaveCount(0);
  await click(other, "Save");
  await expect(other.getByRole("alert")).toContainText("Record changed");
  await click(other, "Refresh records");
  await expect(other.getByLabel("Full address")).toHaveValue("Unsaved address");
  expect((await a("collection-points/" + point)).address).toBe("First change");
  await other.close();
  console.log("Stale two-tab edit rejected and unsaved address retained");
  const cycle = async (
    p: Page,
    path: string,
    name: string,
    expected: number,
  ) => {
    const target = url + "/api/" + path,
      keys: string[] = [];
    await p.route(target, async (route) => {
      const req = route.request();
      if (req.method() !== "POST") return route.continue();
      keys.push(req.headers()["idempotency-key"]);
      if (keys.length === 1) {
        const response = await route.fetch();
        expect(response.status(), name).toBe(expected);
        await route.abort("connectionreset");
      } else await route.continue();
    });
    const reply = p.waitForResponse(
      (r) => r.url() === target && r.request().method() === "POST",
    );
    const scope = (await p.locator("dialog").count()) ? p.locator("dialog") : p;
    await scope.getByRole("button", { name, exact: true }).click();
    const replay = await reply;
    expect(replay.status()).toBe(409);
    expect((await replay.json()).processed).toBe(true);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
    await expect(p.locator(".toast")).toContainText("Already saved");
    await expect(p.locator("dialog")).toHaveCount(0);
    await expect(p.locator("button:disabled.primary")).toHaveCount(0);
    await p.unroute(target);
  };
  const fill = async (p: Page, fields: Record<string, string>) => {
    for (const [k, value] of Object.entries(fields))
      await p.locator('dialog [name="' + k + '"]').fill(value);
  };
  const date = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 16);
  await go(c, "pickups");
  await click(c, "New donation");
  await fill(c, {
    donor: "Morgan",
    contact: "giver@example.org",
    area: "West End",
    city: "Hill Town",
    address: "Secret street",
    pickupAt: date,
    "0-quantity": "18",
  });
  await cycle(c, "pickups", "Register donation", 201);
  const pickups = await list("pickups");
  expect(pickups).toHaveLength(1);
  const p = "pickups/" + pickups[0].id;
  await go(v, "pickups");
  await click(v, "Available");
  await v.getByLabel("Search").fill("West End");
  await expect(v.locator(".row")).toContainText("Hill Town");
  await v.locator(".row").click();
  await expect(v.locator(".detail")).not.toContainText("Secret street");
  await click(v, "Claim pickup");
  await expect(v.locator(".detail")).toContainText("Secret street");
  await expect(v.locator(".row")).toContainText("min left");
  await click(v, "Record collection");
  await v.locator("dialog button.primary").click();
  await click(v, "Submit for inspection");
  await expect(v.locator(".status")).toHaveText("inspection pending");
  await go(c, p);
  await click(c, "Inspect items");
  await fill(c, { "0-Good": "15" });
  await expect(
    c.getByRole("button", { name: "Approve inspection" }),
  ).toBeDisabled();
  await fill(c, { "0-Needs cleaning": "2", "0-Damaged": "1" });
  await expect(c.locator("dialog")).toContainText("18 classified");
  await widths(c);
  await click(c, "Approve inspection");
  await expect(c.locator(".status")).toHaveText("completed");
  const [stock] = await list("inventory");
  expect([stock.available, stock.quarantined, stock.rejected]).toEqual([
    15, 2, 1,
  ]);
  await go(c, "inventory/" + stock.id);
  await click(c, "Correct stock");
  await fill(c, { quantity: "15", reason: "Counted" });
  await cycle(c, "inventory/" + stock.id + "/correct", "Save", 200);
  expect((await must("inventory", stock.id)).available).toBe(30);
  await go(s, "requests");
  await click(s, "New request");
  await fill(s, { "0-quantity": "11", due: date });
  await cycle(s, "requests", "Submit request", 201);
  const requests = await list("requests");
  expect(requests).toHaveLength(1);
  const id = requests[0].id;
  await go(c, "requests/" + id);
  await click(c, "Approve request");
  await expect(c.locator(".status")).toHaveText("open");
  await go(s, "requests/" + id);
  await click(s, "Change quantity");
  await fill(s, { quantity: "30", reason: "New residents" });
  await click(s, "Preview change");
  await expect(s.locator("dialog")).toContainText(
    "Coordinator approval is required",
  );
  await click(s, "Confirm change");
  await expect(s.locator(".detail")).toContainText("Pending approval");
  expect((await must("requests", id)).quantity).toBe(11);
  await go(c, "requests/" + id);
  await expect(c.locator(".detail")).toContainText("11 → 30 (+19)");
  await click(c, "Approve change");
  await expect(c.locator(".detail")).toContainText("30 requested");
  await go(c, "recommendations");
  await cycle(c, "allocations/" + id + "/approve", "Reserve stock", 200);
  const allocations = await list("allocations");
  expect(allocations).toHaveLength(1);
  await go(c, "allocations/" + allocations[0].id);
  await click(c, "Create delivery");
  await fill(c, { notes: "Confidential gate" });
  await cycle(c, "deliveries", "Create delivery", 201);
  const tasks = await list("deliveries");
  expect(tasks).toHaveLength(1);
  const d = "deliveries/" + tasks[0].id;
  await go(v, d);
  await expect(v.locator(".detail")).not.toContainText("Confidential gate");
  for (const name of [
    "Claim delivery",
    "Collect supplies",
    "Dispatch",
    "Request confirmation",
  ])
    await click(v, name);
  await expect(v.locator(".timeline")).toContainText("Awaiting confirmation");
  await go(s, d);
  await click(s, "Verify receipt");
  await fill(s, { received: "25" });
  await click(s, "Generate code");
  const proof = await s.locator(".code").innerText();
  await click(s, "Close");
  await click(v, "Enter code");
  await fill(v, { code: proof });
  await cycle(v, d + "/confirm", "Confirm delivery", 200);
  const issues = await list("discrepancies");
  expect(issues).toHaveLength(1);
  await go(c, "discrepancies/" + issues[0].id);
  await click(c, "Resolve discrepancy");
  await widths(c);
  await c.getByLabel("Physically returned").fill("3");
  await c.getByLabel("Lost").fill("2");
  await fill(c, { return0: "3", loss1: "2", reason: "Investigation complete" });
  await click(c, "Save");
  await expect(c.locator(".status")).toHaveText("resolved");
  const final = await must("inventory", stock.id);
  expect([
    final.available,
    final.reserved,
    final.inTransit,
    final.quarantined,
    final.rejected,
    final.delivered,
    final.lost,
  ]).toEqual([0, 0, 0, 5, 1, 25, 2]);
  expect((await list("movements")).length).toBe(9);
  expect((await must("requests", id)).committed).toBe(0);
  const ids = {
    pickups: pickups[0].id,
    deliveries: tasks[0].id,
    requests: id,
    allocations: allocations[0].id,
    discrepancies: issues[0].id,
    users: volunteer.id,
    shelters: h,
    "collection-points": point,
    inventory: stock.id,
    movements: (await list("movements"))[0].id,
  };
  let count = 0;
  for (const [page, actor, paths] of [
    [c, a, Object.keys(ids)],
    [v, volunteer.call, ["pickups", "deliveries"]],
    [
      s,
      receiver.call,
      ["requests", "allocations", "deliveries", "discrepancies"],
    ],
  ] as const) {
    for (const resource of [...paths, "audit", "notifications"]) {
      const key =
        resource in ids
          ? ids[resource as keyof typeof ids]
          : (await actor(resource)).items[0].id;
      await go(page, resource + "/" + key);
      await expect(page.locator(".detail")).toBeVisible();
      await widths(page);
      count++;
    }
  }
  expect(count).toBe(22);
  console.log("22 permitted record details and 2 dialogs at 9 sizes passed");
  expect(errors).toEqual([]);
  console.log(
    "Six interrupted post-commit responses reconciled once, split inspection, approved increase, timeline and 3 returned / 2 lost passed",
  );
}

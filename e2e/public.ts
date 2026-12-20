import { expect, type Page, type Browser } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { secret } from "../backend/tests/fixture";
import {
  type Scenario,
  center,
  org,
  blankets,
} from "../backend/tests/scenarios";
import { dimensions } from "./ui";
export async function publicJourney(browser: Browser, f: Scenario) {
  const url = "http://127.0.0.1:" + process.env.WEB_PORT;
  const issues: string[] = [];
  mkdirSync("test-results", { recursive: true });
  const page = async () => {
    const p = await browser.newPage({ viewport: { width: 375, height: 812 } });
    p.setDefaultTimeout(8000);
    p.on("pageerror", (e) => issues.push(e.message));
    p.on("dialog", (d) => d.accept());
    p.on("console", (e) => {
      if (
        e.type() === "error" &&
        !/status of (403|409)|net::ERR_FAILED/.test(e.text())
      )
        issues.push(e.text());
    });
    return p;
  };
  const go = async (p: Page, path: string) => {
    await p.goto(url + "/" + path);
    await expect(p.locator("h1")).toBeVisible();
  };
  const button = (p: Page, name: string) =>
    p.getByRole("button", { name, exact: true });
  const click = async (p: Page, name: string) => button(p, name).click();
  const fill = async (p: Page, values: Record<string, string>) => {
    for (const [name, value] of Object.entries(values))
      await p.locator(':is(input, textarea)[name="' + name + '"]').fill(value);
  };
  const save = async (p: Page, name: string) => {
    const button = p
      .locator((await p.locator("dialog").count()) ? "dialog" : "body")
      .getByRole("button", { name, exact: true });
    const [r] = await Promise.all([
      p.waitForResponse((r) => r.request().method() === "POST"),
      button.click(),
    ]);
    if (!r.ok())
      throw Error(r.url() + " " + r.status() + " " + (await r.json()).error);
    await expect(p.locator("dialog")).toHaveCount(0);
    await expect(p.locator(".toast")).toBeVisible();
    return r.json();
  };
  async function sizes(p: Page, key: string) {
    for (const [width, height] of dimensions) {
      await p.setViewportSize({ width, height });
      const overflow = await p.evaluate(async () => {
        await new Promise((r) => requestAnimationFrame(r));
        return [
          ...document.querySelectorAll(
            "html,nav,.frame,.panel,dialog,.timeline,.demo-bar,.actions,.heading,.toolbar,.row,fieldset,h1,h2",
          ),
        ]
          .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
          .map((e) => e.tagName + "." + e.className);
      });
      expect(overflow, key + " at " + width).toEqual([]);
      if (
        (width === 375 || width === 1440) &&
        [
          "home",
          "split",
          "coverage",
          "jobs",
          "journey",
          "demo",
          "donate",
          "applications",
          "coordinator",
        ].includes(key)
      )
        await p.screenshot({
          animations: "disabled",
          path: "test-results/" + key + width + ".png",
          fullPage: true,
        });
    }
    await p.setViewportSize({ width: 375, height: 812 });
  }
  const a = await page(),
    d = await page(),
    v = await page(),
    s = await page(),
    d2 = await page();
  const { list, must } = await import("../backend/src/repositories/store");
  const scheduled = new Date(Date.now() + 3 * 86400000)
    .toISOString()
    .slice(0, 16);
  const register = async (p: Page, kind: string, who: string) => {
    const password = secret();
    await fill(p, {
      name: who,
      email: who + "@example.org",
      phone: "+12025550123",
      city: "North",
      password,
      confirm: password,
      ...(kind === "volunteer"
        ? { localities: "River" }
        : kind === "shelter"
          ? {
              shelterName: "Harbor House",
              shelterType: "Families",
              address: "1 Harbor Road",
            }
          : {}),
    });
    await click(p, "Create account");
    await expect(p).toHaveURL(
      new RegExp(
        "^" + url + (kind === "donor" ? "/don(ate|or)" : "/application"),
      ),
    );
  };
  let dashboards = 0,
    workspaces = 0;
  d.on("request", (r) => {
    if (r.url().endsWith("/api/dashboard")) dashboards++;
    if (r.url().includes("/src/Shell.tsx")) workspaces++;
  });
  await go(d, "");
  await expect(d.getByText("No open appeals right now")).toBeVisible();
  await expect(d.getByRole("link", { name: "Explore demo" })).toBeInViewport();
  await d.getByRole("link", { name: "Explore demo" }).press("Enter");
  await expect(
    d.getByRole("button", { name: "Explore as Donor" }),
  ).toBeVisible();
  await d.goBack();
  await expect(d.getByText("No open appeals right now")).toBeVisible();
  await d.goForward();
  await expect(
    d.getByRole("button", { name: "Explore as Shelter" }),
  ).toBeVisible();
  await f.admin("organisation", org);
  await f.admin("collection-points", { ...center, publicDrop: true });
  const need = await f.admin("campaigns", {
    ...blankets,
    title: "Warm blankets for winter",
    area: "Riverside",
    description: "Community request",
    priority: "High",
    due: new Date(Date.now() + 7 * 86400000).toISOString(),
  });
  for (const path of [
    "",
    "needs",
    "needs/" + need.id,
    "how-it-works",
    "login",
    "login/donor",
    "login/shelter",
    "login/volunteer",
    "admin/login",
    "forgot-password",
    "reset-password",
    "register",
    "register/donor",
    "register/volunteer",
    "register/shelter",
    "demo",
  ]) {
    await go(d, path);
    if (path.startsWith("needs") || !path)
      await expect(d.getByText("Warm blankets for winter")).toBeVisible();
    if (!path) {
      for (const value of [org.email, org.phone, center.address])
        await expect(d.locator("body")).not.toContainText(value);
    }
    await sizes(d, path || "home");
  }
  expect(dashboards).toBe(0);
  expect(workspaces).toBe(0);
  await go(a, "admin/login");
  await fill(a, { email: "coord@example.org", password: f.password });
  await click(a, "Sign in");
  await expect(a.locator(".metrics")).toBeVisible();
  await go(d, "");
  await click(d, "Menu");
  await d.getByRole("link", { name: "Current needs", exact: true }).click();
  await d.getByLabel("Find a need").fill("no such size");
  await expect(d.getByText("0 matches")).toBeVisible();
  await d.getByLabel("Find a need").fill("RIVERSIDE");
  await d.getByRole("link", { name: "Warm blankets for winter" }).click();
  await d.getByRole("link", { name: "Donate", exact: true }).click();
  await d.getByRole("link", { name: "Create account" }).click();
  await register(d, "donor", "Sky");
  await expect(d.locator("[name=need]")).toHaveValue(need.id);
  await sizes(d, "donate");
  await fill(d, { quantity0: "20" });
  await click(d, "Continue");
  await fill(d, { area: "Riverside", address: "3 Private Street", scheduled });
  await click(d, "Continue");
  await click(d, "Back");
  await expect(d.locator("[name=address]")).toHaveValue("3 Private Street");
  await click(d, "Continue");
  await d.route("**/api/offers", async (r) => {
    if (r.request().method() === "POST") {
      await r.fetch();
      await r.abort("failed");
      await d.unroute("**/api/offers");
    } else await r.continue();
  });
  await click(d, "Confirm donation");
  await expect(d.getByText(/Donation submitted ·/)).toBeVisible();
  const [offer] = await list("offers");
  expect(await list("offers")).toHaveLength(1);
  const accept = async (id: string) => {
    await go(a, "offers");
    await a.locator('a[href="/offers/' + id + '"]').click();
    await click(a, "Accept offer");
    await save(a, "Approve schedule");
  };
  await accept(offer.id);
  await d.reload();
  await expect(d.getByText(/Donation accepted/)).toBeVisible();
  console.log(
    "A · Public route matrix, prefill, lost response, saved offer and acceptance passed",
  );
  const apply = async (p: Page, kind: string, who: string) => {
    await go(p, "register/" + kind);
    await register(p, kind, who);
    await expect(p.getByText("Application status")).toBeVisible();
    await sizes(p, "application");
    expect((await p.request.get(url + "/api/dashboard")).status()).toBe(403);
    await go(p, "pickups");
    await expect(p.locator("h1")).toHaveText("Access denied");
    await go(a, kind + "-applications");
    await expect(button(a, "Approve")).toBeVisible();
    await sizes(a, "applications");
    await click(a, "Approve");
    await save(a, "Approve application");
    await go(p, kind);
    await expect(p.locator(".metrics")).toBeVisible();
    await sizes(p, kind);
  };
  await apply(v, "volunteer", "Casey");
  const path = "pickups/" + (await must("offers", offer.id)).taskId;
  await go(v, path);
  await save(v, "Claim pickup");
  await click(v, "Record collection");
  await fill(v, { "0-quantity": "18" });
  await save(v, "Record collection");
  await save(v, "Submit for inspection");
  await go(a, path);
  await click(a, "Inspect items");
  await fill(a, { "0-Good": "15", "0-Needs cleaning": "2", "0-Damaged": "1" });
  await save(a, "Approve inspection");
  expect((await must("campaigns", need.id)).accepted).toBe(15);
  console.log(
    "B/C · Mobile application, access denial, pickup and mixed inspection passed",
  );
  await go(d2, "register/donor");
  await register(d2, "donor", "Jamie");
  await go(d2, "donate");
  await fill(d2, { quantity0: "15" });
  await click(d2, "Continue");
  await click(d2, "Self-drop");
  await fill(d2, { scheduled });
  await click(d2, "Continue");
  await click(d2, "Confirm donation");
  await expect(d2.getByText(/Donation submitted ·/)).toBeVisible();
  const drop = (await list("offers")).find((o) => o.method === "Self-drop")!;
  await accept(drop.id);
  await go(a, "receipts");
  await click(a, "Record receipt");
  await save(a, "Record receipt");
  await click(a, "Inspect items");
  await save(a, "Approve inspection");
  expect(await list("pickups")).toHaveLength(1);
  expect((await list("inventory"))[0].available).toBe(30);
  console.log("D · Mobile self-drop to inspection, no volunteer task");
  await apply(s, "shelter", "Sage");
  await click(s, "New request");
  await fill(s, { "0-quantity": "25", due: scheduled });
  await save(s, "Submit request");
  const [request] = await list("requests");
  await go(a, "requests/" + request.id);
  await save(a, "Approve request");
  await go(a, "recommendations");
  await save(a, "Reserve stock");
  await click(a, "Create delivery");
  await save(a, "Create delivery");
  const [delivery] = await list("deliveries");
  expect(delivery.parts?.map((p) => p.quantity)).toEqual([15, 10]);
  await go(v, "deliveries/" + delivery.id);
  for (const action of [
    "Claim delivery",
    "Collect supplies",
    "Dispatch",
    "Request confirmation",
  ])
    await save(v, action);
  await go(s, "shelter");
  await click(s, "Verify receipt");
  await fill(s, { received: "23" });
  await click(s, "Generate code");
  const code = await s.locator(".code").innerText();
  await click(s, "Close");
  await click(v, "Enter code");
  await fill(v, { code });
  await save(v, "Confirm delivery");
  await go(d, "offers/" + offer.id);
  await expect(d.getByText(/awaiting batch reconciliation/)).toBeVisible();
  await go(a, "discrepancies/" + (await list("discrepancies"))[0].id);
  await click(a, "Resolve discrepancy");
  await fill(a, { return1: "2", reason: "Verified label" });
  await save(a, "Save");
  await go(d, "offers/" + offer.id);
  await expect(d.getByText(/15 confirmed delivered/)).toBeVisible();
  await sizes(d, "journey");
  await go(d2, "offers/" + drop.id);
  await expect(d2.getByText(/8 confirmed delivered/)).toBeVisible();
  const [stock] = await list("inventory");
  expect([stock.delivered, stock.available, stock.quarantined]).toEqual([
    23, 5, 4,
  ]);
  expect((await must("requests", request.id)).delivered).toBe(23);
  expect((await list("allocations"))[0].status).toBe("CLOSED");
  expect(
    (await list("notifications")).some((n) =>
      n.message.startsWith("Confirmed 23"),
    ),
  ).toBe(true);
  console.log(
    "E/F/G · Shelter onboarding, distribution and mixed lot reconciliation passed",
  );
  for (const path of [
    "coordinator",
    "offers",
    "campaigns",
    "organisation",
    "receipts",
    "quarantine",
    "volunteer-applications",
    "shelter-applications",
  ]) {
    await go(a, path);
    await sizes(a, path);
  }
  await go(d, "donor");
  await sizes(d, "donor");
  const x = await page(),
    y = await page();
  const start = async (p: Page, role: string) => {
    await go(p, "demo");
    await click(p, "Explore as " + role);
    await expect(p.locator(".demo-bar")).toBeVisible();
  };
  const change = async (p: Page, role: string) => {
    await p.getByLabel("Switch role").selectOption(role);
    await expect(p).toHaveURL(url + "/" + role.toLowerCase());
    await expect(p.locator(".demo-bar")).toBeVisible();
  };
  const before = await list("inventory");
  await start(x, "Donor");
  await start(y, "Coordinator");
  const otherOffers = await (await y.request.get(url + "/api/offers")).json();
  expect(otherOffers).toHaveLength(5);
  await expect(y.getByText("Compare allocations")).toBeVisible();
  await sizes(y, "coverage");
  await y.getByText("Compare allocations").click();
  const compare = y.locator(".comparison");
  await expect(compare).toContainText("12 available for 24 needed");
  await expect(compare.locator(".plan-row b")).toHaveText([
    "12",
    "7",
    "0",
    "5",
  ]);
  await sizes(y, "split");
  await click(y, "Review split");
  await expect(y.locator("dialog")).toContainText("7 of 14");
  await expect(y.locator("dialog")).toContainText("5 of 10");
  await sizes(y, "review-split");
  await click(y, "Close");
  await expect(compare).toBeVisible();
  await click(y, "Review split");
  await save(y, "Confirm split");
  await expect(compare).toHaveCount(0);
  await expect(y.getByText(/7 × Gloves reserved/)).toBeVisible();
  await expect(
    y.getByText(/5 × Gloves reserved/).filter({ hasText: "Udaan Shelter" }),
  ).toBeVisible();
  console.log(
    "Proportional split preview, dismissal, approval and verified reservations passed",
  );
  await go(x, "donate");
  await expect(x.locator("[name=quantity0]")).toHaveValue("10");
  await fill(x, { quantity0: "10" });
  await click(x, "Continue");
  await fill(x, { address: "Fiction lane", scheduled });
  await click(x, "Continue");
  await click(x, "Confirm donation");
  await expect(x.getByText(/Donation submitted ·/)).toBeVisible();
  await change(x, "Coordinator");
  await go(x, "offers");
  await x.locator('main a[href^="/offers/"]').first().click();
  await click(x, "Accept offer");
  await save(x, "Approve schedule");
  expect((await y.request.get(url + "/api/offers")).status()).toBe(200);
  expect(await (await y.request.get(url + "/api/offers")).json()).toEqual(
    otherOffers,
  );
  expect((await x.request.get(url + "/api/organisation")).status()).toBe(403);
  await change(x, "Volunteer");
  await expect(x.locator(".job").first()).toBeVisible();
  await sizes(x, "jobs");
  await go(x, "pickups");
  await x.locator(".row").filter({ hasText: "10 × Blankets" }).click();
  await save(x, "Claim pickup");
  await click(x, "Record collection");
  await save(x, "Record collection");
  await save(x, "Submit for inspection");
  await change(x, "Coordinator");
  const guided = async (step: number) => {
    await expect(x.getByText(new RegExp("Step " + step + "/10"))).toBeVisible();
    const link = x.getByRole("link", { name: /Open step/ });
    const path = await link.getAttribute("href");
    await link.click();
    await expect(x).toHaveURL(url + path);
    await expect(x.locator("h1")).not.toHaveText("Overview");
  };
  await guided(5);
  await click(x, "Inspect items");
  await save(x, "Approve inspection");
  await change(x, "Shelter");
  await sizes(x, "demo");
  await guided(6);
  await click(x, "New request");
  await fill(x, { "0-quantity": "10", due: scheduled });
  await save(x, "Submit request");
  await change(x, "Coordinator");
  await guided(7);
  await save(x, "Approve request");
  await go(x, "recommendations");
  const blanket = x
    .locator("section")
    .filter({ hasText: "10 × Blankets" })
    .filter({ has: x.getByRole("button", { name: "Reserve stock" }) });
  const [reservation] = await Promise.all([
    x.waitForResponse((r) => r.request().method() === "POST"),
    blanket.getByRole("button", { name: "Reserve stock" }).click(),
  ]);
  expect(reservation.status()).toBe(200);
  await x
    .locator("section")
    .filter({ hasText: "10 × Blankets reserved" })
    .getByRole("button", { name: "Create delivery" })
    .click();
  await save(x, "Create delivery");
  await change(x, "Volunteer");
  await guided(8);
  for (const action of [
    "Claim delivery",
    "Collect supplies",
    "Dispatch",
    "Request confirmation",
  ])
    await save(x, action);
  await change(x, "Shelter");
  await guided(9);
  await click(x, "Verify receipt");
  await fill(x, { received: "10" });
  await click(x, "Generate code");
  const confirmation = await x.locator(".code").innerText();
  await click(x, "Close");
  await change(x, "Volunteer");
  await guided(9);
  await click(x, "Enter code");
  await fill(x, { code: confirmation });
  await save(x, "Confirm delivery");
  await change(x, "Donor");
  await guided(10);
  await expect(x.getByText(/10 confirmed delivered/)).toBeVisible();
  await change(x, "Shelter");
  await x.getByRole("link", { name: /Quick tour/ }).click();
  await expect(
    x.locator(".detail").getByRole("button", { name: "Verify receipt" }),
  ).toBeVisible();
  console.log("Full ten-step guided demo and ready-to-verify delivery passed");
  await click(x, "Reset demo");
  await expect(x.getByText(/Step 1\/10/)).toBeVisible();
  await change(x, "Coordinator");
  await go(x, "offers");
  const seededOffers = x.locator('main a[href^="/offers/"]');
  await expect(seededOffers).toHaveCount(5);
  await expect(seededOffers.filter({ hasText: "10 × Blankets" })).toHaveCount(
    0,
  );
  await x.getByLabel("Search", { exact: true }).fill("10 × Blankets");
  await expect(x.getByText("No donations here yet.")).toBeVisible();
  await x.getByLabel("Search", { exact: true }).fill("");
  await seededOffers
    .filter({ hasText: "20 × Blankets" })
    .filter({ has: x.getByText("pending", { exact: true }) })
    .click();
  await click(x, "Accept offer");
  await save(x, "Approve schedule");
  await change(x, "Volunteer");
  await go(x, "pickups");
  await x.locator(".row").filter({ hasText: "15 × Jackets" }).click();
  await save(x, "Claim pickup");
  await x.reload();
  await x.setViewportSize({ width: 320, height: 568 });
  await click(x, "Record collection");
  await expect(x.locator("dialog")).toBeVisible();
  await x.screenshot({
    path: "test-results/collection320.png",
    animations: "disabled",
  });
  await x.setViewportSize({ width: 375, height: 812 });
  await fill(x, { "0-quantity": "14" });
  await save(x, "Record collection");
  await save(x, "Submit for inspection");
  await change(x, "Coordinator");
  await go(x, "inspections");
  await x.locator(".row").filter({ hasText: "20 × Blankets" }).click();
  await click(x, "Inspect items");
  await fill(x, { "0-Good": "17", "0-Needs cleaning": "2", "0-Damaged": "1" });
  await save(x, "Approve inspection");
  const dashboard = await (await x.request.get(url + "/api/dashboard")).json();
  expect(
    dashboard.inventory.find(
      (i: { category: string }) => i.category === "Blankets",
    ),
  ).toMatchObject({
    size: "SINGLE",
    available: 17,
    quarantined: 2,
    rejected: 1,
  });
  await change(x, "Volunteer");
  await go(x, "deliveries");
  await x.locator(".row").filter({ hasText: "5 × Gloves" }).click();
  for (const label of [
    "Claim delivery",
    "Collect supplies",
    "Dispatch",
    "Request confirmation",
  ])
    await save(x, label);
  // Both assignments can require a code. Follow the exact task across roles.
  const verifyGloves = async (
    quantity: number,
    delivered: number,
    quick: boolean,
  ) => {
    const open = async (role: "Shelter" | "Volunteer") => {
      await change(x, role);
      if (quick) {
        const tour = x.getByRole("link", { name: /Quick tour/ });
        const path = await tour.getAttribute("href");
        await tour.click();
        await expect(x).toHaveURL(url + path);
      } else {
        await go(x, "deliveries");
        await x
          .locator(".row")
          .filter({ hasText: quantity + " × Gloves" })
          .click();
      }
      await expect(x.locator(".row")).toHaveCount(1);
      await expect(x.locator(".row b")).toHaveText(quantity + " × Gloves");
      const action = role === "Shelter" ? "Verify receipt" : "Enter code";
      await x
        .locator(".detail")
        .getByRole("button", { name: action, exact: true })
        .click();
      return x.url();
    };
    const task = await open("Shelter");
    await fill(x, { received: String(quantity) });
    await click(x, "Generate code");
    const code = await x.locator(".code").innerText();
    await click(x, "Close");
    expect(await open("Volunteer")).toBe(task);
    await fill(x, { code });
    await save(x, "Confirm delivery");
    await change(x, "Donor");
    await go(x, "offers");
    await seededOffers.filter({ hasText: "40 × Gloves" }).click();
    await expect(
      x.getByText(new RegExp(delivered + " confirmed delivered")),
    ).toBeVisible();
  };
  await verifyGloves(10, 16, true);
  await verifyGloves(5, 21, false);
  await go(x, "offers");
  await seededOffers.filter({ hasText: "12 × Socks" }).click();
  await expect(x.getByText(/10 confirmed delivered/)).toBeVisible();
  console.log(
    "Delhi demo intake, inspection, dispatch, quick verification and donor tracking passed",
  );
  await click(x, "Exit demo");
  await expect(x).toHaveURL(url + "/");
  expect(await list("inventory")).toEqual(before);
  await go(a, "organisation");
  await fill(a, { description: "Verified public description" });
  await save(a, "Save settings");
  expect((await must("organisation", "profile")).description).toBe(
    "Verified public description",
  );
  await go(a, "campaigns");
  await click(a, "New donation need");
  await fill(a, {
    title: "Urgent winter needs",
    description: "Warm items",
    quantity: "200",
    due: scheduled,
  });
  await save(a, "Publish need");
  await go(x, "needs");
  await expect(x.getByText("Urgent winter needs")).toBeVisible();
  await go(a, "users");
  await click(a, "Invite coordinator");
  const email = "invited@example.org",
    password = secret();
  await fill(a, { name: "Invited", email });
  await click(a, "Create invitation");
  const privateURL = await a
    .getByLabel("Account link", { exact: true })
    .inputValue();
  await x.goto(privateURL);
  await fill(x, { password, confirm: password });
  await click(x, "Save password");
  await expect(x.getByText(/Password saved/)).toBeVisible();
  await go(x, "admin/login");
  await fill(x, { email, password });
  await click(x, "Sign in");
  await expect(x).toHaveURL(url + "/coordinator");
  await go(x, "users");
  await expect(button(x, "Invite coordinator")).toHaveCount(0);
  console.log(
    "Organisation settings, campaign publication and coordinator invitation passed",
  );
  expect(issues).toEqual([]);
  console.log(
    "H/I/J/K · Independent demos, role switching, reset, exit, retries and nine viewports passed",
  );
}

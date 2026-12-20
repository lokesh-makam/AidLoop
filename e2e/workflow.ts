import { expect, type Browser, type Page } from "@playwright/test";
import { secret } from "../backend/tests/fixture";
export async function workflow(
  browser: Browser,
  password: string,
  url = "http://127.0.0.1:15173",
) {
  const errors: string[] = [];
  const pages: Page[] = [];
  const go = async (p: Page, path: string) => {
    await p.goto(url + "/" + path);
    await expect(p.locator("h1")).toBeVisible();
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
  };
  const btn = (p: Page, name: string) =>
    p.getByRole("button", { name, exact: true });
  const click = async (p: Page, name: string) => btn(p, name).click();
  const fill = async (p: Page, label: string, value: string) =>
    p.getByLabel(label, { exact: false }).first().fill(value);
  const save = async (p: Page, action: string) => {
    const scope = (await p.locator("dialog").count()) ? p.locator("dialog") : p;
    const [r] = await Promise.all([
      p.waitForResponse((r) => r.request().method() === "POST"),
      scope.getByRole("button", { name: action, exact: true }).click(),
    ]);
    if (!r.ok())
      throw Error(action + " " + r.status() + " " + (await r.json()).error);
    await expect(p.getByRole("dialog")).toHaveCount(0);
    await expect(p.locator(".toast")).toBeVisible();
  };
  const first = async (p: Page, path: string) => {
    await go(p, path);
    await p.locator(".row").first().click();
    await expect(p.locator(".detail")).toBeVisible();
  };
  async function signIn(name: string, key: string, mobile = false) {
    const p = await browser.newPage({
      viewport: mobile
        ? { width: 375, height: 812 }
        : { width: 1440, height: 930 },
    });
    pages.push(p);
    p.setDefaultTimeout(6500);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => {
      if (m.type() === "error" && !/status of (403|409)/.test(m.text()))
        errors.push(m.text());
    });
    p.on("requestfailed", (r) => {
      if (r.failure()?.errorText !== "net::ERR_ABORTED") errors.push(r.url());
    });
    p.on("response", (r) => {
      if (r.status() >= 400 && ![403, 409].includes(r.status()))
        errors.push(r.url() + " " + r.status());
    });
    p.on("dialog", (d) => d.accept());
    await go(p, "login");

    await fill(p, "Email address", name + "@example.org");
    await p.locator("input[name=password]").fill(key);
    await click(p, "Sign in");
    await expect(p.getByRole("heading", { name: "Overview" })).toBeVisible();
    return p;
  }
  try {
    const a = await signIn("coord", password);
    for (const point of [true, false]) {
      await go(a, point ? "collection-points" : "shelters");
      await click(a, point ? "Add collection point" : "Add shelter");
      for (const [k, v] of Object.entries({
        name: point ? "Depot" : "Haven",
        city: "Town",
        address: "Test lane",
        contact: "desk@example.org",
        contactPerson: "Manager",
        ...(point ? { postalCode: "12345", hours: "Daytime" } : {}),
      }))
        await a.locator('input[name="' + k + '"]').fill(v);
      await save(a, "Save");
    }

    const key = secret();
    for (const name of ["porter", "helper", "receiver"]) {
      await go(a, "users");
      await click(a, "New account");
      if (name === "receiver")
        await a.locator("[name=role]").selectOption("Shelter");
      await fill(a, "Full name", name);
      await fill(a, "Email", name + "@example.org");
      await fill(a, "Initial password", key);
      await save(a, "Create account");
    }
    const v = await signIn("porter", key, true),
      w = await signIn("helper", key),
      s = await signIn("receiver", key, true);
    const scheduled = new Date(Date.now() + 48 * 3600000)
      .toISOString()
      .slice(0, 16);
    async function offer() {
      await go(a, "pickups");
      await click(a, "New donation");
      await fill(a, "Donor name", "Test donation");
      await fill(a, "Phone", "desk@example.org");
      await fill(a, "Public area", "Station");
      await fill(a, "Public city", "Town");
      await fill(a, "Pickup address", "Town");
      await fill(a, "Preferred pickup", scheduled);
      await fill(a, "Quantity", "12");
      await save(a, "Register donation");
    }
    await offer();
    await first(v, "pickups");
    await save(v, "Claim pickup");
    await click(v, "Record collection");
    expect(
      await v
        .locator("dialog")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBeTruthy();
    await save(v, "Record collection");
    await save(v, "Submit for inspection");
    await first(a, "inspections");
    await click(a, "Inspect items");
    await save(a, "Approve inspection");
    await go(a, "inventory");
    await expect(a.locator(".status")).toHaveText("12 available");
    console.log("A · Donation to inspected stock passed");
    async function reserve(qty: string) {
      await go(s, "requests");
      await click(s, "New request");
      await fill(s, "Quantity", qty);
      await fill(s, "Required by", scheduled);
      await save(s, "Submit request");
      await first(a, "requests");
      await save(a, "Approve request");
      await go(a, "recommendations");
      await save(a, "Reserve stock");
    }
    async function deliver(qty: string) {
      await first(a, "allocations");
      await click(a, "Create delivery");
      await save(a, "Create delivery");
      await first(v, "deliveries");
      for (const step of [
        "Claim delivery",
        "Collect supplies",
        "Dispatch",
        "Request confirmation",
      ])
        await save(v, step);
      await first(s, "deliveries");
      await click(s, "Verify receipt");
      await fill(s, "Received quantity", qty);
      await click(s, "Generate code");
      const code = await s.locator(".code").innerText();
      await click(s, "Close");
      await click(v, "Enter code");
      await fill(v, "Six-digit code", code);
      await save(v, "Confirm delivery");
    }
    await reserve("4");
    await deliver("4");
    await first(s, "requests");
    await expect(s.locator(".status")).toHaveText("fulfilled");
    console.log("B · Request to verified delivery passed");
    await offer();
    await Promise.all([first(v, "pickups"), first(w, "pickups")]);
    const results = await Promise.all(
      [v, w].map(async (p) => {
        const response = p.waitForResponse((r) => r.url().endsWith("/claim"));
        await click(p, "Claim pickup");
        return (await response).status();
      }),
    );
    expect(results.sort()).toEqual([200, 409]);
    await Promise.all([go(v, "pickups"), go(w, "pickups")]);
    expect(
      (await v.locator(".row").count()) + (await w.locator(".row").count()),
    ).toBe(2);
    console.log("C · Competing browser claims passed");
    await reserve("8");
    await first(s, "requests");
    await click(s, "Change quantity");
    await fill(s, "New quantity", "3");
    await fill(s, "Reason", "Fewer residents");
    await click(s, "Preview change");
    await save(s, "Confirm change");
    await first(a, "requests");
    await save(a, "Approve change");
    await go(a, "inventory");
    await expect(a.locator(".status")).toHaveText("5 available");
    console.log("D · Requirement reduction passed");
    await reserve("5");
    await deliver("2");
    await first(a, "discrepancies");
    await click(a, "Resolve discrepancy");
    await fill(a, "Reason", "Received back at depot");
    await save(a, "Save");
    await first(a, "inventory");
    await expect(a.locator(".counts")).toContainText("quarantined3");
    await expect(a.locator(".counts")).toContainText("delivered6");
    console.log("E · Partial delivery and inspected return queue passed");
    await go(v, "users");
    await expect(v.locator("h1")).toHaveText("Access denied");
    expect((await v.request.get(url + "/api/users")).status()).toBe(403);
    await click(v, "Menu");
    await v.getByRole("link", { name: "Overview" }).click();
    await expect(v.locator("h1")).toHaveText("Overview");
    await click(v, "Sign out");
    await expect(v.locator("h1")).toHaveText("Welcome back");
    console.log("F · Permissions and logout passed");
    await go(a, "audit");
    await expect(a.locator(".row")).toHaveCount(10);
    await click(a, "Next");
    await expect(a.locator("footer")).toContainText("Page 2");
    await fill(a, "Search", "Donation registered");
    await expect(a.locator(".row")).toHaveCount(2);
    await go(a, "pickups");
    await a.getByLabel("Filter").selectOption("COMPLETED");
    await expect(a.locator(".row")).toHaveCount(1);
    await go(a, "notifications");
    await save(a, "Mark all as read");
    await expect(btn(a, "Mark all as read")).toHaveCount(0);
    await go(a, "reports");
    const [download] = await Promise.all([
      a.waitForEvent("download"),
      a.getByText(/Inventory ·/).click(),
    ]);
    expect(download.suggestedFilename()).toBe("Sahaay-inventory.csv");
    await go(a, "overview");
    console.log(
      "Search, filter, pagination, notification state and CSV passed",
    );
    await first(a, "inventory");
    await click(a, "Reinspect (3)");
    await fill(a, "Quantity", "3");
    await fill(a, "Reason", "Rechecked condition");
    await save(a, "Save");
    await expect(a.locator(".status")).toHaveText("3 available");
    await a.getByRole("link", { name: "Movement history" }).click();
    await expect(a.locator(".row").first()).toContainText(
      "quarantined → available",
    );
    for (const path of ["shelters", "collection-points"]) {
      await first(a, path);
      await click(a, "Edit location");
      await a.locator("select[name=active]").selectOption("Inactive");
      await save(a, "Save");
      await expect(a.locator(".status")).toHaveText("inactive");
    }
    await first(a, "users");
    await save(a, "Deactivate");
    await expect(a.locator(".status")).toHaveText("inactive");
    await save(a, "Activate");
    await expect(a.locator(".status")).toHaveText("active");
    await go(w, "profile");
    await w.locator("input[name=current]").fill(key);
    await w.locator("input[name=password]").fill(secret());
    await click(w, "Change password");
    await expect(w.locator("h1")).toHaveText("Welcome back");
    console.log(
      "Reinspection, movement history, location status, account activation and password change passed",
    );
    expect(errors).toEqual([]);
  } catch (e) {
    for (const p of pages)
      console.log(p.url(), await p.locator("[role=alert]").allTextContents());
    console.log(errors);
    throw e;
  }
}

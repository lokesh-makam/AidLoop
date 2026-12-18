import { expect, type Page, type Browser } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { allowRateWindow } from "../backend/tests/fixture";
import {
  user,
  center,
  location,
  donation,
  type Scenario,
} from "../backend/tests/scenarios";
export const dimensions = [
  [320, 568],
  [375, 812],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1024, 768],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
];
const routes = [
  "",
  "pickups",
  "inspections",
  "collection-points",
  "inventory",
  "movements",
  "shelters",
  "requests",
  "recommendations",
  "allocations",
  "deliveries",
  "discrepancies",
  "users",
  "reports",
  "audit",
  "notifications",
  "profile",
];
const volunteerPages = [
  "",
  "pickups",
  "deliveries",
  "audit",
  "notifications",
  "profile",
];
const shelterPages = [
  "",
  "requests",
  "allocations",
  "deliveries",
  "discrepancies",
  "audit",
  "notifications",
  "profile",
];
export async function ui(browser: Browser, f: Scenario) {
  const errors: string[] = [],
    overflows = new Set<string>();
  const url = "http://127.0.0.1:" + process.env.WEB_PORT;
  const { list, Tx, must, sha } =
    await import("../backend/src/repositories/store");
  const { reminders } = await import("../backend/src/jobs/reminders");
  const { admin } = f;
  mkdirSync("test-results", { recursive: true });
  const button = (p: Page, name: string) =>
    p.getByRole("button", { name, exact: true });
  const go = async (p: Page, path: string) => {
    await p.goto(url + "/" + path);
    await expect(p.locator("h1")).toBeVisible();
  };
  async function save(p: Page, name: string, status = 200) {
    const scope = (await p.locator("dialog").count()) ? p.locator("dialog") : p;
    const [res] = await Promise.all([
      p.waitForResponse((r) => r.request().method() === "POST"),
      scope.getByRole("button", { name, exact: true }).click(),
    ]);
    expect(res.status(), name).toBe(status);
    if (status < 400) await expect(p.locator("dialog")).toHaveCount(0);
    await expect(p.locator("button:disabled.primary")).toHaveCount(0);
  }
  async function login(email: string, password: string) {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    p.setDefaultTimeout(8000);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (d) => d.accept());
    await go(p, "inventory");
    await expect(p.locator("h1")).toHaveText("Welcome back");
    await button(p, "Show password").click();
    await expect(p.locator("input[name=password]")).toHaveAttribute(
      "type",
      "text",
    );
    await button(p, "Hide password").click();
    await p.locator("input[name=email]").fill(email);
    await p.locator("input[name=password]").fill(password);
    await button(p, "Sign in").click();
    await expect(p.locator("h1")).toHaveText(/Inventory|Access denied/);
    await p.locator("aside a").filter({ hasText: "Overview" }).click();
    await expect(p.locator(".metrics")).toBeVisible();
    await p.reload();
    await expect(p.locator(".metrics")).toBeVisible();
    return p;
  }
  async function checkSizes(p: Page, key: string) {
    for (const [width, height] of dimensions) {
      await p.setViewportSize({ width, height });
      const bad = await p.evaluate(async () => {
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        const list: string[] = [];
        if (document.documentElement.scrollWidth > innerWidth)
          list.push("body");
        for (const el of document.querySelectorAll(
          "h1,h2,.panel,.row,.status,.topbar,dialog,fieldset,.actions,.heading,footer,nav,.profile,.tabs,.toolbar",
        )) {
          const box = el.getBoundingClientRect();
          if (!box.width) continue;
          if (
            box.left < -1 ||
            box.right > innerWidth + 1 ||
            el.scrollWidth > el.clientWidth + 2 ||
            (el.tagName === "DIALOG" &&
              (box.top < 0 || box.bottom > innerHeight + 1))
          )
            list.push(el.className || el.tagName);
        }
        return list.join(",");
      });
      if (bad) overflows.add(key + " " + width + " " + bad);
      if (
        width === 320 &&
        [
          "Coordinator-pickups",
          "Coordinator-profile",
          "Shelter-profile",
          "Coordinator-",
          "Shelter-",
          "Volunteer-",
          "edit",
          "collection",
        ].includes(key)
      )
        await p.screenshot({ path: "test-results/" + key + ".png" });
    }
  }
  const a = await login("coord@example.org", f.password);
  await expect(a.locator(".metrics strong")).toHaveText(Array(12).fill("0"));
  for (const path of routes.slice(1)) {
    await a.locator('aside a[href="/' + path + '"]').click();
    await expect(a.locator("h1")).not.toHaveText("Access denied");
    if (!["profile", "reports", "audit"].includes(path))
      await expect(a.locator(".empty").first()).toBeVisible();
  }
  const p1 = await admin("collection-points", {
    ...center,
    name: "Depot " + "SeverelyLong".repeat(11),
  });
  const h = await admin("shelters", {
    ...location,
    name: "Central" + "Warehouse".repeat(15),
  });
  const h2 = await admin("shelters", { ...location, name: "Lakeside" });
  const coord2 = await user(f, "Coordinator", "second");
  const volunteer = await user(f, "Volunteer", "carol");
  const receiver = await user(f, "Shelter", "shelterone", h.id);
  const receiver2 = await user(f, "Shelter", "sheltertwo", h2.id);
  const b = await login(coord2.email, coord2.password);
  const v = await login(volunteer.email, volunteer.password);
  const s = await login(receiver.email, receiver.password);
  const s2 = await login(receiver2.email, receiver2.password);
  const p =
    "pickups/" +
    (
      await admin("pickups", {
        ...donation(),
        donor: "Donor" + "Name".repeat(36),
        address: "Lane" + "address".repeat(20),
        notes: "<script>window.bad=true</script>",
      })
    ).id;
  await go(a, p);
  await expect(a.locator(".detail")).toContainText("<script>");
  expect(await a.evaluate(() => Object.hasOwn(window, "bad"))).toBe(false);
  await button(a, "Edit donation").click();
  await checkSizes(a, "edit");
  await a.locator("input[name=donor]").fill("Updated donor");
  await button(a, "Add item").click();
  await a.locator('[name="1-category"]').selectOption("Other");
  await a.locator('[name="1-supply"]').fill("Linens");
  await button(a, "Remove item").last().click();
  await save(a, "Save donation");
  await expect(a.locator(".row")).toContainText("Updated donor");
  await go(v, p);
  await save(v, "Claim pickup");
  const expired = await must("pickups", p.split("/")[1]);
  const tx = new Tx();
  tx.put("pickups", { ...expired, expires: Date.now() - 1 });
  await tx.commit();
  await reminders();
  await reminders();
  await go(v, "notifications");
  await v.locator(".row").filter({ hasText: "Assignment expired" }).click();
  await save(v, "Mark as read");
  await v.getByText("Open record").click();
  await expect(v.locator(".status")).toHaveText("open");
  console.log("I · Scheduler and persistent notification navigation passed");
  await save(v, "Claim pickup");
  await save(v, "Release assignment");
  await save(v, "Claim pickup");
  await button(v, "Record collection").click();
  await checkSizes(v, "collection");
  await v.setViewportSize({ width: 320, height: 568 });
  for (const [i, c] of ["New", "Needs cleaning", "Damaged"].entries()) {
    if (i) await button(v, "Add item").click();
    await v.locator('[name="' + i + '-condition"]').selectOption(c);
    await v
      .locator('[name="' + i + '-quantity"]')
      .fill(i === 0 ? "15" : i === 1 ? "2" : "1");
    await v.locator('[name="' + i + '-pointId"]').selectOption(p1.id);
  }
  await save(v, "Record collection");
  await save(v, "Submit for inspection");
  await go(a, p);
  await button(a, "Inspect items").click();
  await save(a, "Approve inspection");
  const inventory = async () => (await list("inventory"))[0];
  const inv = await inventory();
  expect([inv.available, inv.quarantined, inv.rejected]).toEqual([15, 2, 1]);
  await go(a, "inventory/" + inv.id);
  await button(a, "Reinspect (2)").click();
  await a.getByLabel("Quantity").fill("1");
  await a.getByLabel("Reason").fill("Clean");
  await save(a, "Save");
  await button(a, "Reinspect (1)").click();
  await a.locator("[name=decision]").selectOption("reject");
  await a.getByLabel("Quantity").fill("1");
  await a.getByLabel("Reason").fill("Failed");
  await save(a, "Save");
  await expect.poll(async () => (await inventory()).rejected).toBe(2);
  expect((await inventory()).available).toBe(16);
  await button(a, "Correct stock").click();
  await a.getByLabel("Quantity").fill("34");
  await a.getByLabel("Reason").fill("Counted at depot");
  await save(a, "Save");
  expect((await inventory()).available).toBe(50);
  console.log(
    "G · Inspection, sanitation, rejection, correction and ledger passed",
  );
  async function request(p: Page, qty: number, priority: string) {
    await go(p, "requests");
    await button(p, "New request").click();
    await p.getByLabel("Quantity").fill(String(qty));
    await p.getByLabel("Priority").selectOption(priority);
    await p
      .getByLabel("Required by")
      .fill(new Date(Date.now() + 86400000).toISOString().slice(0, 16));
    await save(p, "Submit request", 201);
    const r = (await list("requests")).find((n) => n.status === "PENDING")!;
    await go(a, "requests/" + r.id);
    await save(a, "Approve request");
    return r;
  }
  await s.setViewportSize({ width: 390, height: 844 });
  const x = await request(s, 40, "Critical");
  const y = await request(s2, 30, "Normal");
  await Promise.all([go(a, "recommendations"), go(b, "recommendations")]);
  const reserve = async (p: Page, i: number) => {
    const [res] = await Promise.all([
      p.waitForResponse((r) => r.request().method() === "POST"),
      button(p, "Reserve stock").nth(i).click(),
    ]);
    return res.status();
  };
  await expect(button(b, "Reserve stock")).toHaveCount(2);
  await expect(button(a, "Reserve stock")).toHaveCount(2);
  const results = await Promise.all([reserve(a, 0), reserve(b, 1)]);
  expect(results.sort()).toEqual([200, 409]);
  await go(a, "recommendations");
  await save(a, "Reserve stock");
  expect((await inventory()).reserved).toBe(50);
  console.log(
    "D · Independent coordinators compete for 50 units without overselling",
  );
  await go(s, "requests/" + x.id);
  await button(s, "Change quantity").click();
  await s.getByLabel("Reason").fill("Census");
  await button(s, "Preview change").click();
  await expect(s.getByRole("alert")).toContainText(
    "Enter a different quantity",
  );
  await expect(button(s, "Confirm change")).toHaveCount(0);
  await s.getByLabel("New quantity").fill("20");
  await button(s, "Preview change").click();
  await save(s, "Confirm change");
  await go(a, "requests/" + x.id);
  await save(a, "Approve change");
  expect((await inventory()).available).toBe(20);
  await go(b, "recommendations");
  await save(b, "Reserve stock");
  expect((await must("requests", y.id)).committed).toBe(30);
  expect((await inventory()).available).toBe(0);
  console.log("E · Released stock reassigned to a different shelter");

  for (const [actor, page, paths] of [
    ["Coordinator", a, routes],
    ["Volunteer", v, volunteerPages],
    ["Shelter", s, shelterPages],
  ] as const) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await go(page, actor.toLowerCase());
    if (actor === "Volunteer")
      await page.evaluate(() => {
        localStorage.setItem("role", "Coordinator");
        sessionStorage.setItem("userId", "other");
      });
    for (const path of routes) {
      if (!paths.includes(path)) {
        await go(page, path);
        await expect(page.locator("h1")).toHaveText("Access denied");
        continue;
      }
      await page
        .locator('aside a[href="/' + (path || actor.toLowerCase()) + '"]')
        .click();
      await expect(page).toHaveURL(url + "/" + (path || actor.toLowerCase()));
      if (path === "profile")
        await expect(
          page.getByRole("heading", { name: "Account settings" }),
        ).toBeVisible();
      await expect(page.locator("h1")).not.toHaveText("Access denied");
      await expect(page.locator("h1")).not.toHaveText("Page not found");
      if (path === "") {
        const values =
          actor === "Coordinator"
            ? [0, 50, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0]
            : actor === "Volunteer"
              ? [0, 0, 0, 0, 1]
              : [1, 0, 20, 0, 0, 20];
        await expect(page.locator(".metrics strong")).toHaveText(
          values.map(String),
        );
      }
      await checkSizes(page, actor + "-" + path);
    }
    await go(page, "unknown-page");
    await expect(page.locator("h1")).toHaveText("Page not found");
    await page.setViewportSize({ width: 320, height: 568 });
    await button(page, "Menu").click();
    await expect(page.locator("nav")).toBeVisible();
    await expect(page.locator("nav a").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("nav")).toBeHidden();
    await expect(button(page, "Menu")).toBeFocused();
  }
  console.log("UI dimensions", Array.from(overflows));
  expect(Array.from(overflows)).toEqual([]);
  expect(errors).toEqual([]);
  console.log(
    "L · 51 route/role combinations, 31 permitted pages at 9 sizes and all 23 dashboard counters",
  );

  await go(a, "reports");
  await a.getByLabel("Category").selectOption("Gloves");
  await expect(a.getByText(/Inventory · 0 records/)).toBeVisible();
  await a.getByLabel("Category").selectOption("Blankets");
  for (const name of ["Inventory", "Supply requests", "Deliveries"]) {
    const [file] = await Promise.all([
      a.waitForEvent("download"),
      a.getByRole("link", { name: new RegExp(name + " ·") }).click(),
    ]);
    expect(await file.failure()).toBeNull();
  }
  const changeRequest = async () => {
    await go(s, "requests/" + x.id);
    await button(s, "Cancel request").click();
    await s.getByLabel("Reason").fill("Count changed");
    await button(s, "Preview change").click();
    await save(s, "Confirm change");
  };
  await changeRequest();
  await go(a, "requests/" + x.id);
  await save(a, "Decline");
  expect((await must("requests", x.id)).committed).toBe(20);
  const allocation = (await list("allocations")).find(
    (n) => n.requestId === x.id && n.status === "RESERVED",
  )!;
  await go(a, "allocations/" + allocation.id);
  await button(a, "Release stock").click();
  await a.getByLabel("Reason").fill("Redistribution");
  await save(a, "Save");
  await go(a, "recommendations");
  await save(a, "Reject proposal");
  await save(a, "Reconsider proposal");
  await save(a, "Reserve stock");
  const next = (await list("allocations")).find(
    (n) => n.requestId === x.id && n.status === "RESERVED",
  )!;
  async function newDelivery() {
    await go(a, "allocations/" + next.id);
    await button(a, "Create delivery").click();
    await save(a, "Create delivery", 201);
    return "deliveries/" + (await must("allocations", next.id)).deliveryId;
  }
  const first = await newDelivery();
  await go(v, first);
  await save(v, "Claim delivery");
  await save(v, "Release assignment");
  await go(a, first);
  await save(a, "Cancel delivery");
  const second = await newDelivery();
  await go(v, second);
  await save(v, "Claim delivery");
  await save(v, "Collect supplies");
  const replacement = await user(f, "Volunteer", "otherhelper");
  await go(a, second);
  await button(a, "Transfer custody").click();
  await a.getByLabel("Handoff details").fill("Relief driver present");
  await save(a, "Save");
  expect((await must("deliveries", second.split("/")[1])).volunteerId).toBe(
    replacement.id,
  );
  await go(s, "requests");
  await button(s, "New request").click();
  await button(s, "Add item").click();
  await button(s, "Remove item").last().click();
  await s.getByLabel("Quantity").fill("3");
  await s
    .getByLabel("Required by")
    .fill(new Date(Date.now() + 86400000).toISOString().slice(0, 16));
  await save(s, "Submit request", 201);
  const pending = (await list("requests")).find((n) => n.status === "PENDING")!;
  await go(a, "requests/" + pending.id);
  await save(a, "Reject");
  const extra = (await admin("pickups", donation())).id;
  await go(a, "pickups/" + extra);
  await save(a, "Cancel pickup");
  expect((await must("pickups", extra)).status).toBe("CANCELLED");
  await go(a, "pickups");
  await button(a, "New donation").click();
  const fill = async (name: string, value: string) =>
    a.locator('dialog input[name="' + name + '"]').fill(value);
  await fill("donor", "One submission");
  await fill("area", "Market");
  await fill("city", "Town");
  await fill("address", "12 Example Way");
  await fill("contact", "invalid");
  await fill(
    "pickupAt",
    new Date(Date.now() + 86400000).toISOString().slice(0, 16),
  );
  await fill("0-quantity", "3");
  const [bad] = await Promise.all([
    a.waitForResponse((r) => r.request().method() === "POST"),
    button(a, "Register donation").click(),
  ]);
  expect(bad.status()).toBe(400);
  await expect(a.getByRole("alert")).toContainText("phone number");
  await fill("contact", "one@example.org");
  await a.locator("dialog form").evaluate((form: HTMLFormElement) => {
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect(a.locator("dialog")).toHaveCount(0);
  expect(
    (await list("pickups")).filter((n) => n.donor === "One submission").length,
  ).toBe(1);
  console.log(
    "Release, reconsideration, rejection, handoff, cancellation, exports, 400 validation and double submission passed",
  );

  await go(b, "pickups");
  await b.route("**/api/dashboard", (r) => r.continue({ url: url + "/" }), {
    times: 1,
  });
  await b.reload();
  await expect(b.getByRole("alert")).toContainText("API unavailable");
  await button(b, "Retry").click();
  await expect(b.locator("h1")).toHaveText("Donation pickups");
  await b.route("**/api/dashboard", (r) => r.abort("internetdisconnected"), {
    times: 1,
  });
  await b.reload();
  await expect(b.getByRole("alert")).toBeVisible();
  await button(b, "Retry").click();
  await expect(b.locator("h1")).toHaveText("Donation pickups");
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await b.route(
    "**/api/dashboard",
    async (r) => {
      await gate;
      await r.continue();
    },
    { times: 1 },
  );
  await b.reload({ waitUntil: "domcontentloaded" });
  await expect(b.getByText("Loading workspace…")).toBeVisible();
  resume();
  await expect(b.locator("h1")).toHaveText("Donation pickups");
  const browserSession = (await b.context().cookies()).find(
    (c) => c.name === "blanket_session",
  );
  if (!browserSession) throw Error("Browser session cookie missing");
  const session = await must("sessions", sha(browserSession.value));
  expect(session.userId).toBe(coord2.id);
  const end = new Tx();
  end.put("sessions", { ...session, expires: Date.now() - 100 });
  await end.commit();
  await b.reload();
  await expect(b.locator("h1")).toHaveText("Welcome back");
  expect((await coord2.call("auth/me")).id).toBe(coord2.id);

  await allowRateWindow(300);
  const stranger = f.agent();
  const credentials = { email: "unknown@example.org", password: f.password };
  for (let i = 0; i < 10; i++) await stranger("auth/login", credentials, 401);
  await b.locator("input[name=email]").fill(credentials.email);
  await b.locator("input[name=password]").fill(credentials.password);
  await save(b, "Sign in", 429);
  await expect(b.getByRole("alert")).toContainText("Too many attempts");
  expect(errors).toEqual([]);
  console.log(
    "Slow dashboard, invalid response, interrupted request, retry, session isolation and login throttling passed",
  );
}

import { expect, type Browser } from "@playwright/test";
import {
  user,
  center,
  donation,
  type Scenario,
} from "../backend/tests/scenarios";
import type { Pickup } from "../shared/model";

export async function live(browser: Browser, f: Scenario) {
  const url = "http://127.0.0.1:" + process.env.WEB_PORT;
  const errors: string[] = [];
  const open = async (name: string) => {
    const driver = await user(f, "Volunteer", name);
    const p = await browser.newPage({
      viewport: { width: 320, height: 690 },
      reducedMotion: "reduce",
    });
    p.on("pageerror", (err) => errors.push(err.message));
    const r = await p.request.post(url + "/api/auth/login", {
      headers: { "X-Blanket-Run": "1" },
      data: { email: driver.email, password: driver.password },
    });
    expect(r.ok()).toBeTruthy();
    await p.goto(url + "/volunteer");
    await expect(p.locator(".sync")).toHaveText("Live");
    return { p, driver };
  };
  await f.agent()("updates", undefined, 401);
  const { p, driver } = await open("Pat"),
    { p: other, driver: backup } = await open("Jules");
  const { id } = await f.admin("pickups", donation());
  const path = "pickups/" + id;
  const claim = "Claim pickup";
  const see = { timeout: 4000 };
  const job = other.locator(".job");
  await expect(job).toContainText("20 × Blankets", see);
  await expect(job).not.toContainText("Example Road");
  await p.getByRole("button", { name: claim }).click();
  await expect(job).toHaveCount(0, see);
  await expect(p.getByText("Wait to collect these supplies")).toBeVisible();
  const pickup: Pickup = await driver.call(path);
  expect(pickup.address).toBe(donation().address);
  await backup.call(path + "/request-point", { version: pickup.version }, 403);
  await p.getByRole("button", { name: "Notify coordinator" }).click();
  await expect(p.getByText(/Coordinator notified/)).toBeVisible();
  await driver.call(path + "/request-point", { version: pickup.version }, 409);
  const notices = await f.admin("notifications");
  expect(
    notices.items.filter((n: { message: string }) =>
      n.message.includes("Pickup blocked"),
    ),
  ).toHaveLength(1);
  await f.admin("collection-points", center);
  await expect(
    p.getByRole("button", { name: "Record collection" }),
  ).toBeVisible(see);
  await driver.call(path + "/release", {});
  await expect(job).toHaveCount(1, see);
  await expect(p.locator(".job")).not.toContainText("Example Road");
  await expect(p.getByRole("button", { name: claim })).toBeVisible(see);
  for (let i = 0; i < 6; i++)
    await f.admin("pickups", { ...donation(), area: "Other Zone" });
  await expect(other.getByRole("button", { name: /Show more/ })).toBeVisible(
    see,
  );
  await other.getByRole("button", { name: /Show more/ }).click();
  await expect(job).toHaveCount(7);
  await expect(other.getByLabel("Area", { exact: true })).toBeHidden();
  await other.getByRole("button", { name: "Filters" }).click();
  await other.getByLabel("Area", { exact: true }).fill("WESTSIDE");
  await expect(job).toHaveCount(1);
  await other.getByRole("button", { name: "Clear filters" }).click();
  await expect(job).toHaveCount(7);
  expect(
    await other.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    await job.first().evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
  const member = await f.admin("users/" + backup.id);
  await f.admin("users/" + backup.id, {
    active: false,
    version: member.version,
  });
  await expect(other).toHaveURL(/login/, see);
  await expect(other.locator(".job")).toHaveCount(0);
  expect(errors).toEqual([]);
  console.log(
    "Live claims, private addresses, blocked pickups, receiving point activation, release, pagination and reduced motion passed",
  );
}

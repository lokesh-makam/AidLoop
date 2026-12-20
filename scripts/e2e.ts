import { fixture } from "../backend/tests/fixture";
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { existsSync } from "node:fs";
import { workflow } from "../e2e/workflow";
const mode = process.argv[2];
process.env.WEB_PORT =
  mode === "live"
    ? "15179"
    : mode === "public"
      ? "15178"
      : mode === "review"
        ? "15177"
        : mode === "scale"
          ? "15174"
          : mode === "ui"
            ? "15175"
            : "15173";
const f = await fixture();
try {
  process.env.PORT = new URL(f.url).port;
  const server = await createServer({
    root: "frontend",
    configFile: "frontend/vite.config.ts",
  });
  await server.listen();
  try {
    const browser = await chromium.launch({
      channel: existsSync("/Applications/Google Chrome.app")
        ? "chrome"
        : undefined,
    });
    try {
      if (mode === "live") await (await import("../e2e/live")).live(browser, f);
      else if (mode === "public")
        await (await import("../e2e/public")).publicJourney(browser, f);
      else if (mode === "scale")
        await (await import("../e2e/scale")).scale(browser, f);
      else if (mode === "review")
        await (await import("../e2e/review")).review(browser, f);
      else if (mode === "ui") await (await import("../e2e/ui")).ui(browser, f);
      else await workflow(browser, f.password);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
} finally {
  await f.close();
}

import { fixture } from "../backend/tests/fixture";
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { existsSync } from "node:fs";
import { workflow } from "../e2e/workflow";
process.env.WEB_PORT = "15173";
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
      await workflow(browser, f.password);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
} finally {
  await f.close();
}

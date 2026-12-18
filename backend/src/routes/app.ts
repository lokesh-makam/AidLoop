import { mountOrganisation } from "../services/organisation";
import { reports } from "./reports";
import { get } from "../repositories/store";
import { mountRead } from "./read";
import { mountOperations } from "./operations";
import { mountAuth } from "../auth/http";
import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import { z } from "zod";
import { describe } from "../database/db";
import { Problem } from "../errors";
export const app = express();
app.enable("case sensitive routing");
app.use(helmet(), express.json({ limit: "96kb" }));
app.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.get("/api/health", async (_req, res) => {
  if (_req.headers.cookie?.includes("blanket_session=demo.")) {
    res.json({ ready: true, setup: false });
    return;
  }
  try {
    const ready = (await describe()).Table?.TableStatus === "ACTIVE";
    res
      .status(ready ? 200 : 503)
      .json({ ready, setup: !(await get("meta", "coordinator")) });
  } catch (e) {
    console.error(
      "Database health check:",
      e instanceof Error ? e.name : "error",
    );
    res
      .status(503)
      .json({ error: "Database unavailable. Check DynamoDB and run db:init." });
  }
});
export const errors: ErrorRequestHandler = (e, _req, res, _next) => {
  if (res.headersSent) return _next(e);
  if (e instanceof Problem) res.status(e.status).json({ error: e.message });
  else if (e instanceof z.ZodError)
    res.status(400).json({
      error: e.issues
        .map((i) => {
          const names: Record<string, string> = {
            contact: "Phone or email",
            address: "Full address",
            item: "Item",
            items: "Item",
            pickupAt: "Preferred pickup",
            due: "Required by",
            lines: "Supply",
            pointId: "Receiving point",
            shelterId: "Shelter",
            area: "Area or locality",
          };
          const field = i.path
            .map((p) =>
              typeof p === "number"
                ? String(p + 1)
                : (names[String(p)] ?? String(p)),
            )
            .join(" ");
          return (field ? field + " · " : "") + i.message;
        })
        .join(", "),
    });
  else if (e.status === 400 || e.status === 413)
    res.status(e.status).json({ error: "Invalid or oversized JSON body." });
  else {
    console.error("Request failed", e.name, e.code, e.$metadata?.requestId);
    res.status(500).json({
      error: "Request failed. Check database connectivity and retry.",
    });
  }
};
mountAuth(app);
mountOrganisation(app);
mountOperations(app);
reports(app);
mountRead(app);
app.use((_req, res) => {
  res.status(404).json({ error: "Unknown endpoint." });
});

import type { Express } from "express";
import { z } from "zod";
import { cloud } from "../config";
import { list, must, onUpdates } from "../repositories/store";
import { tracking, legacy } from "../services/batches";

import { role } from "../auth/http";
import { allowed, check } from "../errors";
import { audiences, resource, snapshot, view } from "../services/views";
export function mountRead(app: Express) {
  app.get("/api/batches/:id", async (req, res) => {
    role(req, "Coordinator");
    const s = await must("inventory", req.params.id);
    res.json((s.ledger ?? legacy(s)).lots);
  });
  app.get("/api/offers/:id/tracking", async (req, res) => {
    role(req, "Donor", "Coordinator");
    const o = await must("offers", req.params.id);
    allowed(req.member.role === "Coordinator" || o.donorId === req.member.id);
    res.json(await tracking(o));
  });
  app.get("/api/campaigns", async (req, res) => {
    role(req, "Coordinator");
    res.json(await list("campaigns"));
  });
  app.get("/api/offers{/:id}", async (req, res) => {
    role(req, "Coordinator", "Donor");
    const admin = req.member.role === "Coordinator";
    if (req.params.id) {
      const o = await must("offers", req.params.id);
      allowed(admin || o.donorId === req.member.id);
      res.json(o);
      return;
    }
    const offers = admin
      ? await list("offers")
      : (await list("offers", "owner", req.member.id)).filter(
          (o) => o.donorId === req.member.id,
        );
    res.json(offers.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  });
  app.get("/api/dashboard", async (req, res) => {
    res.json({ ...(await snapshot(req.member)), liveUpdates: !cloud });
  });
  if (!cloud)
    app.get("/api/updates", (req, res) => {
      res.set({
        "Content-Type": "text/event-stream",
        "X-Accel-Buffering": "no",
      });
      res.write("retry: 1500\n: connected\n\n");
      const unsubscribe = onUpdates(audiences(req.member), () => {
        if (!res.destroyed && !res.writableEnded)
          res.write("data: refresh\n\n");
      });
      // Reconnect through the session and approval checks at least every minute.
      const expiry = setTimeout(() => res.end(), 60000);
      res.on("close", () => {
        clearTimeout(expiry);
        unsubscribe();
      });
    });
  app.get("/api/deliveries/:id/timeline", async (req, res) => {
    const d = (await view(req.member, "deliveries")).find(
      (r) => r.id === req.params.id,
    );
    check(d, "Record not found.", 404);
    const stages: Record<string, string> = {
      "Delivery scheduled": "Created",
      "Delivery assigned": "Claimed",
      "Supplies collected": "Collected",
      "Out for delivery": "Dispatched",
      "Confirm the received quantity": "Awaiting confirmation",
      "Assignment expired": "Claim expired",
      "Assignment released": "Released",
      "Delivery cancelled": "Cancelled",
    };
    const entries = (await list("audit", "groupKey", d.id)).flatMap((e) => {
      if (e.resource !== "deliveries") return [];
      let label = stages[e.action];
      if (e.action.startsWith("Confirmed ")) {
        const [, received, total] =
          e.action.match(/^Confirmed (\d+) of (\d+)/) ?? [];
        label = received && received === total ? "Delivered" : e.action;
      }
      if (e.action.startsWith("Custody transferred"))
        label = "Custody transferred";
      if (e.action.startsWith("Delivery cancelled")) label = "Cancelled";
      if (e.action.startsWith("Discrepancy ·")) label = "Discrepancy reviewed";
      return label ? [{ label, at: e.createdAt }] : [];
    });
    if (!entries.some((e) => e.label === "Created"))
      entries.unshift({ label: "Created", at: d.createdAt });
    res.json({ entries });
  });
  app.get("/api/:resource{/:id}", async (req, res) => {
    const k = resource(req.params.resource);
    const { owner, group } = z
      .object({
        owner: z.string().min(1).max(160).optional(),
        group: z.string().min(1).max(160).optional(),
      })
      .parse(req.query);
    if (
      req.params.id &&
      req.member.role === "Coordinator" &&
      (k === "movements" || k === "audit")
    ) {
      res.json(await must(k, req.params.id));
      return;
    }
    const indexed =
      req.member.role === "Coordinator" &&
      k !== "users" &&
      k !== "notifications" &&
      !req.params.id;
    const data =
      indexed && (owner || group)
        ? await list(k, owner ? "owner" : "groupKey", owner || group)
        : await view(req.member, k);
    if (req.params.id) {
      const record = data.find((r) => r.id === req.params.id);
      check(record, "Record not found.", 404);
      res.json(record);
      return;
    }
    const { page, limit, q, status, sort } = z
      .object({
        page: z.coerce.number().int().positive().default(1),
        limit: z.coerce.number().int().min(1).max(100).default(25),
        q: z.string().max(160).default(""),
        status: z.string().max(160).default(""),
        sort: z.enum(["Newest", "Earliest", "Name"]).default("Newest"),
      })
      .parse(req.query);
    const isHistory = k === "movements" || k === "audit";
    const historyStatus = (r: (typeof data)[number]) =>
      "resource" in r ? r.resource : "destination" in r ? r.destination : "";
    const title = (r: (typeof data)[number]) =>
      "action" in r
        ? r.action
        : "destination" in r
          ? [r.supply || r.category, r.size, r.quantity].join(" ")
          : "";
    const statuses = isHistory
      ? [...new Set(data.map(historyStatus))]
      : undefined;
    const filtered = data
      .filter((r) => !isHistory || !status || historyStatus(r) === status)
      .filter(
        (r) => !q || JSON.stringify(r).toLowerCase().includes(q.toLowerCase()),
      )
      .sort((a, b) =>
        sort === "Name"
          ? title(a).localeCompare(title(b))
          : (sort === "Earliest" ? 1 : -1) *
            (a.createdAt.localeCompare(b.createdAt) ||
              a.id.localeCompare(b.id)),
      );
    res.json({
      items: filtered.slice((page - 1) * limit, page * limit),
      total: filtered.length,
      statuses,
    });
  });
}

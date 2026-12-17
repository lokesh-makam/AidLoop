import type { Express } from "express";
import { z } from "zod";
import { list } from "../repositories/store";
import { check } from "../errors";
import { resource, snapshot, view } from "../services/views";
export function mountRead(app: Express) {
  app.get("/api/dashboard", async (req, res) => {
    res.json(await snapshot(req.member));
  });
  app.get("/api/:resource{/:id}", async (req, res) => {
    const k = resource(req.params.resource);
    const { owner, group } = z
      .object({
        owner: z.string().min(1).max(160).optional(),
        group: z.string().min(1).max(160).optional(),
      })
      .parse(req.query);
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
    const { page, limit, q } = z
      .object({
        page: z.coerce.number().int().positive().default(1),
        limit: z.coerce.number().int().min(1).max(100).default(25),
        q: z.string().max(100).default(""),
      })
      .parse(req.query);
    const filtered = data
      .filter(
        (r) => !q || JSON.stringify(r).toLowerCase().includes(q.toLowerCase()),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({
      items: filtered.slice((page - 1) * limit, page * limit),
      total: filtered.length,
    });
  });
}

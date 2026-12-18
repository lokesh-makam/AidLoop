import type { Express } from "express";
import { organisation, approved } from "../../../shared/model";
import { get, project, row } from "../repositories/store";
import { role, transaction, replay } from "../auth/http";
import { Operation, requireVersion } from "./operations";
export const settings = () => get("organisation", "profile");
export async function publicProfile() {
  const [profile, points, users, stock, deliveries] = await Promise.all([
    settings(),
    project("collection-points", [
      "id",
      "name",
      "active",
      "publicDrop",
      "city",
      "address",
      "postalCode",
      "hours",
    ]),
    project("users", ["role", "active", "approval"]),
    project("inventory", ["delivered"]),
    project("deliveries", ["status"]),
  ]);
  const warehouses = points
    .filter((p) => p.active && p.publicDrop)
    .map(({ id, name, city, address, postalCode, hours }) => ({
      id,
      name,
      city,
      address,
      postalCode,
      hours,
    }));
  const impact = {
    volunteers: users.filter(
      (m) => m.active && approved(m) && m.role === "Volunteer",
    ).length,
    delivered: stock.reduce((n, s) => n + s.delivered, 0),
    completed: deliveries.filter((d) => d.status === "DELIVERED").length,
  };
  return {
    profile: profile ? organisation.parse(profile) : null,
    warehouses,
    impact,
  };
}
export function mountOrganisation(app: Express) {
  app.get("/api/organisation", async (req, res) => {
    role(req, "Coordinator");
    res.json({ profile: (await settings()) ?? null });
  });
  app.route("/api/organisation").all(async (req, res, next) => {
    if (!["PATCH", "POST"].includes(req.method)) return next();
    role(req, "Coordinator");
    if (await replay(req, res)) return;
    const org = (await settings()) ?? row("profile");
    requireVersion(org, req.body);
    const tx = transaction(req);
    tx.put("organisation", { ...org, ...organisation.parse(req.body) });
    new Operation(tx, req.member).event(
      "users",
      req.member,
      "Organisation settings saved",
    );
    await tx.commit();
    res.json({ ok: true });
  });
}

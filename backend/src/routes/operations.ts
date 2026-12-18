import { offers, campaigns } from "../services/offers";
import { deliveries, resolve } from "../services/deliveries";
import { mark } from "../services/views";
import type { Express } from "express";
import { transaction, role, replay } from "../auth/http";
import { Problem } from "../errors";
import { directory, pickups, inventory } from "../services/collection";
import { Operation, revision } from "../services/operations";
import {
  allocations,
  requests,
  preview,
  parseChange,
} from "../services/requests";
import { recommendations } from "../services/planner";
import { must } from "../repositories/store";
import { allowed } from "../errors";
export function mountOperations(app: Express) {
  app.get("/api/allocations/recommend", async (req, res) => {
    role(req, "Coordinator");
    res.json(await recommendations((await revision()).number));
  });
  app.post("/api/requests/:id/preview", async (req, res) => {
    role(req, "Shelter", "Coordinator");
    const r = await must("requests", req.params.id);
    allowed(
      req.member.role === "Coordinator" || req.member.shelterId === r.shelterId,
    );
    const { release, quantity, affected, approval, additionalShortage } =
      await preview(r, parseChange(r, req.body).quantity);
    res.json({
      release,
      quantity,
      affected,
      approval,
      additionalShortage,
      deliveries: affected.filter((a) => a.deliveryId).length,
      version: r.version,
    });
  });
  app.route("/api/:resource{/:id}{/:action}").all(async (req, res, next) => {
    if (
      req.method !== "POST" &&
      !(
        req.method === "PATCH" &&
        req.params.resource === "campaigns" &&
        req.params.id &&
        !req.params.action
      )
    )
      return next();
    const { resource, id, action } = req.params;
    if (resource !== "notifications" && resource !== "offers")
      role(req, "Coordinator", "Volunteer", "Shelter");
    if (
      action &&
      ["users", "shelters", "collection-points", "notifications"].includes(
        resource,
      )
    )
      throw new Problem(404, "Unknown endpoint.");
    if (
      !id &&
      ["inventory", "allocations", "notifications", "discrepancies"].includes(
        resource,
      )
    )
      throw new Problem(400, "Missing record identifier.");
    if (id && id.length > 160) throw new Problem(400, "Invalid identifier.");
    if (await replay(req, res)) return;
    const op = new Operation(transaction(req), req.member);
    let result: unknown;
    switch (resource) {
      case "offers":
        result = await offers(op, id, action, req.body);
        break;
      case "campaigns":
        result = await campaigns(op, id, action, req.body);
        break;
      case "receipts":
        role(req, "Coordinator");
        if (!id) throw new Problem(400, "Missing receipt.");
        result = await pickups(op, id, action, req.body, true);
        break;
      case "deliveries":
        result = await deliveries(op, id, action, req.body);
        break;
      case "discrepancies":
        if (action !== "resolve")
          throw new Problem(404, "Unknown discrepancy action.");
        result = await resolve(op, id!, req.body);
        break;
      case "notifications":
        result = await mark(op.tx, req.member, id!);
        break;
      case "users":
      case "collection-points":
      case "shelters":
        result = await directory(op, resource, id, req.body);
        break;
      case "pickups":
        result = await pickups(op, id, action, req.body);
        break;
      case "requests":
        result = await requests(op, id, action, req.body);
        break;
      case "inventory":
        result = await inventory(op, id!, action!, req.body);
        break;
      case "allocations":
        result = await allocations(op, id!, action!, req.body);
        break;
      default:
        throw new Problem(404, "Unknown endpoint.");
    }
    if (resource === "offers" && typeof result === "string")
      op.tx.result(result);
    try {
      await op.tx.commit();
    } catch (e) {
      if (e instanceof Problem && e.status === 409 && (await replay(req, res)))
        return;
      throw e;
    }
    res
      .status(id ? 200 : 201)
      .json(typeof result === "string" ? { id: result } : result);
  });
}

import type { Express } from "express";
import { list } from "../repositories/store";
import { role } from "../auth/http";
import { z } from "zod";
import {
  bins,
  categories,
  unallocated,
  outstanding,
  pendingDemand,
} from "../../../shared/model";
function cell(value: unknown) {
  const str = String(value ?? "");
  return (
    '"' +
    (/^[\s]*[=+@-]|^[\t\r\n]/.test(str) ? "'" : "") +
    str.replaceAll('"', '""') +
    '"'
  );
}
export function reports(app: Express) {
  app.get("/api/reports/:name", async (req, res) => {
    role(req, "Coordinator");
    const key = z
      .enum(["inventory", "requests", "deliveries"])
      .parse(req.params.name);
    const category = z.enum(categories).optional().parse(req.query.category);
    const fields = [
      "id",
      "category",
      "supply",
      "size",
      ...(key === "inventory"
        ? ["pointId", ...bins]
        : key === "requests"
          ? [
              "shelterId",
              "quantity",
              "priority",
              "due",
              "committed",
              "delivered",
              "pendingApproval",
              "outstanding",
              "unallocated",
              "status",
            ]
          : [
              "shelterId",
              "pointId",
              "quantity",
              "received",
              "volunteerId",
              "requestId",
              "allocationId",
              "status",
              "due",
            ]),
      "createdAt",
      "updatedAt",
    ];
    const data = (await list(key))
      .filter((r) => !category || r.category === category)
      .map((r): Record<string, unknown> =>
        "committed" in r
          ? {
              ...r,
              outstanding: outstanding(r),
              pendingApproval: pendingDemand(r),
              unallocated: unallocated(r),
            }
          : r,
      );
    res
      .attachment("Sahaay-" + key + ".csv")
      .type("text/csv")
      .send(
        [
          fields.join(","),
          ...data.map((r) => fields.map((k) => cell(r[k])).join(",")),
        ].join("\r\n"),
      );
  });
}

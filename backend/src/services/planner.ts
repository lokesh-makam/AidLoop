import {
  activeNeed,
  reservationLimit,
  reducing,
  type Allocation,
  priorities,
  unallocated,
  type Need,
  type Place,
  type Stock,
  type Proposal,
} from "../../../shared/model";
import { sha, list } from "../repositories/store";
import { check } from "../errors";
type Coordinates = Pick<Place, "latitude" | "longitude">;
export function distance(a: Coordinates, b: Coordinates) {
  if (
    a.latitude == null ||
    a.longitude == null ||
    b.latitude == null ||
    b.longitude == null
  )
    return undefined;
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) *
      Math.cos(b.latitude * rad) *
      Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function plan(
  needs: Need[],
  inventory: Stock[],
  points: Place[],
  shelters: Place[],
  revision: number,
  allocations: Allocation[] = [],
): Proposal[] {
  const ranked = rank(
    needs,
    inventory,
    points,
    shelters,
    revision,
    allocations,
  );
  addSplits(ranked, inventory, points, shelters, revision, allocations);
  return ranked;
}

function rank(
  needs: Need[],
  inventory: Stock[],
  points: Place[],
  shelters: Place[],
  revision: number,
  allocations: Allocation[],
) {
  const stock = inventory.map((s) => ({ ...s }));
  const queue = needs
    .filter(
      (n) =>
        activeNeed(n) &&
        !reducing(n) &&
        unallocated(n) > 0 &&
        shelters.some((s) => s.id === n.shelterId && s.active),
    )
    .sort(
      (a, b) =>
        priorities.indexOf(a.priority) - priorities.indexOf(b.priority) ||
        Date.parse(a.due) - Date.parse(b.due) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
  return queue.map((need): Proposal => {
    const destination = shelters.find((s) => s.id === need.shelterId)!;
    const candidates = stock.flatMap((s) => {
      const point = points.find((p) => p.id === s.pointId && p.active);
      if (
        !point ||
        !s.available ||
        s.category !== need.category ||
        s.size !== need.size ||
        s.supply !== need.supply
      )
        return [];
      return [{ s, km: distance(point, destination) }];
    });
    const proximity = candidates.every((c) => c.km != null);
    candidates.sort(
      (a, b) =>
        (proximity ? a.km! - b.km! : 0) ||
        b.s.available - a.s.available ||
        a.s.id.localeCompare(b.s.id),
    );
    const slots = Math.max(
      0,
      reservationLimit -
        allocations.filter(
          (a) => a.requestId === need.id && a.status === "RESERVED",
        ).length,
    );
    const declined = !!need.declined;
    let remaining = unallocated(need);
    const shortage = Math.max(
      0,
      remaining - candidates.reduce((sum, c) => sum + c.s.available, 0),
    );
    const eligible = candidates.map(({ s, km }) => ({
      pointId: s.pointId,
      available: s.available,
      km,
    }));
    const sources: Proposal["sources"] = [];
    for (const { s, km } of candidates) {
      if (!remaining || sources.length === slots || declined) break;
      const quantity = Math.min(remaining, s.available);
      const reason =
        (proximity
          ? (sources.length
              ? "Next closest eligible warehouse · "
              : "Closest eligible warehouse · ") +
            km!.toFixed(1) +
            " km straight-line"
          : "Missing coordinates · highest available stock") +
        " · " +
        s.available +
        " available";
      sources.push({ stockId: s.id, pointId: s.pointId, quantity, reason });
      s.available -= quantity;
      remaining -= quantity;
    }
    const deferred = declined ? 0 : remaining - shortage;
    const token = sha(
      JSON.stringify([
        revision,
        need.id,
        need.version,
        sources,
        shortage,
        deferred,
        slots,
        declined,
      ]),
    );
    return {
      need,
      eligible,
      sources,
      shortage,
      deferred,
      slots,
      token,
      declined,
    };
  });
}
export async function recommendations(rev: number, pending?: Need) {
  const data = await Promise.all([
    list("requests"),
    list("inventory"),
    list("collection-points"),
    list("shelters"),
    list("allocations"),
  ]);
  if (pending)
    data[0] = data[0].map((r) => (r.id === pending.id ? pending : r));
  return plan(data[0], data[1], data[2], data[3], rev, data[4]);
}
export function match(proposals: Proposal[], token: string) {
  const proposal = proposals.find((p) => p.token === token);
  check(
    proposal && !proposal.declined && proposal.sources.length,
    "Proposal expired. Generate a new recommendation.",
  );
  return proposal;
}

// Only the highest outstanding priority for an exact item may share its stock.
// Eight source lines keep guards, movement, audit and notification writes within
// a single transaction even when every line has its own request and warehouse.
const splitLimit = 8;
function addSplits(
  ranked: Proposal[],
  inventory: Stock[],
  points: Place[],
  shelters: Place[],
  revision: number,
  allocations: Allocation[],
) {
  const groups = new Map<string, Proposal[]>();
  for (const p of ranked) {
    if (p.declined) continue;
    const r = p.need;
    const key = JSON.stringify([r.category, r.size, r.supply]);
    const group = groups.get(key);
    if (!group) groups.set(key, [p]);
    else if (group[0].need.priority === r.priority) group.push(p);
  }
  for (const group of groups.values()) {
    if (
      group.length < 2 ||
      group.length > splitLimit ||
      group.some((p) => p.deferred)
    )
      continue;
    const available = group[0].eligible!.reduce((n, s) => n + s.available, 0);
    const total = group.reduce((n, p) => n + unallocated(p.need), 0);
    if (!available || available >= total) continue;

    // Apportion by shelter before filling its requests in deadline order.
    // Largest remainder preserves whole units. Stable ties follow the ranked queue.
    const gaps = new Map<string, number>();
    for (const { need: r } of group)
      gaps.set(r.shelterId, (gaps.get(r.shelterId) ?? 0) + unallocated(r));
    if (gaps.size < 2) continue;
    const shares = [...gaps]
      .map(([id, gap]) => ({
        id,
        units: Math.floor((available * gap) / total),
        remainder: (available * gap) % total,
      }))
      .sort((a, b) => b.remainder - a.remainder);
    const extra = available - shares.reduce((n, s) => n + s.units, 0);
    const left = new Map(
      shares.map((s, i) => [s.id, s.units + Number(i < extra)]),
    );
    const capped = group.map(({ need: r }) => {
      const quota = left.get(r.shelterId)!;
      const units = Math.min(quota, unallocated(r));
      left.set(r.shelterId, quota - units);
      return { ...r, quantity: r.committed + r.delivered + units };
    });
    const split = rank(
      capped,
      inventory,
      points,
      shelters,
      revision,
      allocations,
    );
    if (
      split.some((p) => p.deferred || p.shortage) ||
      split.reduce((n, p) => n + p.sources.length, 0) > splitLimit
    )
      continue;
    const lines = group.map((p) => ({
      requestId: p.need.id,
      sources: split.find((s) => s.need.id === p.need.id)?.sources ?? [],
    }));
    const units = (p: Pick<Proposal, "sources">) =>
      p.sources.reduce((n, s) => n + s.quantity, 0);
    if (lines.every((l, i) => units(l) === units(group[i]))) continue;
    group[0].split = {
      lines,
      token: sha(JSON.stringify(["split", group.map((p) => p.token), lines])),
    };
  }
}

import { Link } from "react-router-dom";
import { Scale, ArrowRight, CheckCircle2 } from "lucide-react";
import {
  label,
  ref,
  unallocated,
  type Need,
  type Proposal,
  type SplitPlan,
  type ReservationSource,
} from "../../shared/model";
import { useApp } from "./api";
import { date } from "./format";
import { Form } from "./Forms";

function Bar({ amount, total }: { amount: number; total: number }) {
  return (
    <div className="supply-track" aria-hidden="true">
      <div style={{ width: (total ? (100 * amount) / total : 0) + "%" }} />
    </div>
  );
}

export function Coverage({
  needs,
  plans,
}: {
  needs: Need[];
  plans: Proposal[];
}) {
  const { user, data } = useApp();
  if (!needs.length) return null;
  const total = needs.reduce((n, r) => n + r.quantity, 0);
  const received = needs.reduce((n, r) => n + r.delivered, 0);
  const committed = needs.reduce((n, r) => n + r.committed, 0);
  const gap = total - received - committed;
  const coord = user.role === "Coordinator";
  const first = plans.find((p) => p.split);
  const ready = plans.reduce((n, p) => n + units(p.sources), 0);
  const unattended = data.allocations.filter(
    (a) => a.status === "RESERVED" && !a.deliveryId,
  ).length;
  return (
    <section className="coverage">
      <div>
        <div className="kicker">Active shelter requests</div>
        <h2>
          {received + committed} of {total} units covered
        </h2>
        <div className="coverage-bar" aria-hidden="true">
          <i style={{ width: (100 * received) / total + "%" }} />
          <i style={{ width: (100 * committed) / total + "%" }} />
        </div>
        <div className="actions">
          <span>{received} received</span>
          <span>{committed} committed</span>
          <span>{gap} unallocated</span>
        </div>
      </div>
      <div className="coverage-action">
        {coord && first ? (
          <>
            <b>
              <Scale /> {label(first.need)} · {first.need.priority} priority
            </b>
            <p>
              Stock falls short of demand. Compare what each shelter would
              receive under two plans.
            </p>
            <Link to="/recommendations">
              Compare allocations <ArrowRight />
            </Link>
          </>
        ) : coord && ready ? (
          <>
            <b>{ready} units ready to reserve</b>
            <p>
              Review the quantities and collection points before assigning
              stock.
            </p>
            <Link to="/recommendations">
              Review reservations <ArrowRight />
            </Link>
          </>
        ) : coord && unattended ? (
          <>
            <b>Arrange transport</b>
            <p>{unattended} reservations still need a delivery.</p>
            <Link to="/recommendations">
              Schedule deliveries <ArrowRight />
            </Link>
          </>
        ) : (
          <>
            <b>
              {gap ? "Waiting for supplies" : "All active needs are covered"}
            </b>
            <p>
              {gap
                ? "Only inspected stock can be reserved."
                : "The shelter confirms the final count on arrival."}
            </p>
            <Link
              to={
                gap ? (coord ? "/recommendations" : "/requests") : "/deliveries"
              }
            >
              {gap
                ? coord
                  ? "Check stock gaps"
                  : "Review requests"
                : "Track deliveries"}{" "}
              <ArrowRight />
            </Link>
          </>
        )}
      </div>
    </section>
  );
}
const units = (sources: ReservationSource[]) =>
  sources.reduce((n, s) => n + s.quantity, 0);

export function CompareSplit({
  split,
  plans,
}: {
  split: SplitPlan;
  plans: Proposal[];
}) {
  const { data, open, busy } = useApp();
  const rows = split.lines.map((line) => {
    const p = plans.find((p) => p.need.id === line.requestId)!;
    const r = p.need;
    return {
      r,
      name:
        data.shelters.find((s) => s.id === r.shelterId)?.name ??
        ref(r.shelterId),
      gap: unallocated(r),
      normal: units(p.sources),
      shared: units(line.sources),
      from: line.sources
        .map(
          (s) =>
            s.quantity +
            " from " +
            (data["collection-points"].find((w) => w.id === s.pointId)?.name ??
              ref(s.pointId)),
        )
        .join(", "),
    };
  });
  const item = rows[0].r;
  const quantity = rows.reduce((n, v) => n + v.shared, 0);
  const total = rows.reduce((n, v) => n + v.gap, 0);
  const reach = (field: "normal" | "shared") =>
    new Set(rows.filter((v) => v[field]).map((v) => v.r.shelterId)).size;
  const review = () =>
    open(
      "Review proportional split",
      <Form
        path={"allocations/" + item.id + "/share"}
        submit="Confirm split"
        build={() => ({ token: split.token })}
      >
        <p>
          Reserve {quantity} units of {label(item)} together. {total - quantity}{" "}
          units will still be needed.
        </p>
        {rows.map((v) => (
          <div key={v.r.id}>
            <b>
              {v.name} · {v.shared} of {v.gap}
            </b>
            <small>
              {v.from || "No stock assigned"} · {ref(v.r.id)}
            </small>
          </div>
        ))}
        <p>
          Existing reservations stay in place. Schedule each delivery after
          saving.
        </p>
      </Form>,
    );
  return (
    <section
      className="panel comparison"
      aria-label={"Compare allocations for " + label(item)}
    >
      <div className="between">
        <div className="kicker">
          <Scale /> Compare allocations
        </div>
        <span className={"status " + item.priority}>{item.priority}</span>
      </div>
      <h2>
        {label(item)} · {quantity} available for {total} needed
      </h2>
      <p>
        Deadline order reaches {reach("normal")}{" "}
        {reach("normal") === 1 ? "shelter" : "shelters"}. A proportional split
        reaches {reach("shared")}{" "}
        {reach("shared") === 1 ? "shelter" : "shelters"}.
      </p>
      <div className="plan-table">
        {rows.map((v) => (
          <div className="plan-row" key={v.r.id}>
            <div>
              <Link to={"/requests/" + v.r.id}>
                {v.name} · {v.gap} needed
              </Link>
              <small>Due {date(v.r.due)}</small>
            </div>
            <div>
              <div className="between">
                Deadline first <b>{v.normal}</b>
              </div>
              <Bar amount={v.normal} total={v.gap} />
            </div>
            <div>
              <div className="between">
                Proportional <b>{v.shared}</b>
              </div>
              <Bar amount={v.shared} total={v.gap} />
            </div>
          </div>
        ))}
      </div>
      <div className="between">
        <details>
          <summary>How the split works</summary>
          <p>
            Each shelter gets a share based on its unallocated units at this
            priority. Whole units left after rounding go to the largest
            fractional shares first. Earlier requests break ties and are filled
            first within each shelter.
          </p>
        </details>
        <button className="primary" disabled={busy} onClick={review}>
          Review split <ArrowRight />
        </button>
      </div>
    </section>
  );
}

export function BatchProgress({
  delivered,
  total,
  pending,
  active,
}: {
  delivered: number;
  total: number;
  pending: number;
  active: number;
}) {
  return (
    <div className="batch-progress">
      <div className="between">
        <b>
          <CheckCircle2 /> {delivered} of {total} inspected units verified
          delivered
        </b>
        <span>
          {pending
            ? "Checking partial receipt"
            : delivered === total
              ? "Delivery complete"
              : active
                ? "In progress"
                : "No units remaining"}
        </span>
      </div>
      <Bar amount={delivered} total={total} />
    </div>
  );
}

import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  SlidersHorizontal,
  Clock3,
  PackageOpen,
  Truck,
  ArrowUpRight,
  MapPin,
} from "lucide-react";
import { ref, finished, type Delivery, type Pickup } from "../../shared/model";
import { useApp } from "./api";
import { TaskActions } from "./Actions";
import { date, item, words } from "./format";

type Task = Pickup | Delivery;
function guidance(t: Task) {
  switch (t.status) {
    case "OPEN":
      return "Claim to see the full address.";
    case "CLAIMED":
      return "items" in t
        ? "Check the pickup address and count items on collection."
        : "Check the batch labels at the collection point.";
    case "COLLECTED":
      return "items" in t
        ? "Hand the supplies to the inspection team."
        : "Mark the delivery as dispatched when you set out.";
    case "OUT_FOR_DELIVERY":
      return "Ask the shelter to count the supplies on arrival.";
    case "AWAITING_CONFIRMATION":
      return "Enter the code from the shelter after the count.";
    case "DISCREPANCY_PENDING":
      return "The coordinator is reviewing a difference in the count.";
    case "INSPECTION_PENDING":
      return "Waiting for the coordinator to inspect the supplies.";
    default:
      return words(t.status);
  }
}

function localDay(iso: string) {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
function TaskTime({
  t,
  deadline,
  now,
}: {
  t: Task;
  deadline: string;
  now: number;
}) {
  if (finished(t)) return null;
  if (
    t.status === "INSPECTION_PENDING" ||
    t.status === "DISCREPANCY_PENDING" ||
    t.status === "AWAITING_CONFIRMATION"
  )
    return (
      <span className="task-time">
        {t.status === "INSPECTION_PENDING"
          ? "Awaiting inspection"
          : t.status === "DISCREPANCY_PENDING"
            ? "Under review"
            : "Awaiting code"}
      </span>
    );
  const expiring = t.status === "CLAIMED" && t.expires;
  const ms = (expiring || Date.parse(deadline)) - now;
  const min = Math.ceil(ms / 60000);
  const text = expiring
    ? min <= 0
      ? "Claim expired"
      : min + " min left to collect"
    : ms < 0
      ? "Overdue"
      : min <= 60
        ? "Due within an hour"
        : min <= 1440
          ? "Due within 24h"
          : t.status === "OPEN"
            ? "Available"
            : words(t.status);
  return (
    <span className={"task-time" + (min <= 60 ? " urgent" : "")}>
      <Clock3 />
      {text}
    </span>
  );
}

type Assignment = {
  t: Task;
  area: string;
  deadline: string;
  group: string;
  kind: string;
};
function Group({
  title,
  rows,
  now,
}: {
  title: string;
  rows: Assignment[];
  now: number;
}) {
  const [limit, setLimit] = useState(6);
  return (
    <section className="stack work-group">
      <h2>
        {title} <small>{rows.length}</small>
      </h2>
      {!rows.length && <p>No matching assignments.</p>}
      <div className="job-grid">
        {rows.slice(0, limit).map(({ t, area, deadline, kind }) => {
          const pickup = "items" in t;
          const Icon = pickup ? PackageOpen : Truck;
          return (
            <article key={t.id} className="panel job stack">
              <div className="between">
                <b className="kicker">
                  <Icon />
                  {kind} · {ref(t.id)}
                </b>
                <TaskTime t={t} deadline={deadline} now={now} />
              </div>
              <div>
                <Link to={(pickup ? "/pickups/" : "/deliveries/") + t.id}>
                  {pickup ? t.items.map(item).join(", ") : item(t)}{" "}
                  <ArrowUpRight />
                </Link>
                <p className="job-area">
                  <MapPin />
                  {area || "Location available after claim"}
                </p>
                <small>
                  {pickup ? "Pickup" : "Deliver by"} · {date(deadline)}
                </small>
              </div>
              <p>{guidance(t)}</p>
              {t.notes && <small>{t.notes}</small>}
              <div className="actions">
                <TaskActions task={t} />
              </div>
            </article>
          );
        })}
      </div>
      {rows.length > limit && (
        <button onClick={() => setLimit(limit + 6)}>
          Show more · {rows.length - limit} left
        </button>
      )}
    </section>
  );
}

export function Assignments() {
  const { data, user } = useApp();
  const [params, set] = useSearchParams();
  const [expanded, toggle] = useState(false);
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  const filter = (key: string) => params.get(key) ?? "";
  const change = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    set(next, { replace: true });
  };
  const rows = [...data.pickups, ...data.deliveries]
    .map((t) => {
      const pickup = "items" in t;
      const area = pickup
        ? [t.area, t.city].filter(Boolean).join(", ")
        : [
            data["collection-points"].find((p) => p.id === t.pointId)?.city,
            data.shelters.find((p) => p.id === t.shelterId)?.city,
          ]
            .filter((city, i, both) => city && both.indexOf(city) === i)
            .join(" → ");
      return {
        t,
        area,
        kind: pickup ? "Pickup" : "Delivery",
        deadline: pickup ? t.pickupAt : t.due,
        group: finished(t)
          ? "Completed"
          : t.volunteerId === user.id
            ? "Mine"
            : "Available",
      };
    })
    .filter(
      (r) =>
        (!filter("kind") || filter("kind") === r.kind) &&
        (!filter("before") || localDay(r.deadline) <= filter("before")) &&
        r.area.toLowerCase().includes(filter("area").trim().toLowerCase()),
    );
  const cutoff = (r: Assignment) =>
    Math.min(Date.parse(r.deadline), r.t.expires ?? Infinity);
  const waiting = (r: Assignment) =>
    Number(["INSPECTION_PENDING", "DISCREPANCY_PENDING"].includes(r.t.status));
  rows.sort((a, b) => waiting(a) - waiting(b) || cutoff(a) - cutoff(b));
  const filters = ["kind", "before", "area", "group"].filter(filter).length;
  return (
    <div className="stack assignments">
      <div className="between">
        <h2>Assignments</h2>
        <button
          className="job-toggle"
          aria-expanded={expanded}
          aria-controls="job-filters"
          onClick={() => toggle(!expanded)}
        >
          <SlidersHorizontal /> Filters{filters ? " · " + filters : ""}
        </button>
      </div>
      <div
        id="job-filters"
        className={"job-filters" + (expanded ? " expanded" : "")}
      >
        <label>
          Area
          <input
            placeholder="Filter by area"
            value={filter("area")}
            onChange={(e) => change("area", e.target.value)}
          />
        </label>
        <label>
          Assignment type
          <select
            value={filter("kind")}
            onChange={(e) => change("kind", e.target.value)}
          >
            <option value="">All tasks</option>
            <option>Pickup</option>
            <option>Delivery</option>
          </select>
        </label>
        <label>
          Assignment status
          <select
            value={filter("group")}
            onChange={(e) => change("group", e.target.value)}
          >
            <option value="">Active and available</option>
            <option>Mine</option>
            <option>Available</option>
            <option>Completed</option>
          </select>
        </label>
        <label>
          Due by
          <input
            type="date"
            value={filter("before")}
            onChange={(e) => change("before", e.target.value)}
          />
        </label>
      </div>
      {filters > 0 && (
        <div>
          <button onClick={() => set({}, { replace: true })}>
            Clear filters
          </button>
        </div>
      )}
      {(filter("group") ? [filter("group")] : ["Mine", "Available"]).map(
        (g) => (
          <Group
            key={g}
            title={g === "Mine" ? "My active work" : g}
            rows={rows.filter((r) => r.group === g)}
            now={now}
          />
        ),
      )}
    </div>
  );
}

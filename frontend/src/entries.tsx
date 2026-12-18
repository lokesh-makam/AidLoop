import { TeamLinks } from "./People";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  batchRef,
  type Lot,
  bins,
  responsibilities,
  outstanding,
  pendingDemand,
  label,
  ref,
  activeNeed,
  unallocated,
  finished,
  type Resource,
  type Delivery,
  type Pickup,
  type Place,
} from "../../shared/model";
import { useQuery } from "@tanstack/react-query";
import { api, Failure, useApp } from "./api";
import { TaskActions, RequestActions } from "./Actions";
import { Form, Field, PlaceForm, Resolve } from "./Forms";
import { date, words, item } from "./format";
function SelectLot({ stock, clean }: { stock: string; clean: boolean }) {
  const q = useQuery({
    queryKey: ["batches", stock],
    queryFn: () => api<Lot[]>("batches/" + stock),
  });
  if (q.error) return <Failure error={q.error} retry={q.refetch} />;
  const field = clean ? "quarantined" : "available";
  const options = q.data
    ?.filter((l) => l[field])
    .map(
      (l) => [l.id, batchRef(l.id) + " · " + l[field] + " " + field] as const,
    );
  return options && options.length > 1 ? (
    <Field
      name="batchId"
      title="Physical batch for removals or reinspection"
      options={options}
    />
  ) : null;
}
function Lots({ stock }: { stock: string }) {
  const q = useQuery({
    queryKey: ["batches", stock],
    queryFn: () => api<Lot[]>("batches/" + stock),
  });
  if (q.error) return <Failure error={q.error} retry={q.refetch} />;
  return (
    <div className="stack">
      <h2>Warehouse batches</h2>
      <p>
        Keep each label with its supplies. Inspect items awaiting cleaning
        before checking returned stock from the same batch.
      </p>
      {q.data?.map((l) => (
        <div key={l.id}>
          <b>{batchRef(l.id)}</b> · {l.available} available · {l.reserved}{" "}
          reserved · {l.inTransit} in transit · {l.pending} under review ·{" "}
          {l.delivered} delivered · {l.quarantined} quarantine{" "}
          {l.offerId ? (
            <Link to={"/offers/" + l.offerId}>Donation {ref(l.offerId)}</Link>
          ) : (
            l.source && (
              <Link to={"/pickups/" + l.source}>Pickup {ref(l.source)}</Link>
            )
          )}
        </div>
      ))}
    </div>
  );
}
function Impact({
  kind,
  id,
}: {
  kind: "shelters" | "users" | "collection-points";
  id: string;
}) {
  const { data } = useApp();
  const r = responsibilities(kind, id, data);
  return (
    <div>
      <p>Before deactivation</p>
      <small>
        {r.pending} pending requests · {r.assignments} active assignments ·{" "}
        {r.reserved} reserved · {r.transit} in transit · {r.inspections} pending
        inspections · {r.issues} unresolved discrepancies
      </small>
      {r.blocked ? (
        <p>Complete or transfer responsibilities before deactivation.</p>
      ) : (
        <small>
          New work will pause. Existing uncollected tasks can be released or
          cancelled.
        </small>
      )}
    </div>
  );
}
function Timeline({ delivery }: { delivery: Delivery }) {
  const { user } = useApp();
  const q = useQuery({
    queryKey: ["timeline", user.id, delivery.id, delivery.version],
    queryFn: () =>
      api<{ entries: { label: string; at: string }[] }>(
        "deliveries/" + delivery.id + "/timeline",
      ),
  });
  if (q.error) return <Failure error={q.error} retry={q.refetch} />;
  return (
    <ol className="timeline" aria-label="Delivery progress">
      {q.data?.entries.map((e, i) => (
        <li key={i}>
          {e.label} <small>{date(e.at)}</small>
        </li>
      ))}
    </ol>
  );
}

const location = (p?: Place) =>
  p &&
  [p.name, p.address, p.city, p.postalCode, p.hours, p.contactPerson, p.contact]
    .filter(Boolean)
    .join(" · ");
type Entry = {
  id: string;
  title: string;
  sub: string;
  detail?: ReactNode;
  status: string;
  actions?: ReactNode;
  when: string;
  expires?: number;
  overdue?: boolean;
  group?: string;
};
function useDirectory(overrides?: Partial<import("./api").Data>) {
  const { user, data, send, open, busy } = useApp();
  const d = { ...data, ...overrides };
  const point = (id: string) => d["collection-points"].find((p) => p.id === id);
  const shelter = (id: string) => d.shelters.find((p) => p.id === id);
  const name = (id: string) =>
    id === user.id
      ? "You"
      : (d.users.find((u) => u.id === id)?.name ??
        (id === "scheduler" ? "Scheduler" : ref(id)));
  const person = (t: Delivery | Pickup) =>
    t.volunteerId ? (
      <p>
        Assigned to {name(t.volunteerId)} · {date(t.claimedAt!)}
        {t.status === "CLAIMED" && t.expires
          ? " · Expires " + date(t.expires)
          : ""}
      </p>
    ) : null;
  const tasks = [...d.pickups, ...d.deliveries];

  return { user, d, send, open, busy, point, shelter, name, person, tasks };
}
type Directory = ReturnType<typeof useDirectory>;
function places(
  { d, open }: Directory,
  page: "collection-points" | "shelters",
): Entry[] {
  return d[page].map((p) => {
    const stock = d.inventory.filter((s) => s.pointId === p.id);
    const ds = d.deliveries.filter(
      (t) => t.pointId === p.id || t.shelterId === p.id,
    );
    const needs = d.requests.filter(
      (r) => r.shelterId === p.id && (activeNeed(r) || r.status === "PENDING"),
    );
    const isPoint = page === "collection-points";
    return {
      id: p.id,
      title: p.name,
      sub: p.city + " · " + p.contactPerson,
      status: p.active ? "Active" : "Inactive",
      when: p.createdAt,
      detail: (
        <>
          <p>
            {location(p)}{" "}
            {p.latitude != null && " · " + p.latitude + ", " + p.longitude}
          </p>
          {p.active && <Impact kind={page} id={p.id} />}
          {isPoint ? (
            <p>
              {stock.reduce((n, s) => n + s.available, 0)} available ·{" "}
              {stock.reduce((n, s) => n + s.reserved, 0)} reserved ·{" "}
              {stock.reduce((n, s) => n + s.quarantined, 0)} quarantined ·{" "}
              {
                d.pickups.filter(
                  (t) =>
                    !finished(t) && t.lines?.some((l) => l.pointId === p.id),
                ).length
              }{" "}
              pending collections ·{" "}
              {ds.filter((t) => ["OPEN", "CLAIMED"].includes(t.status)).length}{" "}
              pending dispatches
            </p>
          ) : (
            <p>
              {needs.length} current requests ·{" "}
              {needs.reduce((n, r) => n + outstanding(r), 0)} outstanding ·{" "}
              {needs.reduce((n, r) => n + r.committed, 0)} allocated ·{" "}
              {ds.filter((t) => !finished(t)).length} incoming ·{" "}
              {ds.filter((t) => t.status === "DELIVERED").length} completed
              deliveries
            </p>
          )}
        </>
      ),
      actions: (
        <button
          onClick={() =>
            open("Edit location", <PlaceForm point={isPoint} record={p} />)
          }
        >
          Edit location
        </button>
      ),
    };
  });
}
const rows: Record<Resource, (directory: Directory) => Entry[]> = {
  "collection-points": (ctx) => places(ctx, "collection-points"),
  shelters: (ctx) => places(ctx, "shelters"),
  pickups: ({ d, person, point }) => {
    return d.pickups.map((p) => ({
      id: p.id,
      title: p.items.map(item).join(", "),
      sub: [
        p.donor,
        [p.area, p.city].filter(Boolean).join(", ") || "Area not supplied",
      ]
        .filter(Boolean)
        .join(" · "),
      status: p.status,
      when: p.pickupAt,
      expires: p.expires,
      overdue: !finished(p),
      group: p.volunteerId,
      detail: (
        <>
          {person(p)}
          <p>{[p.contact, p.address, p.notes].filter(Boolean).join(" · ")}</p>
          {p.inspection?.map((item, i) => (
            <p key={i}>
              Item {i + 1} inspected ·{" "}
              {Object.entries(item.counts)
                .map(([k, n]) => n + " " + k)
                .join(" · ")}{" "}
              {item.reason}
            </p>
          ))}
          {p.lines?.map((l, i) => (
            <p key={i}>
              {item(l)} · {l.condition} · {point(l.pointId)?.name} {l.notes}
            </p>
          ))}
        </>
      ),
      actions: <TaskActions task={p} />,
    }));
  },
  deliveries: ({ d, person, point, shelter }) => {
    return d.deliveries.map((t) => ({
      id: t.id,
      title: item(t),
      sub:
        [point(t.pointId)?.name, point(t.pointId)?.city].join(" · ") +
        " → " +
        [shelter(t.shelterId)?.name, shelter(t.shelterId)?.city].join(" · "),
      expires: t.expires,
      overdue: !finished(t),
      when: t.due,
      status: t.status,
      group: t.volunteerId,
      detail: (
        <>
          {person(t)}
          <Timeline delivery={t} />
          {t.parts?.length && (
            <p>
              {t.dispatchedAt
                ? "Dispatched"
                : "Check batch labels before collecting"}{" "}
              ·{" "}
              {t.parts
                .map((p) => batchRef(p.id) + " × " + p.quantity)
                .join(", ")}
            </p>
          )}
          <p>From {location(point(t.pointId))}</p>
          <p>To {location(shelter(t.shelterId))}</p>
          <p>
            Confirmed {t.received} of {t.quantity} · Request {ref(t.requestId)}{" "}
            · {t.notes}
          </p>
        </>
      ),
      actions: <TaskActions task={t} />,
    }));
  },
  requests: ({ d, point, shelter }) => {
    return d.requests.map((r) => ({
      id: r.id,
      title: item(r),
      sub:
        shelter(r.shelterId)?.name +
        " · " +
        r.priority +
        " priority" +
        (r.change ? " · Change pending" : ""),
      when: r.due,
      status: r.status,
      detail: (
        <>
          <p>{r.notes}</p>
          {r.batchId &&
            d.requests
              .filter(
                (other) => other.batchId === r.batchId && other.id !== r.id,
              )
              .map((other) => (
                <Link key={other.id} to={"/requests/" + other.id}>
                  Also requested · {item(other)}
                </Link>
              ))}
          <p>
            {r.quantity} requested · {r.committed} committed · {r.delivered}{" "}
            delivered · {outstanding(r)} outstanding · {unallocated(r)}{" "}
            unallocated · {pendingDemand(r)} pending approval
          </p>
          {r.change && (
            <div>
              <b>
                Pending approval · {r.quantity} → {r.change.quantity} (
                {r.change.quantity > r.quantity ? "+" : ""}
                {r.change.quantity - r.quantity})
              </b>
              <p>{r.change.reason}</p>
              <p>
                Release{" "}
                {Math.max(0, r.committed + r.delivered - r.change.quantity)}{" "}
                units · Additional shortage at submission{" "}
                {r.change.additionalShortage ?? "unknown"}
              </p>
              {(r.change.affected ?? []).map((a) => (
                <p key={a.id}>
                  Reservation {ref(a.id)} · {a.quantity} to release{" "}
                  {a.deliveryId && " · cancel delivery " + ref(a.deliveryId)}
                </p>
              ))}
            </div>
          )}
          {d.allocations
            .filter((a) => a.requestId === r.id)
            .map((a) => (
              <Link key={a.id} to={"/allocations/" + a.id}>
                {point(a.pointId)?.name} · {a.quantity} {words(a.status)}
              </Link>
            ))}
        </>
      ),
      actions: <RequestActions r={r} />,
    }));
  },
  allocations: ({ d, point, shelter, user, open }) => {
    return d.allocations.map((a) => ({
      id: a.id,
      title: item(a),
      sub: point(a.pointId)?.name + " → " + shelter(a.shelterId)?.name,
      status: a.status,
      when: a.createdAt,
      detail: (
        <>
          <Link to={"/requests/" + a.requestId}>
            Request {ref(a.requestId)}
          </Link>
          <p>{a.delivered} confirmed</p>
          {a.parts?.map((p) => (
            <p key={p.id}>
              {batchRef(p.id)} · {p.quantity} units
            </p>
          ))}
          {a.deliveryId && (
            <Link to={"/deliveries/" + a.deliveryId}>
              Delivery {ref(a.deliveryId)}
            </Link>
          )}
        </>
      ),
      actions: user.role === "Coordinator" && a.status === "RESERVED" && (
        <>
          {!a.deliveryId && (
            <button
              className="primary"
              onClick={() =>
                open(
                  "Create delivery",
                  <Form
                    path="deliveries"
                    submit="Create delivery"
                    build={(v) => ({ ...v, allocationId: a.id })}
                  >
                    <Field
                      name="notes"
                      title="Instructions"
                      type="textarea"
                      optional
                    />
                  </Form>,
                )
              }
            >
              Create delivery
            </button>
          )}
          <button
            onClick={() =>
              open(
                "Release reservation",
                <Form
                  path={"allocations/" + a.id + "/release"}
                  question="Release this stock and cancel any associated delivery?"
                >
                  <Field name="reason" title="Reason" />
                </Form>,
              )
            }
          >
            Release stock
          </button>
        </>
      ),
    }));
  },
  inventory: ({ d, open, point }) => {
    return d.inventory.map((s) => {
      function adjust(clean: boolean) {
        open(
          clean ? "Reinspect supplies" : "Correct available stock",
          <Form
            path={"inventory/" + s.id + (clean ? "/reinspect" : "/correct")}
            question="Record this movement?"
            build={(v) => ({ ...v, quantity: Number(v.quantity) })}
          >
            <SelectLot stock={s.id} clean={clean} />
            <Field
              name="decision"
              title="Action"
              options={
                clean
                  ? [
                      ["approve", "Approve after cleaning"],
                      ["reject", "Reject"],
                    ]
                  : [
                      ["add", "Add verified stock"],
                      ["remove", "Remove stock"],
                    ]
              }
            />
            <Field
              name="quantity"
              title="Quantity"
              type="number"
              min={1}
              max={clean ? s.quarantined : 1000000}
            />
            <Field name="reason" title="Reason" />
          </Form>,
        );
      }
      return {
        id: s.id,
        title: label(s),
        sub:
          point(s.pointId)?.name +
          " · " +
          s.reserved +
          " reserved · " +
          s.inTransit +
          " in transit",
        when: s.updatedAt,
        status: s.available + " available",
        detail: (
          <>
            <Lots stock={s.id} />
            <div className="counts">
              {bins.map((b) => (
                <span key={b}>
                  {b === "inTransit" ? "in transit" : b}
                  <strong>{s[b]}</strong>
                </span>
              ))}
            </div>
          </>
        ),
        actions: (
          <>
            {s.quarantined > 0 && (
              <button onClick={() => adjust(true)}>
                Reinspect ({s.quarantined})
              </button>
            )}
            <button onClick={() => adjust(false)}>Correct stock</button>
            <Link to={"/movements?q=" + s.id}>Movement history</Link>
          </>
        ),
      };
    });
  },
  discrepancies: ({ d, shelter, user, open }) => {
    return d.discrepancies.map((i) => ({
      id: i.id,
      title: item(i),
      sub: shelter(i.shelterId)?.name + " · unreceived",
      status: i.status,
      when: i.createdAt,
      detail: (
        <>
          <Link to={"/deliveries/" + i.deliveryId}>
            Delivery {ref(i.deliveryId)}
          </Link>
          <p>
            {i.remaining ?? (i.status === "RESOLVED" ? 0 : i.quantity)}{" "}
            unresolved
          </p>
          {i.history?.map((h, k) => (
            <p key={k}>
              {date(h.at)} · {ref(h.actor)} · {h.reason} ·{" "}
              {Object.entries(h.quantities)
                .filter(([, n]) => n)
                .map(([kind, n]) => n + " " + kind)
                .join(" · ")}
            </p>
          )) ?? (
            <p>
              {i.resolution} {i.reason}
            </p>
          )}
        </>
      ),
      actions: i.status === "PENDING" &&
        d.deliveries.some(
          (t) => t.id === i.deliveryId && t.status === "DISCREPANCY_PENDING",
        ) &&
        user.role === "Coordinator" && (
          <button
            onClick={() => open("Resolve discrepancy", <Resolve issue={i} />)}
          >
            Resolve discrepancy
          </button>
        ),
    }));
  },
  users: ({ d, shelter, send, busy, tasks, user }) => {
    return d.users.map((u) => ({
      id: u.id,
      title: u.name,
      sub: u.role + " · " + u.email,
      status: u.active ? "Active" : "Inactive",
      when: u.createdAt,
      detail: (
        <>
          {u.shelterId && shelter(u.shelterId)?.name}
          {u.active && u.role !== "Coordinator" && (
            <Impact kind="users" id={u.id} />
          )}
          {tasks
            .filter((t) => t.volunteerId === u.id)
            .map((t) => (
              <Link
                key={t.id}
                to={("items" in t ? "/pickups/" : "/deliveries/") + t.id}
              >
                {"items" in t ? "Pickup" : "Delivery"} {ref(t.id)} ·{" "}
                {words(t.status)} · {date("items" in t ? t.pickupAt : t.due)}
              </Link>
            ))}
        </>
      ),
      actions: (
        <>
          <TeamLinks member={u} />
          {!user.demo &&
            (u.role !== "Coordinator" || (user.isOwner && !u.isOwner)) && (
              <button
                disabled={busy}
                onClick={() =>
                  send(
                    "users/" + u.id,
                    { active: !u.active, version: u.version },
                    "Change account access?",
                  )
                }
              >
                {u.active ? "Deactivate" : "Activate"}
              </button>
            )}
        </>
      ),
    }));
  },
  movements: ({ d, point, name }) => {
    return d.movements.map((m) => ({
      id: m.id,
      title: item(m),
      sub: m.source + " → " + m.destination + " · " + point(m.pointId)?.name,
      status: m.destination,
      when: m.createdAt,
      group: m.stockId,
      detail: (
        <p>
          {m.reason} · {name(m.actor)} · Reference {ref(m.entity)}
        </p>
      ),
    }));
  },
  notifications: ({ d, busy, send }) => {
    return d.notifications.map((n) => ({
      id: n.id,
      title: n.message,
      sub: n.resource + " · " + ref(n.entity),
      when: n.createdAt,
      status: n.read ? "Read" : "Unread",
      detail:
        n.resource === "offers" ? (
          <Link to={"/offers/" + n.entity}>Open donation</Link>
        ) : n.resource === "users" &&
          d.users.some((u) => u.id === n.entity && u.approval === "PENDING") ? (
          <Link
            to={
              d.users.find((u) => u.id === n.entity)?.role === "Shelter"
                ? "/shelter-applications"
                : "/volunteer-applications"
            }
          >
            Review application
          </Link>
        ) : d[n.resource as Resource]?.some((r) => r.id === n.entity) ? (
          <Link to={"/" + n.resource + "/" + n.entity}>Open record</Link>
        ) : (
          <p>This record is no longer assigned to you.</p>
        ),
      actions: !n.read && (
        <button disabled={busy} onClick={() => send("notifications/" + n.id)}>
          Mark as read
        </button>
      ),
    }));
  },
  audit: ({ d, name }) => {
    return d.audit.map((a) => ({
      id: a.id,
      title: a.action,
      sub: name(a.actor) + " · " + ref(a.entity),
      when: a.createdAt,
      status: a.resource,
      group: a.entity,
      detail: d[a.resource as Resource]?.some((r) => r.id === a.entity) ? (
        <Link to={"/" + a.resource + "/" + a.entity}>Open record</Link>
      ) : (
        <p>Reference {a.entity}</p>
      ),
    }));
  },
};
export function useEntries(
  page: Resource,
  overrides?: Partial<import("./api").Data>,
) {
  const directory = useDirectory(overrides);
  return rows[page](directory);
}

import { useState, useRef, useEffect } from "react";
import { Link, NavLink, Route, Routes, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Bell,
  Boxes,
  Building2,
  ClipboardList,
  ClipboardCheck,
  ChartColumn,
  ArrowRight,
  House,
  History,
  LogOut,
  MapPin,
  Menu,
  PackageCheck,
  PackageOpen,
  Route as RouteIcon,
  Truck,
  Users,
  UserRound,
  TriangleAlert,
  X,
  Download,
  type LucideIcon,
} from "lucide-react";
import {
  categories,
  unallocated,
  ref,
  label,
  activeNeed,
  finished,
  type Resource,
  type Proposal,
  type EventRow,
  outstanding,
  pendingDemand,
} from "../../shared/model";
import { api, Failure, useApp } from "./api";
import { Records, Empty } from "./Records";
import { date } from "./format";
import { Create, Form, Field } from "./Forms";
import { Brand } from "./Brand";
const menu: Record<string, [string, LucideIcon, string]> = {
  overview: ["Overview", House, "CVS"],
  pickups: ["Donation pickups", PackageOpen, "CV"],
  inspections: ["Inspections", ClipboardCheck, "C"],
  "collection-points": ["Collection points", MapPin, "C"],
  inventory: ["Inventory", Boxes, "C"],
  movements: ["Stock movements", History, "C"],
  shelters: ["Shelters", Building2, "C"],
  requests: ["Supply requests", ClipboardList, "CS"],
  recommendations: ["Recommendations", RouteIcon, "C"],
  allocations: ["Allocations", PackageCheck, "CS"],
  deliveries: ["Deliveries", Truck, "CVS"],
  discrepancies: ["Discrepancies", TriangleAlert, "CS"],
  users: ["Team accounts", Users, "C"],
  reports: ["Reports", ChartColumn, "C"],
  audit: ["Activity history", History, "CVS"],
  notifications: ["Notifications", Bell, "CVS"],
  profile: ["Account settings", UserRound, "CVS"],
};
function Dashboard() {
  const { data: d, user } = useApp();
  const coordinator = user.role === "Coordinator";
  const volunteer = user.role === "Volunteer";
  const plans = useQuery({
    queryKey: ["recommendations"],
    queryFn: () => api<Proposal[]>("allocations/recommend"),
    enabled: coordinator,
    refetchInterval: 20000,
  });
  const recent = useQuery({
    queryKey: ["history", user.id, "recent"],
    queryFn: () => api<{ items: EventRow[] }>("audit?limit=6"),
    enabled: coordinator,
    staleTime: 60000,
  });
  const needs = d.requests.filter(activeNeed);
  const stock = d.inventory;
  const tasks = [...d.pickups, ...d.deliveries];
  const active = tasks.filter((t) => !finished(t));
  const done = tasks.filter((t) => finished(t) && t.status !== "CANCELLED");
  const metrics: [string, number, string][] = coordinator
    ? [
        [
          "Available supplies",
          stock.reduce((n, s) => n + s.available, 0),
          "inventory",
        ],
        ["Reserved", stock.reduce((n, s) => n + s.reserved, 0), "allocations"],
        [
          "In transit",
          stock.reduce((n, s) => n + s.inTransit, 0),
          "deliveries",
        ],
        [
          "Unallocated needs",
          needs.reduce((n, r) => n + unallocated(r), 0),
          "recommendations",
        ],
        ["Donation offers", d.pickups.length, "pickups"],
        [
          "Open pickups",
          d.pickups.filter((p) => p.status === "OPEN").length,
          "pickups",
        ],
        [
          "Active pickups",
          d.pickups.filter((p) => !finished(p) && p.status !== "OPEN").length,
          "pickups",
        ],
        [
          "Completed collections",
          d.pickups.filter((p) => p.status === "COMPLETED").length,
          "pickups",
        ],
        [
          "Pending requests",
          d.requests.filter((r) => r.status === "PENDING").length,
          "requests",
        ],
        [
          "Pending inspections",
          d.pickups.filter((p) => p.status === "INSPECTION_PENDING").length,
          "inspections",
        ],
        [
          "Completed deliveries",
          d.deliveries.filter((t) => t.status === "DELIVERED").length,
          "deliveries",
        ],
        [
          "Open discrepancies",
          d.discrepancies.filter((i) => i.status === "PENDING").length,
          "discrepancies",
        ],
      ]
    : volunteer
      ? [
          [
            "Available pickups",
            d.pickups.filter((p) => p.status === "OPEN").length,
            "pickups",
          ],
          [
            "Available deliveries",
            d.deliveries.filter((t) => t.status === "OPEN").length,
            "deliveries",
          ],
          [
            "My pickups",
            d.pickups.filter((t) => !finished(t) && t.volunteerId === user.id)
              .length,
            "pickups",
          ],
          [
            "My deliveries",
            d.deliveries.filter(
              (t) => !finished(t) && t.volunteerId === user.id,
            ).length,
            "deliveries",
          ],
          ["Completed tasks", done.length, "audit"],
        ]
      : [
          ["Active requests", needs.length, "requests"],
          [
            "Pending approval",
            d.requests.filter((r) => r.status === "PENDING").length,
            "requests",
          ],
          [
            "Committed",
            needs.reduce((n, r) => n + r.committed, 0),
            "allocations",
          ],
          ["Incoming deliveries", active.length, "deliveries"],
          [
            "Received",
            d.requests.reduce((n, r) => n + r.delivered, 0),
            "deliveries",
          ],
          [
            "Still needed",
            needs.reduce((n, r) => n + outstanding(r), 0),
            "requests",
          ],
        ];
  const due = (t: (typeof tasks)[number]) =>
    "pickupAt" in t ? t.pickupAt : t.due;
  const deadlines = active
    .filter((t) => !volunteer || t.volunteerId === user.id)
    .sort((a, b) => due(a).localeCompare(due(b)));
  function block(title: string, rows: [string, string, string][]) {
    return (
      <section className="panel block">
        <h2>{title}</h2>
        {rows.length ? (
          rows.slice(0, 6).map(([path, title, sub], i) => (
            <Link key={i} to={path}>
              <div>
                <b>{title}</b>
                <small>{sub}</small>
              </div>
              <ArrowRight />
            </Link>
          ))
        ) : (
          <Empty>Nothing to show yet</Empty>
        )}
      </section>
    );
  }
  return (
    <div className="stack">
      {!volunteer && d.requests.some((r) => pendingDemand(r) > 0) && (
        <Link to="/requests">
          {d.requests.reduce((n, r) => n + pendingDemand(r), 0)} units awaiting
          approval · review requests
        </Link>
      )}
      {recent.error && <Failure error={recent.error} retry={recent.refetch} />}
      {plans.error && <Failure error={plans.error} retry={plans.refetch} />}
      <div className="metrics">
        {metrics.map(([title, n, page]) => {
          const Icon = menu[page][1];
          return (
            <Link className="panel" to={"/" + page} key={title}>
              <span>
                <Icon />
                {title}
              </span>
              <strong>{n.toLocaleString()}</strong>
            </Link>
          );
        })}
      </div>
      <div className="split">
        {block(
          "Upcoming & overdue",
          deadlines.map((t) => [
            ("pickupAt" in t ? "/pickups/" : "/deliveries/") + t.id,
            ("pickupAt" in t ? "Pickup " : "Delivery ") + ref(t.id),
            (Date.parse(due(t)) < Date.now() ? "Overdue · " : "") +
              date(due(t)),
          ]),
        )}
        {block(
          coordinator ? "Recent activity" : "Notifications",
          coordinator
            ? (recent.data?.items ?? []).map((a) => [
                "/audit/" + a.id,
                a.action,
                date(a.createdAt),
              ])
            : d.notifications.map((n) => [
                "/notifications/" + n.id,
                n.message,
                date(n.createdAt),
              ]),
        )}
        {!volunteer &&
          block(
            "Priority requests & shortages",
            needs
              .filter((r) => r.priority !== "Normal" || unallocated(r))
              .sort((a, b) => a.due.localeCompare(b.due))
              .map((r) => {
                const plan = plans.data?.find((p) => p.need.id === r.id);
                return [
                  "/requests/" + r.id,
                  label(r) + " · " + r.priority,
                  unallocated(r) +
                    " unallocated · " +
                    (plan?.declined
                      ? "Rejected · "
                      : plan
                        ? plan.shortage +
                          " short · " +
                          (plan.deferred ? plan.deferred + " deferred · " : "")
                        : "") +
                    date(r.due),
                ];
              }),
          )}
        {!volunteer &&
          block(
            "Recent discrepancies",
            d.discrepancies.map((i) => [
              "/discrepancies/" + i.id,
              (i.status === "PENDING"
                ? (i.remaining ?? i.quantity) + " unresolved · "
                : i.quantity + " reviewed · ") + label(i),
              i.status + " · " + date(i.createdAt),
            ]),
          )}
      </div>
    </div>
  );
}
function Recommendations() {
  const { data, send, busy } = useApp();
  const q = useQuery({
    queryKey: ["recommendations"],
    queryFn: () => api<Proposal[]>("allocations/recommend"),
  });
  if (q.error) return <Failure error={q.error} retry={q.refetch} />;
  if (!q.data) return <p>Checking stock…</p>;
  return (
    <div className="stack">
      <p>
        Ranked by priority, deadline and submission time. Stock is reserved only
        on approval.
      </p>
      {!q.data.length && <Empty>No approved requests need allocation.</Empty>}
      {q.data.map(
        ({ need: r, token, sources, shortage, deferred, slots, declined }) => (
          <section className="panel block stack" key={r.id}>
            <h2>
              {data.shelters.find((s) => s.id === r.shelterId)?.name} ·{" "}
              {unallocated(r)} × {label(r)}
            </h2>
            <p>
              {r.priority} · Due {date(r.due)} ·{" "}
              {declined
                ? "Rejected · excluded until reconsidered"
                : shortage +
                  " short · " +
                  deferred +
                  " deferred · " +
                  slots +
                  " reservation slots open"}
            </p>
            {!declined && (
              <p>
                {shortage + deferred} units remain after this batch.{" "}
                {deferred > 0 &&
                  "Reserve again once current reservations leave storage or are released."}
              </p>
            )}
            {sources.map((s) => (
              <div key={s.stockId}>
                <b>
                  {s.quantity} from{" "}
                  {
                    data["collection-points"].find((p) => p.id === s.pointId)
                      ?.name
                  }
                </b>
                <small>{s.reason}</small>
              </div>
            ))}
            {declined ? (
              <button
                disabled={busy}
                onClick={() =>
                  send(
                    "allocations/" + r.id + "/reconsider",
                    { token },
                    "Include this request in the stock plan again?",
                  )
                }
              >
                Reconsider proposal
              </button>
            ) : (
              sources.length > 0 && (
                <div className="actions">
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      send(
                        "allocations/" + r.id + "/approve",
                        { token },
                        "Reserve the proposed quantities?",
                      )
                    }
                  >
                    Reserve stock
                  </button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      send(
                        "allocations/" + r.id + "/reject",
                        { token },
                        "Reject this proposal?",
                      )
                    }
                  >
                    Reject proposal
                  </button>
                </div>
              )
            )}
          </section>
        ),
      )}
    </div>
  );
}
function Reports() {
  const { data } = useApp();
  const [category, setCategory] = useState("");
  return (
    <section className="panel block stack">
      <h2>Export records</h2>
      <label>
        Category
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      {(["inventory", "requests", "deliveries"] as const).map((k) => (
        <a
          key={k}
          className="button"
          href={
            "/api/reports/" +
            k +
            (category ? "?category=" + encodeURIComponent(category) : "")
          }
          download
        >
          <Download />
          {menu[k][0]} ·{" "}
          {data[k].filter((r) => !category || r.category === category).length}{" "}
          records · CSV
        </a>
      ))}
    </section>
  );
}
function Page() {
  const { page = "overview", id } = useParams();
  const { user, data } = useApp();
  if (!Object.hasOwn(menu, page)) return <h1>Page not found</h1>;
  const [title, , roles] = menu[page];
  if (!roles.includes(user.role[0]))
    return (
      <>
        <h1>Access denied</h1>
        <p>Your account does not have permission to open this page.</p>
      </>
    );
  return (
    <>
      <div className="heading">
        <h1>{title}</h1>
        {!id && (
          <Create
            page={
              page === "overview"
                ? user.role === "Coordinator"
                  ? "pickups"
                  : "requests"
                : page
            }
          />
        )}
      </div>
      {page === "overview" ? (
        <Dashboard />
      ) : page === "recommendations" ? (
        <Recommendations />
      ) : page === "profile" ? (
        <section className="panel block stack max-w-lg">
          <h2>{user.name}</h2>
          <p>
            {user.email} · {user.role}{" "}
            {data.shelters.find((s) => s.id === user.shelterId)?.name}
          </p>
          <Form
            path="auth/change-password"
            submit="Change password"
            question="Change password and sign out all sessions?"
          >
            <Field name="current" title="Current password" type="password" />
            <Field
              name="password"
              title="New password · 12 characters minimum"
              type="password"
            />
          </Form>
        </section>
      ) : page === "reports" ? (
        <Reports />
      ) : (
        <Records
          key={page + (id ?? "")}
          page={page === "inspections" ? "pickups" : (page as Resource)}
          id={id}
          inspection={page === "inspections"}
        />
      )}
    </>
  );
}
export function Shell() {
  const { user, data, send, busy } = useApp();
  const [drawer, setDrawer] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!drawer) return;
    const menu = panel.current!,
      opener = trigger.current;
    const items = menu.querySelectorAll<HTMLElement>("a,button");
    items[0]?.focus();
    function trap(e: KeyboardEvent) {
      if (e.key !== "Tab") return;
      const first = items[0],
        last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      }
      if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    menu.addEventListener("keydown", trap);
    return () => {
      menu.removeEventListener("keydown", trap);
      opener?.focus();
    };
  }, [drawer]);
  const count = data.notifications.filter((n) => !n.read).length;
  return (
    <div
      className="shell"
      onKeyDown={(e) => {
        if (e.key === "Escape") setDrawer(false);
      }}
    >
      {drawer && (
        <button
          aria-label="Close drawer"
          className="scrim"
          onClick={() => setDrawer(false)}
        />
      )}
      <aside ref={panel} className={drawer ? "shown" : ""}>
        <Brand />
        <nav>
          {Object.entries(menu)
            .filter(
              ([key, [, , roles]]) =>
                roles.includes(user.role[0]) && key !== "profile",
            )
            .map(([key, [title, Icon]]) => (
              <NavLink
                key={key}
                to={key === "overview" ? "/" : "/" + key}
                onClick={() => setDrawer(false)}
              >
                <Icon />
                {title}
                {key === "notifications" && count > 0 && <b>{count}</b>}
              </NavLink>
            ))}
        </nav>
        <Link
          to="/profile"
          className="profile"
          onClick={() => setDrawer(false)}
        >
          <UserRound />
          <div>
            {user.name}
            <small>{user.role}</small>
          </div>
        </Link>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <button
            className="mobile icon"
            ref={trigger}
            aria-expanded={drawer}
            aria-label="Menu"
            onClick={() => setDrawer(!drawer)}
          >
            {drawer ? <X /> : <Menu />}
          </button>
          <span>{user.role} workspace</span>
          <Link to="/notifications" aria-label="Notifications">
            <Bell />
            {count || ""}
          </Link>
          <button disabled={busy} onClick={() => send("auth/logout")}>
            <LogOut />
            Sign out
          </button>
        </header>
        <main>
          <Routes>
            <Route path="/:page?/:id?" element={<Page />} />
            <Route path="*" element={<h1>Page not found</h1>} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

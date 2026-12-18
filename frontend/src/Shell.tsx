import { Banner } from "./Demo";
import {
  Donor,
  Campaigns,
  Donate,
  Offers,
  Receipts,
  useOffers,
  ReceiptActions,
} from "./Donations";
import { Applications, Settings, TeamLinks } from "./People";
import { home, useProfile } from "./Public";
import { TaskActions } from "./Actions";
import { useSearchParams } from "react-router-dom";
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
  type Role,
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
const menu: Record<string, [string, LucideIcon, Role[]]> = {
  overview: [
    "Overview",
    House,
    ["Donor", "Coordinator", "Volunteer", "Shelter"],
  ],
  needs: ["Current needs", ClipboardList, ["Donor"]],
  donate: ["Donate supplies", PackageOpen, ["Donor"]],
  campaigns: ["Donation needs", ClipboardList, ["Coordinator"]],
  offers: ["Donation offers", PackageOpen, ["Coordinator", "Donor"]],
  receipts: ["Self-drop receipts", PackageCheck, ["Coordinator"]],
  quarantine: ["Quarantine", TriangleAlert, ["Coordinator"]],
  "volunteer-applications": [
    "Volunteer applications",
    UserRound,
    ["Coordinator"],
  ],
  "shelter-applications": ["Shelter applications", Building2, ["Coordinator"]],
  organisation: ["Organisation settings", Building2, ["Coordinator"]],
  pickups: ["Donation pickups", PackageOpen, ["Coordinator", "Volunteer"]],
  inspections: ["Inspections", ClipboardCheck, ["Coordinator"]],
  "collection-points": ["Collection points", MapPin, ["Coordinator"]],
  inventory: ["Inventory", Boxes, ["Coordinator"]],
  movements: ["Stock movements", History, ["Coordinator"]],
  shelters: ["Shelters", Building2, ["Coordinator"]],
  requests: ["Supply requests", ClipboardList, ["Coordinator", "Shelter"]],
  recommendations: ["Recommendations", RouteIcon, ["Coordinator"]],
  allocations: ["Allocations", PackageCheck, ["Coordinator", "Shelter"]],
  deliveries: ["Deliveries", Truck, ["Coordinator", "Volunteer", "Shelter"]],
  discrepancies: ["Discrepancies", TriangleAlert, ["Coordinator", "Shelter"]],
  users: ["Team accounts", Users, ["Coordinator"]],
  reports: ["Reports", ChartColumn, ["Coordinator"]],
  audit: ["Activity history", History, ["Coordinator", "Volunteer", "Shelter"]],
  notifications: [
    "Notifications",
    Bell,
    ["Donor", "Coordinator", "Volunteer", "Shelter"],
  ],
  profile: [
    "Account settings",
    UserRound,
    ["Donor", "Coordinator", "Volunteer", "Shelter"],
  ],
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
  const offers = useOffers();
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
        ["Registered pickups", d.pickups.length, "pickups"],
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
          [...d.pickups, ...d.receipts].filter(
            (p) => p.status === "INSPECTION_PENDING",
          ).length,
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
      {coordinator ? (
        <Attention
          plans={plans.data ?? []}
          pending={
            offers.data?.filter((o) => o.status === "PENDING").length ?? 0
          }
        />
      ) : volunteer ? (
        <Assignments />
      ) : (
        d.deliveries
          .filter((d) => d.status === "AWAITING_CONFIRMATION")
          .map((d) => (
            <section className="panel block between" key={d.id}>
              <b>
                {label(d)} · {ref(d.id)} · {d.quantity} expected
              </b>
              <TaskActions task={d} />
            </section>
          ))
      )}
      {!volunteer && d.requests.some((r) => pendingDemand(r) > 0) && (
        <Link to="/requests">
          {d.requests.reduce((n, r) => n + pendingDemand(r), 0)} units awaiting
          approval · review requests
        </Link>
      )}
      {recent.error && <Failure error={recent.error} retry={recent.refetch} />}
      {plans.error && <Failure error={plans.error} retry={plans.refetch} />}
      <div className={coordinator ? "metrics summary" : "metrics"}>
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
  const { data, send, busy, open } = useApp();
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
      {data.allocations
        .filter((a) => a.status === "RESERVED" && !a.deliveryId)
        .map((a) => (
          <section key={a.id} className="panel block between">
            <b>
              {a.quantity} × {label(a)} reserved ·{" "}
              {data["collection-points"].find((w) => w.id === a.pointId)?.name}{" "}
              → {data.shelters.find((w) => w.id === a.shelterId)?.name}
            </b>
            <button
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
          </section>
        ))}
      {!q.data.length && <Empty>No approved requests need allocation.</Empty>}
      {q.data.map(
        ({
          need: r,
          eligible,
          token,
          sources,
          shortage,
          deferred,
          slots,
          declined,
        }) => (
          <section className="panel block stack" key={r.id}>
            <h2>
              {data.shelters.find((s) => s.id === r.shelterId)?.name} ·{" "}
              {unallocated(r)} × {label(r)}
            </h2>
            <p>
              {r.quantity} requested · {r.delivered} delivered · {r.committed}{" "}
              committed · {unallocated(r)} unallocated
              <br />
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
            {shortage > 0 && (
              <Link to={"/campaigns?request=" + r.id + "&shortage=" + shortage}>
                Draft donation need for {shortage} units
              </Link>
            )}
            <h2>Review reservation</h2>
            <p>Eligible stock after higher-ranked requests</p>
            {eligible?.map((e) => (
              <p key={e.pointId}>
                {
                  data["collection-points"].find((w) => w.id === e.pointId)
                    ?.name
                }{" "}
                ·{" "}
                {
                  data.inventory.find(
                    (s) => s.pointId === e.pointId && label(s) === label(r),
                  )?.available
                }{" "}
                on hand · {e.available} eligible ·{" "}
                {e.available -
                  (sources.find((s) => s.pointId === e.pointId)?.quantity ??
                    0)}{" "}
                left in plan{" "}
                {e.km != null && " · " + e.km.toFixed(1) + " km straight-line"}
              </p>
            ))}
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
                        "Approve reservation for " +
                          label(r) +
                          "?\n" +
                          sources
                            .map(
                              (s) =>
                                s.quantity +
                                " from " +
                                data["collection-points"].find(
                                  (w) => w.id === s.pointId,
                                )?.name,
                            )
                            .join("\n") +
                          "\n" +
                          (shortage + deferred) +
                          " still unallocated.",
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
  const { page: raw = "overview", id } = useParams();
  const { user, data } = useApp();
  const page = raw === user.role.toLowerCase() ? "overview" : raw;
  if (["coordinator", "volunteer", "donor", "shelter"].includes(page))
    return <h1>Access denied</h1>;
  if (!Object.hasOwn(menu, page)) return <h1>Page not found</h1>;
  const [title, , roles] = menu[page];
  if (!roles.includes(user.role) || (user.demo && page === "organisation"))
    return (
      <>
        <h1>Access denied</h1>
        <p>Your account does not have permission to open this page.</p>
      </>
    );
  return (
    <>
      <div className="heading">
        <h1>
          {page === "offers" && user.role === "Donor" ? "My donations" : title}
        </h1>
        {page === "users" && !id && <TeamLinks />}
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
        user.role === "Donor" ? (
          <Donor />
        ) : (
          <Dashboard />
        )
      ) : page === "donate" ? (
        <Donate />
      ) : page === "campaigns" ? (
        <Campaigns />
      ) : page === "offers" ? (
        <Offers id={id} />
      ) : page === "receipts" ? (
        <Receipts id={id} />
      ) : page === "organisation" ? (
        <Settings />
      ) : page === "volunteer-applications" ||
        page === "shelter-applications" ? (
        <Applications
          kind={page === "shelter-applications" ? "Shelter" : "Volunteer"}
        />
      ) : page === "recommendations" ? (
        <Recommendations />
      ) : page === "profile" ? (
        <section className="panel block stack max-w-lg">
          <h2>{user.name}</h2>
          <p>
            {user.email} · {user.role}{" "}
            {data.shelters.find((s) => s.id === user.shelterId)?.name}
          </p>
          {user.demo ? (
            <p>Account changes are disabled in the demo.</p>
          ) : (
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
          )}
        </section>
      ) : page === "reports" ? (
        <Reports />
      ) : (
        <>
          {page === "inspections" &&
            data.receipts
              .filter((p) => p.status === "INSPECTION_PENDING")
              .map((p) => (
                <div className="panel block between" key={p.id}>
                  Self-drop · {p.donor}
                  <ReceiptActions p={p} />
                </div>
              ))}
          <Records
            key={page + (id ?? "")}
            quarantine={page === "quarantine"}
            page={
              page === "quarantine"
                ? "inventory"
                : page === "inspections"
                  ? "pickups"
                  : (page as Resource)
            }
            id={id}
            inspection={page === "inspections"}
          />
        </>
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
    const items = menu.querySelectorAll<HTMLElement>(
      "nav a,nav button,.profile",
    );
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
        <Link
          className="brand-home"
          tabIndex={-1}
          to="/"
          onClick={() => setDrawer(false)}
        >
          <Brand />
        </Link>
        <nav>
          {Object.entries({
            Workspace: ["overview", "notifications"],
            Donations: [
              "needs",
              "donate",
              "campaigns",
              "offers",
              "pickups",
              "receipts",
              "inspections",
            ],
            Inventory: [
              "collection-points",
              "inventory",
              "quarantine",
              "movements",
            ],
            Distribution: [
              "requests",
              "recommendations",
              "allocations",
              "deliveries",
              "discrepancies",
            ],
            People: [
              "volunteer-applications",
              "shelters",
              "shelter-applications",
              "users",
            ],
            Administration: ["reports", "audit", "organisation"],
          }).map(([group, keys]) => {
            const visible = keys.filter(
              (k) =>
                !(user.demo && k === "organisation") &&
                menu[k][2].includes(user.role),
            );
            if (!visible.length) return null;
            return (
              <div key={group}>
                {user.role === "Coordinator" && group !== "Workspace" && (
                  <p className="nav-label">{group}</p>
                )}
                {visible.map((key) => {
                  const [title, Icon] = menu[key];
                  return (
                    <NavLink
                      key={key}
                      to={key === "overview" ? home(user) : "/" + key}
                      onClick={() => setDrawer(false)}
                    >
                      <Icon />
                      {key === "offers" && user.role === "Donor"
                        ? "My donations"
                        : title}
                      {key === "notifications" && count > 0 && <b>{count}</b>}
                    </NavLink>
                  );
                })}
              </div>
            );
          })}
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
        {user.demo && <Banner />}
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
          {!user.demo && (
            <button disabled={busy} onClick={() => send("auth/logout")}>
              <LogOut />
              Sign out
            </button>
          )}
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
function Attention({ plans, pending }: { plans: Proposal[]; pending: number }) {
  const { data: d } = useApp();
  const org = useProfile();
  const items: [string, number, string][] = [
    ["Donation offers", pending, "offers?filter=PENDING"],
    [
      "Volunteer applications",
      d.users.filter((u) => u.role === "Volunteer" && u.approval === "PENDING")
        .length,
      "volunteer-applications",
    ],
    [
      "Shelter applications",
      d.users.filter((u) => u.role === "Shelter" && u.approval === "PENDING")
        .length,
      "shelter-applications",
    ],
    [
      "Inspections",
      [...d.pickups, ...d.receipts].filter(
        (p) => p.status === "INSPECTION_PENDING",
      ).length,
      "inspections",
    ],
    [
      "Critical shortages",
      plans.filter((p) => p.shortage && p.need.priority === "Critical").length,
      "recommendations",
    ],
    [
      "Open discrepancies",
      d.discrepancies.filter((r) => r.status === "PENDING").length,
      "discrepancies?filter=PENDING",
    ],
    ...d.deliveries
      .filter((r) => !finished(r) && Date.parse(r.due) < Date.now())
      .map((d): [string, number, string] => [
        "Overdue delivery " + ref(d.id),
        1,
        "deliveries/" + d.id,
      ]),
  ];
  return (
    <section className="panel block">
      <h2>Needs attention</h2>
      {org.data && !org.data.profile && (
        <Link to="/organisation">
          Complete organisation settings to accept public donations →
        </Link>
      )}
      {!d["collection-points"].some((p) => p.active) && (
        <Link to="/collection-points">
          Add an active receiving point before volunteers collect supplies →
        </Link>
      )}
      {items
        .filter(([, n]) => n)
        .map(([title, n, path]) => (
          <Link key={path} to={"/" + path}>
            {title} · {n}
            <ArrowRight />
          </Link>
        ))}
      {org.data?.profile &&
        items.every(([, n]) => !n) &&
        !!d["collection-points"].some((p) => p.active) && (
          <p>No urgent actions.</p>
        )}
    </section>
  );
}
function Assignments() {
  const { data, user } = useApp(),
    [params, set] = useSearchParams();
  const filter = (k: string) => params.get(k) ?? "";
  const change = (k: string, v: string) => {
    params.set(k, v);
    set(params, { replace: true });
  };
  const rows = [...data.pickups, ...data.deliveries]
    .map((t) => {
      const pickup = "items" in t,
        area = pickup
          ? [t.area, t.city].join(" ")
          : [
              data["collection-points"].find((p) => p.id === t.pointId)?.city,
              data.shelters.find((p) => p.id === t.shelterId)?.city,
            ].join(" → ");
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
        (!filter("before") || r.deadline.slice(0, 10) <= filter("before")) &&
        r.area.toLowerCase().includes(filter("area").toLowerCase()),
    )
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
  return (
    <section className="stack">
      <h2>Assignments</h2>
      <div className="toolbar">
        <input
          aria-label="Area"
          placeholder="Filter by area"
          value={filter("area")}
          onChange={(e) => change("area", e.target.value)}
        />
        <select
          aria-label="Assignment type"
          value={filter("kind")}
          onChange={(e) => change("kind", e.target.value)}
        >
          <option value="">All tasks</option>
          <option>Pickup</option>
          <option>Delivery</option>
        </select>
        <select
          aria-label="Assignment status"
          value={filter("group")}
          onChange={(e) => change("group", e.target.value)}
        >
          <option value="">Active and available</option>
          <option>Mine</option>
          <option>Available</option>
          <option>Completed</option>
        </select>
        <label>
          Due by
          <input
            type="date"
            value={filter("before")}
            onChange={(e) => change("before", e.target.value)}
          />
        </label>
      </div>
      {(filter("group") ? [filter("group")] : ["Mine", "Available"]).map(
        (g) => (
          <div className="panel block stack" key={g}>
            <h2>{g === "Mine" ? "My active work" : g}</h2>
            {!rows.some((r) => r.group === g) && (
              <p>No matching assignments.</p>
            )}
            {rows
              .filter((r) => r.group === g)
              .slice(0, 6)
              .map(({ t, area, kind, deadline }) => (
                <article className="stack" key={t.id}>
                  <Link
                    to={("items" in t ? "/pickups/" : "/deliveries/") + t.id}
                  >
                    {kind} · {ref(t.id)} · {area} · {date(deadline)}
                  </Link>
                  <p>
                    {t.status.replaceAll("_", " ").toLowerCase()}{" "}
                    {t.status === "CLAIMED" &&
                      t.expires &&
                      " · " +
                        Math.max(
                          0,
                          Math.ceil((t.expires - Date.now()) / 60000),
                        ) +
                        " min left"}{" "}
                    {t.notes}
                  </p>
                  <div className="actions">
                    <TaskActions task={t} />
                  </div>
                </article>
              ))}
          </div>
        ),
      )}
    </section>
  );
}

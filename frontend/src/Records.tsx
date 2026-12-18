import { type ReactNode } from "react";
import {
  Link,
  useNavigate,
  useLocation,
  useSearchParams,
} from "react-router-dom";
import { ChevronRight, ChevronLeft, Search, Inbox } from "lucide-react";
import { ref, type Resource } from "../../shared/model";
import { useEntries } from "./entries";
import { date, words } from "./format";
import { useApp, api, Failure } from "./api";
import { useQuery } from "@tanstack/react-query";
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <Inbox />
      {children}
    </div>
  );
}
export function Records({
  page,
  id,
  inspection = false,
  quarantine = false,
}: {
  page: Resource;
  id?: string;
  inspection?: boolean;
  quarantine?: boolean;
}) {
  const { user, busy, send, data } = useApp();
  const nav = useNavigate(),
    location = useLocation();
  const [params, setParams] = useSearchParams();
  function update(key: string, v: string) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (v) next.set(key, v);
        else next.delete(key);
        if (key !== "page") next.delete("page");
        return next;
      },
      { replace: true },
    );
  }
  const q = params.get("q") ?? "",
    filter = inspection ? "INSPECTION_PENDING" : (params.get("filter") ?? ""),
    sort = params.get("sort") ?? "Newest",
    tab = params.get("tab") ?? "All";
  const current = Math.max(1, Math.floor(Number(params.get("page")) || 1));
  const setCurrent = (n: number) => update("page", n === 1 ? "" : String(n));
  const history = page === "audit" || page === "movements";
  const query = new URLSearchParams({
    page: String(current),
    limit: "10",
    q,
    status: filter,
    sort,
  });
  const path = page + (id ? "/" + encodeURIComponent(id) : "?" + query);
  const remote = useQuery({
    queryKey: ["history", user.id, path],
    enabled: history,
    placeholderData: (old, previous) =>
      !id && String(previous?.queryKey[2]).startsWith(page + "?")
        ? old
        : undefined,
    queryFn: async () => {
      if (id) return { items: [await api(path)], total: 1, statuses: [] };
      return api<{ items: unknown[]; total: number; statuses: string[] }>(path);
    },
  });
  const entries = useEntries(
    page,
    history
      ? { [page]: remote.data?.items ?? [] }
      : quarantine
        ? { inventory: data.inventory.filter((s) => s.quarantined > 0) }
        : undefined,
  );
  if (history && remote.error)
    return <Failure error={remote.error} retry={remote.refetch} />;
  if (history && !remote.data) return <p>Loading history…</p>;
  const back = location.state?.from ?? "/" + page;
  const tasks = page === "deliveries" || page === "pickups";
  const rows = history
    ? entries
    : entries.filter(
        (r) =>
          (!id || r.id === id) &&
          (!filter || r.status === filter) &&
          [r.title, r.id, r.status, r.sub, r.group]
            .join(" ")
            .toLowerCase()
            .includes(q.toLowerCase()) &&
          (tab === "All" ||
            (tab === "Available" && r.status === "OPEN") ||
            (tab === "Mine" && r.group === user.id) ||
            (tab === "Completed" &&
              ["DELIVERED", "COMPLETED", "RESOLVED", "RETURNED"].includes(
                r.status,
              )) ||
            (tab === "Active" &&
              ![
                "DELIVERED",
                "COMPLETED",
                "RESOLVED",
                "CANCELLED",
                "RETURNED",
              ].includes(r.status))),
      );
  if (!history && sort === "Earliest")
    rows.sort((a, b) => a.when.localeCompare(b.when));
  if (!history && sort === "Name")
    rows.sort((a, b) => a.title.localeCompare(b.title));
  const total = history ? remote.data!.total : rows.length;
  const pages = Math.max(1, Math.ceil(total / 10)),
    index = Math.min(current, pages);
  const tabs =
    user.role === "Volunteer"
      ? ["All", "Available", "Mine", "Completed"]
      : ["All", "Active", "Completed"];
  return (
    <div className="stack">
      {id ? (
        <Link to={back}>← All {page.replace("-", " ")}</Link>
      ) : (
        <>
          {tasks && !inspection && (
            <div className="tabs">
              {tabs.map((t) => (
                <button
                  key={t}
                  aria-pressed={t === tab}
                  onClick={() => {
                    update("tab", t);
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
          <div className="toolbar">
            <span className="input">
              <Search />
              <input
                type="search"
                placeholder="Search records"
                aria-label="Search"
                value={q}
                onChange={(e) => {
                  update("q", e.target.value);
                }}
              />
            </span>
            {!inspection && (
              <select
                aria-label="Filter"
                value={filter}
                onChange={(e) => {
                  update("filter", e.target.value);
                }}
              >
                <option value="">All statuses</option>
                {(
                  remote.data?.statuses ?? [
                    ...new Set(entries.map((e) => e.status)),
                  ]
                ).map((s) => (
                  <option value={s} key={s}>
                    {words(s)}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Sort"
              value={sort}
              onChange={(e) => update("sort", e.target.value)}
            >
              <option>Newest</option>
              <option>Earliest</option>
              <option>Name</option>
            </select>
            {page === "notifications" &&
              data.notifications.some((n) => !n.read) && (
                <button
                  disabled={busy}
                  onClick={() => send("notifications/all")}
                >
                  Mark all as read
                </button>
              )}
          </div>
        </>
      )}
      <section className="panel list">
        {!rows.length ? (
          <Empty>
            {id
              ? "Record unavailable or access denied."
              : q || (filter && !inspection)
                ? "No matching records."
                : "No " +
                  (inspection
                    ? "pending inspections"
                    : page.replace("-", " ")) +
                  " yet."}
          </Empty>
        ) : (
          (history ? rows : rows.slice((index - 1) * 10, index * 10)).map(
            (r) => (
              <article key={r.id}>
                <button
                  className="row"
                  aria-expanded={!!id}
                  onClick={() =>
                    id
                      ? nav(back)
                      : nav("/" + page + "/" + r.id, {
                          state: { from: location.pathname + location.search },
                        })
                  }
                >
                  <span>
                    <b>{r.title}</b>
                    <small>
                      {r.sub} · {ref(r.id)}
                    </small>
                  </span>
                  <span className={"status " + r.status.split(" ")[0]}>
                    {words(r.status)}
                  </span>
                  <time>
                    {page === "pickups"
                      ? "Pickup · "
                      : page === "requests" || page === "deliveries"
                        ? "Due · "
                        : ""}
                    {date(r.when)}
                    {r.overdue && Date.parse(r.when) < Date.now() && (
                      <small>Overdue</small>
                    )}
                    {r.status === "CLAIMED" && r.expires && (
                      <small>
                        {r.expires <= Date.now()
                          ? "Expired"
                          : "Claim expires " +
                            date(r.expires) +
                            " · " +
                            Math.ceil((r.expires - Date.now()) / 60000) +
                            " min left"}
                      </small>
                    )}
                  </time>
                  <ChevronRight />
                </button>
                {id && (
                  <div className="detail">
                    <div className="stack">{r.detail}</div>
                    <div className="actions">{r.actions}</div>
                  </div>
                )}
              </article>
            ),
          )
        )}
        {total > 10 && (
          <footer>
            {total} records · Page {index} of {pages}
            <button
              aria-label="Previous"
              disabled={index === 1}
              onClick={() => setCurrent(index - 1)}
            >
              <ChevronLeft />
            </button>
            <button
              aria-label="Next"
              disabled={index === pages}
              onClick={() => setCurrent(index + 1)}
            >
              <ChevronRight />
            </button>
          </footer>
        )}
      </section>
    </div>
  );
}

import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRight, ChevronLeft, Search, Inbox } from "lucide-react";
import { ref, type Resource } from "../../shared/model";
import { useEntries } from "./entries";
import { date, words } from "./format";
import { useApp } from "./api";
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
}: {
  page: Resource;
  id?: string;
  inspection?: boolean;
}) {
  const { user, busy, send, data } = useApp();
  const entries = useEntries(page);
  const nav = useNavigate();
  const [q, search] = useState(
    new URLSearchParams(window.location.search).get("q") ?? "",
  );
  const [filter, setFilter] = useState(inspection ? "INSPECTION_PENDING" : "");
  const [sort, setSort] = useState("Newest");
  const [current, setCurrent] = useState(1);
  const [tab, setTab] = useState("All");
  const tasks = page === "deliveries" || page === "pickups";
  const rows = entries.filter(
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
  if (sort === "Earliest") rows.sort((a, b) => a.when.localeCompare(b.when));
  if (sort === "Name") rows.sort((a, b) => a.title.localeCompare(b.title));
  const pages = Math.max(1, Math.ceil(rows.length / 10)),
    index = Math.min(current, pages);
  const tabs =
    user.role === "Volunteer"
      ? ["All", "Available", "Mine", "Completed"]
      : ["All", "Active", "Completed"];
  return (
    <div className="stack">
      {id ? (
        <Link to={"/" + page}>← All {page.replace("-", " ")}</Link>
      ) : (
        <>
          {tasks && !inspection && (
            <div className="tabs">
              {tabs.map((t) => (
                <button
                  key={t}
                  aria-pressed={t === tab}
                  onClick={() => {
                    setTab(t);
                    setCurrent(1);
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
                  search(e.target.value);
                  setCurrent(1);
                }}
              />
            </span>
            {!inspection && (
              <select
                aria-label="Filter"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setCurrent(1);
                }}
              >
                <option value="">All statuses</option>
                {[...new Set(entries.map((e) => e.status))].map((s) => (
                  <option value={s} key={s}>
                    {words(s)}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Sort"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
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
          rows.slice((index - 1) * 10, index * 10).map((r) => (
            <article key={r.id}>
              <button
                className="row"
                aria-expanded={!!id}
                onClick={() => nav("/" + page + (id ? "" : "/" + r.id))}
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
          ))
        )}
        {rows.length > 10 && (
          <footer>
            {rows.length} records · Page {index} of {pages}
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

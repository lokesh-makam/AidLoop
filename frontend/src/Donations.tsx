import { BatchProgress } from "./Distribution";
import { useState } from "react";
import { Link, useSearchParams, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  bins,
  type Lot,
  type Item,
  batchRef,
  type Campaign,
  type Offer,
  type Pickup,
  conditions,
  offerInput,
  offerLine,
  ref,
  remaining,
  label,
  priorities,
} from "../../shared/model";
import { api, Failure, useApp } from "./api";
import { Field, Form, PickupForm, Inspect } from "./Forms";
import { Needs, useNeeds, useProfile } from "./Public";
import { item, date, words, localTime } from "./format";
import { Empty } from "./Records";
const iso = (s: string) => new Date(s).toISOString();
export function useOffers() {
  const { user } = useApp();
  return useQuery({
    queryKey: ["offers", user.id],
    queryFn: () => api<Offer[]>("offers"),
    refetchInterval: 15000,
    enabled: user.role === "Coordinator" || user.role === "Donor",
  });
}
export function Donate() {
  const profile = useProfile(),
    needs = useNeeds(),
    [params] = useSearchParams();
  if (profile.error || needs.error)
    return <Failure error={(profile.error ?? needs.error)!} />;
  if (!profile.data || !needs.data) return <p>Checking availability…</p>;
  const { profile: p, warehouses } = profile.data;
  const selected = params.get("need");
  if (
    !p ||
    (!p.general && !needs.data.length) ||
    (!p.pickup && !warehouses.length)
  )
    return (
      <Empty>Donations are paused. Check current needs for updates.</Empty>
    );
  if (selected && !needs.data.some((c) => c.id === selected))
    return <Link to="/needs">This need has closed. Choose another need.</Link>;
  return (
    <Wizard
      key={selected}
      initial={selected ?? (p.general ? "" : needs.data[0].id)}
      campaigns={needs.data}
      org={p}
      points={warehouses}
    />
  );
}
type PublicData = NonNullable<ReturnType<typeof useProfile>["data"]>;
function Wizard({
  initial,
  campaigns,
  org,
  points,
}: {
  initial: string;
  campaigns: Campaign[];
  org: NonNullable<PublicData["profile"]>;
  points: PublicData["warehouses"];
}) {
  const { user, send, busy } = useApp();
  const [step, set] = useState(1),
    [method, choose] = useState(org.pickup ? "Pickup" : "Self-drop"),
    [ids, lines] = useState([0]),
    [need, select] = useState(initial),
    [error, fail] = useState(""),
    [draft, review] = useState<import("zod").infer<typeof offerInput>>();
  const [demoTime] = useState(() =>
    user.demo
      ? localTime(new Date(Date.now() + 86400000).toISOString())
      : undefined,
  );
  const c = campaigns.find((x) => x.id === need);
  const [categories, category] = useState<Record<number, string>>({
    0: c?.category ?? org.categories[0],
  });
  const home = method === "Pickup",
    p = user.profile;
  return (
    <form
      className="panel block stack measure"
      onSubmit={(e) => {
        e.preventDefault();
        fail("");
        if (step === 3 && draft) {
          send("offers", draft);
          return;
        }
        const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<
          string,
          string
        >;
        const items = ids.map((i) => ({
          category: v["category" + i],
          size: v["size" + i],
          supply: v["supply" + i],
          condition: v["condition" + i],
          notes: v["notes" + i],
          quantity: Number(v["quantity" + i]),
        }));
        if (step === 1) {
          const bad = items
            .map((l) => offerLine.safeParse(l))
            .find((r) => !r.success);
          if (bad) {
            fail(bad.error!.issues[0].message);
            return;
          }
          set(2);
          return;
        }
        const result = offerInput.safeParse({
          items,
          campaignId: need || undefined,
          method,
          scheduled: iso(v.scheduled),
          ...(home
            ? {
                contact: v.contact,
                city: v.city,
                area: v.area,
                address: v.address,
                notes: v.notes,
              }
            : { pointId: v.pointId }),
        });
        if (!result.success) {
          fail(result.error.issues[0].message);
          return;
        }
        review(result.data);
        set(3);
      }}
    >
      <small>Step {step} of 3</small>
      <h2>
        {["Supply details", "Donation method", "Review and confirm"][step - 1]}
      </h2>
      <div hidden={step !== 1}>
        <div className="stack">
          <Field
            name="need"
            optional={org.general}
            title="Donation need"
            value={need}
            options={[
              ...(org.general ? [["", "General donation"] as const] : []),
              ...campaigns.map(
                (n) => [n.id, n.title + " · " + label(n)] as const,
              ),
            ]}
            onChange={(v) => {
              select(v);
              category({
                ...categories,
                0:
                  campaigns.find((n) => n.id === v)?.category ??
                  org.categories[0],
              });
            }}
          />
          {ids.map((i, index) => (
            <fieldset className="stack" key={i === 0 ? "first-" + need : i}>
              <legend>Item {index + 1}</legend>
              <Field
                name={"category" + i}
                title="Category"
                options={org.categories}
                value={categories[i]}
                onChange={(v) => category({ ...categories, [i]: v })}
              />
              {categories[i] === "Other" && (
                <Field
                  title="Supply name"
                  name={"supply" + i}
                  value={i === 0 ? c?.supply : ""}
                />
              )}
              <div className="pair">
                <Field
                  name={"quantity" + i}
                  title="Quantity"
                  type="number"
                  min={1}
                  max={1000000}
                  value={user.demo && !need && i === 0 ? 10 : undefined}
                />
                <Field
                  name={"size" + i}
                  title="Size"
                  optional
                  value={i === 0 ? c?.size : ""}
                />
              </div>
              <Field
                name={"condition" + i}
                title="Condition"
                options={conditions}
                value="Good"
              />
              <Field name={"notes" + i} title="Item notes" optional />
              {ids.length > 1 && (
                <button
                  type="button"
                  onClick={() => lines(ids.filter((n) => n !== i))}
                >
                  Remove item
                </button>
              )}
            </fieldset>
          ))}
          {ids.length < 12 && (
            <button
              type="button"
              onClick={() => lines([...ids, ids.at(-1)! + 1])}
            >
              Add item
            </button>
          )}
        </div>
      </div>
      <div hidden={step !== 2}>
        <fieldset className="stack" disabled={step === 1}>
          <div className="actions">
            {[
              ...(org.pickup ? ["Pickup"] : []),
              ...(points.length ? ["Self-drop"] : []),
            ].map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={method === m}
                className={method === m ? "primary" : ""}
                onClick={() => choose(m)}
              >
                {m === "Pickup" ? "Home pickup" : m}
              </button>
            ))}
          </div>
          {home ? (
            <>
              <Field name="contact" title="Contact number" value={p?.phone} />
              <Field
                name="area"
                title="General locality"
                value={p && "locality" in p ? p.locality : ""}
              />
              <Field name="city" title="City" value={p?.city} />
              <Field
                name="address"
                title="Private pickup address"
                value={
                  user.demo ? "Community room, Block B, Karol Bagh" : undefined
                }
              />
              <Field name="notes" title="Collection instructions" optional />
            </>
          ) : (
            <>
              <Field
                name="pointId"
                title="Drop-off warehouse"
                options={points.map((w) => [w.id, w.name] as const)}
              />
              {points.map((w) => (
                <p key={w.id}>
                  <b>{w.name}</b> · {w.address}, {w.city} · {w.hours}
                </p>
              ))}
              <p>Accepted supplies · {org.categories.join(", ")}</p>
            </>
          )}
          <Field
            name="scheduled"
            value={demoTime}
            title={
              home
                ? "Preferred pickup date and time"
                : "Expected drop-off date and time"
            }
            type="datetime-local"
          />
        </fieldset>
      </div>
      {step === 3 && draft && (
        <>
          <b>{c?.title ?? "General donation"}</b>
          {draft.items.map((l, i) => (
            <p key={i}>
              {item(l)} · {l.condition} {l.notes}
            </p>
          ))}
          <h2>
            {method} · {date(draft.scheduled)}
          </h2>
          <p>
            {draft.method === "Pickup"
              ? [
                  draft.address,
                  draft.area,
                  draft.city,
                  draft.contact,
                  draft.notes,
                ].join(" · ")
              : points.find((w) => w.id === draft.pointId)?.name}
          </p>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        {step > 1 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              fail("");
              set(step - 1);
            }}
          >
            Back
          </button>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Saving…" : step === 3 ? "Confirm donation" : "Continue"}
        </button>
      </div>
    </form>
  );
}
const next: Record<Offer["status"], string> = {
  PENDING: "Awaiting coordinator review",
  CLARIFY: "Answer the coordinator’s question",
  REJECTED: "Offer declined",
  CANCELLED: "No further action",
  SCHEDULED: "Follow the approved schedule",
  ASSIGNED: "Prepare for collection",
  COLLECTED: "On the way to inspection",
  INSPECTION_PENDING: "Warehouse inspection pending",
  INSPECTED: "View inspection and distribution",
};
function summary(o: Offer) {
  return o.items.map(item).join(", ");
}
export function Donor() {
  const { user } = useApp(),
    q = useOffers(),
    all = q.data ?? [];
  const recent = all.find((o) => o.accepted);
  const accepted = all.reduce((n, o) => n + (o.accepted ?? 0), 0);
  return (
    <div className="stack">
      {q.error && <Failure error={q.error} />}
      <div className="between">
        <h2>{accepted} units accepted</h2>
        <Link className="button primary" to="/donate">
          Donate supplies
        </Link>
      </div>
      {recent && <Tracking o={recent} summary />}
      {all
        .filter((o) => ["CLARIFY", "SCHEDULED", "ASSIGNED"].includes(o.status))
        .map((o) => (
          <Link key={o.id} to={"/offers/" + o.id}>
            {next[o.status]} · {o.method} · {date(o.scheduled)}
          </Link>
        ))}
      <div className="split">
        <Needs user={user} compact />
        <section className="panel block">
          <h2>Recent donations</h2>
          {!all.length && <Empty>Your first donation will appear here.</Empty>}
          {all.slice(0, 6).map((o) => (
            <Link key={o.id} to={"/offers/" + o.id}>
              <div>
                {summary(o)}
                <small>{next[o.status]}</small>
              </div>
              {ref(o.id)}
            </Link>
          ))}
        </section>
      </div>
    </div>
  );
}
export function Offers({ id }: { id?: string }) {
  const q = useOffers(),
    [params, set] = useSearchParams(),
    loc = useLocation();
  const { user } = useApp(),
    admin = user.role === "Coordinator";
  if (q.error) return <Failure error={q.error} retry={q.refetch} />;
  if (!q.data) return <p>Loading donations…</p>;
  const rows = q.data,
    filter = params.get("filter"),
    search = params.get("q") ?? "";
  const update = (k: string, v: string) => {
    params.set(k, v);
    set(params, { replace: true });
  };
  if (id) {
    const o = rows.find((x) => x.id === id);
    if (!o) return <Empty>Donation unavailable or access denied.</Empty>;
    return (
      <section className="stack">
        <Link to={loc.state?.from ?? "/offers"}>← All donations</Link>
        {params.get("submitted") && (
          <h2 role="status">Donation submitted · {ref(id)}</h2>
        )}
        <div className="panel stack block">
          <h2>
            {ref(id)} · {words(o.status)}
          </h2>
          <b>{next[o.status]}</b>
          <p>
            {o.donor} · Submitted {date(o.createdAt)} ·{" "}
            {o.campaignTitle ?? "General donation"}
          </p>
          {o.items.map((l, i) => (
            <p key={i}>
              {item(l)} offered · {l.condition} {l.notes}
            </p>
          ))}
          <h2>
            {o.method} · {date(o.scheduled)}
          </h2>
          <p>
            {o.method === "Pickup"
              ? [o.address, o.area, o.city, o.contact, o.notes]
                  .filter(Boolean)
                  .join(" · ")
              : o.destination}
          </p>
          {o.reason && <p>Coordinator · {o.reason}</p>}
          {o.reply && <p>Donor · {o.reply}</p>}
          <Review o={o} />
          <h2>Donation journey</h2>
          {o.accepted != null && <b>{o.accepted} units accepted</b>}
          <ol className="timeline">
            {o.history.map((h, i) => (
              <li key={i}>
                {h.label}
                <small>{date(h.at)}</small>
              </li>
            ))}
            {!["REJECTED", "CANCELLED", "INSPECTED"].includes(o.status) && (
              <li className="muted">
                {next[o.status]}
                <small>Pending</small>
              </li>
            )}
          </ol>
          {o.collected?.map((l, i) => (
            <div key={i}>
              <b>{item(l)} received for inspection</b>
              {o.inspection && (
                <p>
                  {Object.entries(o.inspection[i].counts)
                    .map(([k, v]) => v + " " + k)
                    .join(" · ")}
                </p>
              )}
            </div>
          ))}
          {o.inspection && <Tracking o={o} />}
        </div>
      </section>
    );
  }
  const visible = rows.filter(
    (o) =>
      (!filter || filter === o.status) &&
      (!params.get("campaign") || params.get("campaign") === o.campaignId) &&
      [o.id, summary(o), o.donor, o.campaignTitle]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  return (
    <div className="stack">
      <div className="toolbar">
        <input
          type="search"
          aria-label="Search"
          placeholder="Reference or category"
          value={search}
          onChange={(e) => update("q", e.target.value)}
        />
        <select
          aria-label="Filter"
          value={filter ?? ""}
          onChange={(e) => update("filter", e.target.value)}
        >
          <option value="">All statuses</option>
          {Object.keys(next).map((k) => (
            <option key={k} value={k}>
              {words(k)}
            </option>
          ))}
        </select>
      </div>
      <section className="panel block">
        {!visible.length && <Empty>No donations here yet.</Empty>}
        {visible.map((o) => (
          <Link
            key={o.id}
            to={"/offers/" + o.id}
            state={{ from: loc.pathname + loc.search }}
          >
            <div>
              {ref(o.id)} · {summary(o)}
              <small>
                {admin && o.donor + " · "}
                {o.campaignTitle ?? "General donation"} · Submitted{" "}
                {date(o.createdAt)}
              </small>
              <small>
                {o.method} · {o.method === "Pickup" ? o.area : o.destination} ·{" "}
                {date(o.scheduled)} · {next[o.status]}
              </small>
            </div>
            <span className={"status " + o.status}>{words(o.status)}</span>
          </Link>
        ))}
      </section>
    </div>
  );
}
function Review({ o }: { o: Offer }) {
  const { user, data, send, busy, open } = useApp(),
    admin = user.role === "Coordinator",
    path = "offers/" + o.id + "/";
  const points = data["collection-points"].filter((p) => p.active);
  const version = { version: o.version };
  const reason = (action: string, title: string) => (
    <button
      onClick={() =>
        open(
          title,
          <Form
            path={path + action}
            build={(v) => ({ ...v, ...version })}
            submit={title}
          >
            <Field
              name={action === "reply" ? "reply" : "reason"}
              title={action === "reply" ? "Your reply" : "Reason"}
            />
          </Form>,
        )
      }
    >
      {title}
    </button>
  );
  if (!["PENDING", "CLARIFY"].includes(o.status))
    return admin && o.taskId ? (
      <Link
        to={(o.method === "Pickup" ? "/pickups/" : "/receipts/") + o.taskId}
      >
        Open {o.method === "Pickup" ? "pickup" : "receipt"}
      </Link>
    ) : o.status === "SCHEDULED" || o.status === "ASSIGNED" ? (
      <p>
        Contact the coordinator before changing or cancelling an agreed
        collection.
      </p>
    ) : null;
  return (
    <div className="actions">
      {admin ? (
        <>
          {o.status === "PENDING" &&
            (points.length ? (
              <button
                className="primary"
                onClick={() =>
                  open(
                    "Approve schedule",
                    <Form
                      path={path + "accept"}
                      submit="Approve schedule"
                      build={(v) => ({
                        ...version,
                        pointId: v.pointId,
                        scheduled: iso(v.scheduled),
                      })}
                    >
                      {o.method === "Pickup" && (
                        <Field
                          name="pointId"
                          title="Receiving warehouse"
                          options={points.map((p) => [p.id, p.name] as const)}
                        />
                      )}
                      <Field
                        name="scheduled"
                        title="Scheduled time"
                        type="datetime-local"
                        value={localTime(o.scheduled)}
                      />
                    </Form>,
                  )
                }
              >
                Accept offer
              </button>
            ) : (
              <Link to="/collection-points">
                Add an active receiving point first
              </Link>
            ))}
          {reason("clarify", "Request clarification")}
          {reason("reject", "Reject offer")}
        </>
      ) : (
        <>
          {o.status === "CLARIFY" && reason("reply", "Reply")}
          <button
            disabled={busy}
            onClick={() =>
              send(path + "cancel", version, "Cancel this donation?")
            }
          >
            Cancel donation
          </button>
        </>
      )}
    </div>
  );
}
export function Receipts({ id }: { id?: string }) {
  const { data, open, send, busy } = useApp();
  const rows = data.receipts.filter((r) => !id || r.id === id);
  return (
    <section className="panel block stack">
      {!rows.length && <Empty>No self-drop receipts.</Empty>}
      {rows.map((p) => (
        <article key={p.id} className="stack">
          <Link to={"/offers/" + p.offerId}>
            {p.donor} · {p.items.map(item).join(", ")} · {ref(p.offerId!)}
          </Link>
          <p>
            {data["collection-points"].find((w) => w.id === p.pointId)?.name} ·{" "}
            {date(p.pickupAt)} · {words(p.status)}
          </p>
          <ReceiptActions p={p} />
          {p.status === "OPEN" && (
            <button
              disabled={busy}
              onClick={() =>
                send("receipts/" + p.id + "/cancel", {}, "Cancel receipt?")
              }
            >
              Cancel receipt
            </button>
          )}
          {p.status === "OPEN" && (
            <button
              className="primary"
              onClick={() => open("Record receipt", <PickupForm pickup={p} />)}
            >
              Record receipt
            </button>
          )}
        </article>
      ))}
    </section>
  );
}
export function ReceiptActions({ p }: { p: Pickup }) {
  const { open } = useApp();
  return p.status === "INSPECTION_PENDING" ? (
    <button
      className="primary"
      onClick={() => open("Review condition", <Inspect pickup={p} />)}
    >
      Inspect items
    </button>
  ) : null;
}
export function Campaigns() {
  const { open, data, busy, send } = useApp(),
    [params] = useSearchParams(),
    org = useProfile();
  const q = useQuery({
    queryKey: ["campaigns"],
    queryFn: () => api<Campaign[]>("campaigns"),
    refetchInterval: 15000,
  });
  const r = data.requests.find((r) => r.id === params.get("request"));
  const draft = r
    ? { ...r, quantity: Number(params.get("shortage")) }
    : undefined;
  function edit(c?: Campaign) {
    const v = c ?? draft;
    open(
      c ? "Edit need" : "Publish a need",
      <Form
        path={"campaigns" + (c ? "/" + c.id : "")}
        submit={c ? "Save changes" : "Publish need"}
        build={(f) => ({
          ...f,
          quantity: Number(f.quantity),
          due: iso(f.due),
          version: c?.version,
        })}
      >
        <Field name="title" title="Title" value={c?.title} />
        <Field
          name="description"
          type="textarea"
          title="Public description"
          value={c?.description}
        />
        <Field
          name="area"
          title="Service area"
          value={c?.area ?? org.data?.profile?.city}
        />
        <Field
          name="category"
          title="Category"
          options={org.data?.profile?.categories}
          value={v?.category}
        />
        <Field
          name="supply"
          title="Supply name for Other"
          optional
          value={v?.supply}
        />
        <div className="pair">
          <Field title="Size" name="size" optional value={v?.size} />
          <Field
            title="Target"
            name="quantity"
            type="number"
            min={1}
            value={v?.quantity}
          />
        </div>
        <Field
          name="priority"
          title="Priority"
          options={priorities}
          value={v?.priority ?? "Normal"}
        />
        <Field
          name="due"
          title="Required by"
          type="datetime-local"
          value={v && localTime(v.due)}
        />
      </Form>,
    );
  }
  return (
    <div className="stack">
      {q.error && <Failure error={q.error} />}
      {org.data?.profile ? (
        <button className="primary" onClick={() => edit()}>
          {draft ? "Draft need from shortage" : "New donation need"}
        </button>
      ) : (
        <Link to="/organisation">Complete organisation settings first</Link>
      )}
      {q.data?.map((c) => (
        <section className="panel block stack" key={c.id}>
          <h2>
            {c.title} · {words(c.status)}
          </h2>
          <p>
            {item(c)} · {c.area} · {date(c.due)}
          </p>
          <p>
            {c.offered} offered · {c.collected} collected · {c.accepted}{" "}
            accepted · {remaining(c)} remaining
          </p>
          <div className="actions">
            <Link to={"/offers?campaign=" + c.id}>Contributions</Link>
            {c.status !== "CLOSED" && (
              <>
                <button onClick={() => edit(c)}>Edit</button>
                {[c.status === "ACTIVE" ? "Pause" : "Resume", "Close"].map(
                  (action) => (
                    <button
                      key={action}
                      disabled={busy}
                      onClick={() =>
                        send(
                          "campaigns/" + c.id + "/" + action.toLowerCase(),
                          { version: c.version },
                          action + " this need?",
                        )
                      }
                    >
                      {action}
                    </button>
                  ),
                )}
              </>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
function Tracking({ o, summary = false }: { o: Offer; summary?: boolean }) {
  const q = useQuery({
    queryKey: ["tracking", o.id],
    queryFn: () =>
      api<(Lot & Omit<Item, "quantity">)[]>("offers/" + o.id + "/tracking"),
    refetchInterval: 10000,
  });
  if (q.error) return <Failure error={q.error} retry={q.refetch} />;
  if (!q.data) return <p>Checking warehouse batches…</p>;
  if (summary)
    return (
      <Link className="panel block between" to={"/offers/" + o.id}>
        Latest accepted donation · {ref(o.id)}
        <span>
          {q.data.reduce((n, l) => n + l.delivered, 0)} confirmed delivered →
        </span>
      </Link>
    );
  return (
    <>
      {q.data.map((l) => (
        <section className="stack" key={l.id}>
          <h2>
            {label(l)} · {batchRef(l.id)}
          </h2>
          <BatchProgress
            delivered={l.delivered}
            total={bins.reduce((n, k) => n + l[k], l.pending + l.removed)}
            pending={l.pending}
            active={l.available + l.reserved + l.inTransit + l.quarantined}
          />
          <p>
            {l.available} available · {l.reserved} reserved · {l.inTransit} in
            transit · {l.delivered} confirmed delivered
          </p>
          <p>
            {l.quarantined} in quarantine · {l.rejected} rejected ·{" "}
            {l.lost + l.damaged} lost or damaged · {l.removed} removed by
            correction
          </p>
          {l.pending > 0 && (
            <b>
              {l.pending} awaiting batch reconciliation after a partial receipt
            </b>
          )}
          <ol className="timeline">
            {[
              ["Latest reservation", l.reservedAt],
              ["Collected for delivery", l.collectedAt],
              ["Dispatched", l.dispatchedAt],
              ["Receipt verified", l.confirmedAt],
            ]
              .filter(
                ([, at]) =>
                  at ||
                  l.available +
                    l.reserved +
                    l.inTransit +
                    l.pending +
                    l.quarantined >
                    0,
              )
              .sort((a, b) => (a[1] ?? "z").localeCompare(b[1] ?? "z"))
              .map(([stage, at]) => (
                <li key={stage}>
                  {stage}
                  <small>{at ? date(at) : "Pending"}</small>
                </li>
              ))}
          </ol>
        </section>
      ))}
    </>
  );
}

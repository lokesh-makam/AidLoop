import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { categories, type Organisation, type User } from "../../shared/model";
import { api, Failure, useApp } from "./api";
import { Form, Field } from "./Forms";
import { date, words } from "./format";
import { Empty } from "./Records";
export function Settings() {
  const q = useQuery({
    queryKey: ["profile", "private"],
    queryFn: () => api<{ profile: Organisation | null }>("organisation"),
  });
  if (q.error) return <Failure error={q.error} />;
  if (!q.data) return <p>Loading settings…</p>;
  const p = q.data.profile;
  return (
    <section className="panel block measure">
      <Form
        key={p?.version}
        path="organisation"
        submit="Save settings"
        build={(v) => ({
          ...v,
          categories: categories.filter((k) => v[k]),
          pickup: v.pickup === "Yes",
          general: v.general === "Yes",
          version: p?.version ?? 0,
        })}
      >
        <p>
          These details will be public. Publish drop-off addresses individually
          under Collection points.
        </p>
        <Field name="name" title="Organisation name" value={p?.name} />
        <Field
          name="description"
          title="Description"
          type="textarea"
          value={p?.description}
        />
        <div className="pair">
          <Field
            name="email"
            title="Public email"
            type="email"
            value={p?.email}
          />
          <Field name="phone" title="Public phone" value={p?.phone} />
        </div>
        <div className="pair">
          <Field name="city" title="City" value={p?.city} />
          <Field name="areas" title="Service areas" value={p?.areas} />
        </div>
        <fieldset>
          <legend>Accepted supplies · choose at least one</legend>
          <div className="actions">
            {categories.map((k) => (
              <label className="tick" key={k}>
                <input
                  type="checkbox"
                  name={k}
                  defaultChecked={!p || p.categories.includes(k)}
                />
                {k}
              </label>
            ))}
          </div>
        </fieldset>
        <Field
          name="pickup"
          title="Home pickup available"
          options={["Yes", "No"]}
          value={p?.pickup === false ? "No" : "Yes"}
        />
        <Field
          name="general"
          title="Accept general donations"
          options={["Yes", "No"]}
          value={p?.general === false ? "No" : "Yes"}
        />
      </Form>
    </section>
  );
}
export function TeamLinks({ member }: { member?: User }) {
  const { user, open, send, busy } = useApp();
  if (!user.isOwner || user.demo) return null;
  return member ? (
    member.active ? (
      <button
        disabled={busy}
        onClick={() =>
          send(
            "team-links",
            { userId: member.id },
            "Have you verified this person's identity? Create a private 30-minute reset link?",
          )
        }
      >
        Create reset link
      </button>
    ) : null
  ) : (
    <button
      onClick={() =>
        open(
          "Invite coordinator",
          <Form path="team-links" submit="Create invitation">
            <Field name="name" title="Coordinator name" />
            <Field name="email" title="Email" type="email" />
          </Form>,
        )
      }
    >
      Invite coordinator
    </button>
  );
}
export function Applications({ kind }: { kind: "Volunteer" | "Shelter" }) {
  const { data, open } = useApp();
  const rows = data.users.filter((m) => m.role === kind && m.profile);
  function decide(m: User, decision: string, title: string) {
    open(
      title,
      <Form
        path={"applications/" + m.id}
        submit={title}
        build={(v) => ({
          ...v,
          version: m.version,
          decision,
          shelterId: v.shelterId || undefined,
        })}
      >
        {decision !== "APPROVED" ? (
          <Field name="reason" title="Reason" />
        ) : kind === "Shelter" ? (
          <>
            <p>
              Only grant access to an existing shelter after verifying the
              representative’s authority.
            </p>
            <Field
              name="shelterId"
              optional
              title="Authorised shelter"
              options={[
                ["", "Register a new shelter"],
                ...data.shelters
                  .filter((s) => s.active)
                  .map((s) => [s.id, s.name + " · " + s.address] as const),
              ]}
            />
          </>
        ) : (
          <p>Grant {m.name} access to collection and delivery tasks?</p>
        )}
      </Form>,
    );
  }
  return (
    <div className="stack">
      {!rows.length && <Empty>No applications yet.</Empty>}
      {rows.map((m) => (
        <section key={m.id} className="panel block stack">
          <div className="between">
            <h2>{m.name}</h2>
            <span className={"status " + m.approval}>{words(m.approval!)}</span>
          </div>
          <p>
            {m.email} · {date(m.createdAt)}
          </p>
          <div>
            {Object.entries(m.profile!)
              .filter(([, v]) => v !== "" && v != null)
              .map(([k, v]) => (
                <p key={k}>
                  {k.replace(/([A-Z])/g, " $1")} · {v}
                </p>
              ))}
          </div>
          {m.decision && (
            <p>
              Reviewed {date(m.decision.at)} · {m.decision.reason}
            </p>
          )}
          <div className="actions">
            {m.active && m.approval === "PENDING" && (
              <>
                <button
                  className="primary"
                  onClick={() => decide(m, "APPROVED", "Approve application")}
                >
                  Approve
                </button>
                <button
                  onClick={() =>
                    decide(m, "CHANGES_REQUESTED", "Request changes")
                  }
                >
                  Request changes
                </button>
                <button
                  onClick={() => decide(m, "REJECTED", "Reject application")}
                >
                  Reject
                </button>
              </>
            )}
            <Link to={"/users/" + m.id}>Manage account</Link>
          </div>
        </section>
      ))}
    </div>
  );
}

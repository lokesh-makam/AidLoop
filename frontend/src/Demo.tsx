import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { roles, type Role } from "../../shared/model";
import { api, Failure, useApp } from "./api";
const summaries = {
  Donor:
    "Offer supplies and follow their journey from collection to distribution.",
  Volunteer: "Claim pickups, collect donations and complete deliveries.",
  Coordinator:
    "Compare two ways to divide 12 gloves between shelters requesting 24. Review the split before reserving stock.",
  Shelter: "Request essential supplies and verify incoming deliveries.",
};
function useDemo() {
  return useMutation({
    mutationFn: async ({
      action,
      role,
      path,
    }: {
      action: string;
      role?: Role;
      path?: string;
    }) => {
      await api("demo/" + action, { role });
      window.location.replace(path ?? (role ? "/" + role.toLowerCase() : "/"));
    },
  });
}
export function DemoEntry() {
  const m = useDemo();
  return (
    <section className="stack">
      <h1>Explore AidLoop</h1>
      <p>
        Work with a fictional relief team in a private, two-hour workspace.
        Starting a demo replaces this browser’s current sign-in. Use fictional
        details only.
      </p>
      {m.error && <Failure error={m.error} />}
      <div className="split">
        {(["Donor", "Coordinator", "Volunteer", "Shelter"] as const).map(
          (role) => (
            <section className="panel stack block" key={role}>
              <h2>{role}</h2>
              <p>{summaries[role]}</p>
              <button
                className="primary"
                disabled={m.isPending}
                onClick={() => m.mutate({ action: "start", role })}
              >
                Explore as {role}
              </button>
            </section>
          ),
        )}
      </div>
      {m.isPending && <p role="status">Preparing your private workspace…</p>}
      <p>
        Start as Donor to follow the guided journey. For a short tour, choose
        Shelter and verify the prepared glove delivery.
      </p>
    </section>
  );
}
export function Banner() {
  const { user, busy } = useApp(),
    m = useDemo();
  const [show, set] = useState(
    () => sessionStorage.getItem("hide-guide") !== "1",
  );
  const q = useQuery({
    queryKey: ["guide", user.id],
    enabled: show,
    queryFn: () =>
      api<{
        n: number;
        role: Role;
        state: string;
        action: string;
        path: string;
        quick: string;
      }>("demo/guide"),
    refetchInterval: 10000,
  });
  const step = q.data,
    disabled = m.isPending || busy;
  return (
    <div className="demo-bar">
      <div className="actions">
        <b>Demo workspace — fictional data</b>
        <label>
          Switch role{" "}
          <select
            aria-label="Switch role"
            value={user.role}
            disabled={disabled}
            onChange={(e) =>
              m.mutate({ action: "switch", role: e.target.value as Role })
            }
          >
            {roles.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <button
          disabled={disabled}
          onClick={() => {
            if (confirm("Reset your fictional data?"))
              m.mutate({ action: "reset", role: user.role });
          }}
        >
          Reset demo
        </button>
        <button
          disabled={disabled}
          onClick={() => m.mutate({ action: "exit" })}
        >
          Exit demo
        </button>
        <button
          onClick={() => {
            sessionStorage.setItem("hide-guide", show ? "1" : "0");
            set(!show);
          }}
        >
          {show ? "Hide guide" : "Show guide"}
        </button>
      </div>
      {m.error && <Failure error={m.error} />}
      {show && q.error && <Failure error={q.error} />}
      {show && step && (
        <div className="actions">
          <b>
            Step {step.n}/10 · {step.role}
          </b>
          {step.action}
          {step.role === user.role ? (
            <Link to={step.path}>Open step →</Link>
          ) : (
            <button
              disabled={disabled}
              onClick={() =>
                m.mutate({ action: "switch", role: step.role, path: step.path })
              }
            >
              Continue as {step.role}
            </button>
          )}
          <small>{step.state}</small>
          {["Shelter", "Volunteer"].includes(user.role) && (
            <Link to={"/deliveries/" + step.quick}>
              Quick tour · glove delivery
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

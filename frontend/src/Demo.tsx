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
    "Inspect collected blankets and compare how to divide limited stock between shelters.",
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
      if (action !== "switch") sessionStorage.removeItem("hide-guide");
      window.location.replace(path ?? (role ? "/" + role.toLowerCase() : "/"));
    },
  });
}
export function DemoEntry({ currentRole }: { currentRole?: Role }) {
  const m = useDemo();
  return (
    <section className="stack">
      <h1>Explore Sahaay</h1>
      <p>
        {currentRole
          ? "Choose a role to continue in your current workspace. Your changes will be preserved."
          : "Join a fictional winter relief team in Delhi. No sign-in required. Your private workspace lasts two hours and replaces any sign-in in this browser. Use fictional details only."}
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
                onClick={() =>
                  m.mutate({ action: currentRole ? "switch" : "start", role })
                }
              >
                Explore as {role}
              </button>
            </section>
          ),
        )}
      </div>
      {m.isPending && <p role="status">Preparing your private workspace…</p>}
      <p>
        Start as Donor for a guided journey. Choose Coordinator to compare
        allocations, or Shelter to verify a delivery.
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

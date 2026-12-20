import { useState, type ReactNode } from "react";
import { Link, useLocation, useSearchParams, Navigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Menu,
  X,
  Eye,
  EyeOff,
  PackageOpen,
  HandHeart,
  House,
  Truck,
  ClipboardCheck,
  CheckCircle2,
  MapPin,
} from "lucide-react";
import {
  approved,
  joinRoles,
  registration,
  profiles,
  newPassword,
  remaining,
  priorities,
  label,
  type User,
  type Campaign,
  type Role,
} from "../../shared/model";
import type { publicProfile } from "../../backend/src/services/organisation";
import { api, Failure } from "./api";
import { Field } from "./Forms";
import { Brand } from "./Brand";
import { date, words } from "./format";
import { DemoEntry } from "./Demo";
export const home = (m: User) =>
  approved(m) ? "/" + m.role.toLowerCase() : "/application";
const join = {
  donor: [
    "Donate supplies",
    "I want to donate blankets, clothing or other essential supplies.",
  ],
  volunteer: [
    "Become a volunteer",
    "I want to help collect and distribute supplies.",
  ],
  shelter: [
    "Register a shelter",
    "I represent an organisation that needs supplies.",
  ],
};
const roles: Record<string, Role> = {
  donor: "Donor",
  shelter: "Shelter",
  volunteer: "Volunteer",
  admin: "Coordinator",
};
export const publicRoute = (path: string) =>
  /^\/(?:needs(?:\/[^/]+)?|how-it-works|demo|(?:login|register)(?:\/(?:donor|shelter|volunteer))?|admin\/login|forgot-password|reset-password)?$/.test(
    path,
  );
export const useProfile = () =>
  useQuery({
    queryKey: ["profile", "public"],
    staleTime: 30000,
    queryFn: () =>
      api<Awaited<ReturnType<typeof publicProfile>>>("public/organisation"),
  });
export const useNeeds = (id = "") =>
  useQuery({
    queryKey: ["needs", id],
    queryFn: () =>
      api<Campaign[]>(
        "public/needs" + (id ? "/" + encodeURIComponent(id) : ""),
      ),
    refetchInterval: 30000,
  });
export function Needs({
  id = "",
  compact = false,
  limit = 3,
  user,
}: {
  id?: string;
  compact?: boolean;
  limit?: number;
  user?: User | null;
}) {
  const [search, setSearch] = useState("");
  const q = useNeeds(id),
    org = useProfile();
  if (q.error) return <Failure error={q.error} retry={q.refetch} />;
  if (!q.data) return <p>Checking current needs…</p>;
  const visible = q.data
    .filter((c) =>
      [c.area, c.title, label(c)]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(!remaining(a)) - Number(!remaining(b)) ||
        priorities.indexOf(a.priority) - priorities.indexOf(b.priority) ||
        a.due.localeCompare(b.due),
    );
  return (
    <section className="panel needs">
      {!compact && !id && !!q.data.length && (
        <div className="need-search">
          <label>
            Find a need
            <input
              type="search"
              placeholder="Area, supply or size"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <span role="status">
            {visible.length} {visible.length === 1 ? "match" : "matches"}
          </span>
          {search && <button onClick={() => setSearch("")}>Clear</button>}
        </div>
      )}
      {compact && (
        <div className="heading">
          <h2>Current needs</h2>
          <Link to="/needs">View all →</Link>
        </div>
      )}
      {!q.data.length && (
        <div className="stack">
          <PackageOpen />
          <h2>No open appeals right now</h2>
          <p>
            {org.data?.profile?.general
              ? "General donations are welcome. Check accepted supplies before you offer."
              : "Check back for new requests or apply to volunteer."}
          </p>
          {org.data?.profile?.general && (
            <Link className="button" to="/donate">
              Make a general donation
            </Link>
          )}
        </div>
      )}
      {visible.slice(0, compact ? limit : undefined).map((c) => (
        <article key={c.id} className="stack">
          <div className="actions">
            <span className={"status " + c.priority}>{c.priority}</span>
            <span>
              {label(c)} · {c.area}
            </span>
          </div>
          <h2>
            <Link to={"/needs/" + c.id}>{c.title}</Link>
          </h2>
          {!compact && <p>{c.description}</p>}
          <div>
            <b>{remaining(c)} still needed</b> of {c.quantity} requested
            <progress
              aria-label="Accepted supplies"
              value={Math.min(c.quantity, c.accepted)}
              max={c.quantity}
            />
            <small>
              {c.offered} offered · {c.collected} collected · {c.accepted}{" "}
              accepted
            </small>
          </div>
          <div className="between">
            <small>
              By {date(c.due)}
              <br />
              Updated {date(c.updatedAt)}
            </small>
            {remaining(c) > 0 && (!user || user.role === "Donor") && (
              <Link className="button primary" to={"/donate?need=" + c.id}>
                Donate <ArrowRight />
              </Link>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
function Steps() {
  return (
    <section className="steps">
      <h2>How it works</h2>
      <ol>
        {(
          [
            [
              PackageOpen,
              "Offer supplies",
              "Tell us what you can give and its condition.",
            ],
            [
              Truck,
              "Arrange collection",
              "Choose home pickup or bring supplies to a receiving point.",
            ],
            [
              ClipboardCheck,
              "Inspect and prepare",
              "Our team counts, checks and sorts usable items.",
            ],
            [
              CheckCircle2,
              "Verify delivery",
              "Shelters confirm what arrived. Follow the outcome in My donations.",
            ],
          ] as const
        ).map(([Icon, title, body]) => (
          <li key={String(title)}>
            <Icon />
            <b>{String(title)}</b>
            <p>{String(body)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
function Welcome({ user }: { user: User | null }) {
  const org = useProfile(),
    p = org.data?.profile,
    i = org.data?.impact;
  return (
    <>
      <section className="welcome">
        <div className="intro stack">
          <div className="eyebrow">
            <MapPin />
            {p ? [p.name, p.city].join(" · ") : "Community relief"}
          </div>
          <h1>
            Give warmth.
            <br />
            <span>Follow its journey.</span>
          </h1>
          <p>
            Donate blankets, jackets and winter essentials. See what volunteers
            collect, what passes inspection and how much a shelter confirms
            receiving.
          </p>
          <div className="actions">
            <Link className="button primary" to="/needs">
              Donate supplies <ArrowRight />
            </Link>
            <Link className="button" to="/register/volunteer">
              Become a volunteer
            </Link>
          </div>
          <div className="actions">
            <Link to="/register/shelter">Request supplies for a shelter →</Link>
          </div>
        </div>
        <div className="winter-card">
          <img src="/winter-route.svg" width="560" height="164" alt="" />
          <Needs compact limit={1} user={user} />
        </div>
      </section>
      {org.error && <Failure error={org.error} retry={org.refetch} />}
      {i && (
        <dl className="impact">
          {[
            [i.delivered, "Units delivered"],
            [i.completed, "Completed deliveries"],
            [i.volunteers, "Active volunteers"],
          ].map(([n, text]) => (
            <div key={text}>
              <dt>{text}</dt>
              <dd>{Number(n).toLocaleString()}</dd>
            </div>
          ))}
        </dl>
      )}
      <Steps />
      {p && (
        <section className="split about">
          <div className="stack">
            <h2>{p.name}</h2>
            <p>{p.description}</p>
            <p>
              {p.city} · {p.areas}
            </p>
            <p>
              <a href={"mailto:" + p.email}>{p.email}</a> · {p.phone}
            </p>
          </div>
          <div>
            <h2>Accepted supplies</h2>
            <p>{p.categories.join(", ")}</p>
            {org.data?.warehouses.map((w) => (
              <p key={w.id}>
                <b>{w.name}</b> · {w.address}, {w.city} · {w.hours}
              </p>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
type Kind = (typeof joinRoles)[number];
function Details({ kind, m }: { kind: Kind; m?: User }) {
  const profile = m?.profile;
  const field = (
    name: string,
    title: string,
    optional = false,
    type = "text",
  ) => (
    <Field
      name={name}
      title={title}
      optional={optional}
      type={type}
      value={
        profile
          ? Object.entries(profile).find(([k]) => k === name)?.[1]
          : undefined
      }
    />
  );
  return (
    <>
      {kind === "shelter" && (
        <div className="pair">
          {field("shelterName", "Shelter name")}
          {field("shelterType", "Shelter type")}
        </div>
      )}
      {field("name", kind === "shelter" ? "Representative name" : "Full name")}
      <div className="pair">
        {field("phone", "Contact number", false, "tel")}
        {field("city", "City")}
      </div>
      {kind === "donor" ? (
        field("locality", "Locality", true)
      ) : kind === "volunteer" ? (
        <>
          {field("localities", "Preferred localities")}
          <div className="pair">
            {field("availability", "Availability", true)}
            {field("transport", "Transportation", true)}
          </div>
        </>
      ) : (
        <>
          {field("address", "Full address")}
          <div className="pair">
            {field("latitude", "Latitude", true, "number")}
            {field("longitude", "Longitude", true, "number")}
          </div>
          {field("information", "Additional information", true, "textarea")}
        </>
      )}
    </>
  );
}
const fields = (form: HTMLFormElement) =>
  Object.fromEntries(
    [...new FormData(form)].map(([k, v]) => [
      k,
      ["latitude", "longitude"].includes(k) ? (v ? Number(v) : undefined) : v,
    ]),
  );
function validate<T>(
  r:
    | { success: true; data: T }
    | {
        success: false;
        error: { issues: { path: PropertyKey[]; message: string }[] };
      },
) {
  if (!r.success) {
    const i = r.error.issues[0];
    throw Error([i.path.at(-1), i.message].filter(Boolean).join(" · "));
  }
  return r.data;
}
function Account({ path }: { path: string }) {
  const [show, toggle] = useState(false),
    [params] = useSearchParams();
  const signup = path.startsWith("/register"),
    forgot = path === "/forgot-password",
    reset = path === "/reset-password";
  const key = path === "/admin/login" ? "admin" : path.split("/")[2],
    kind = joinRoles.find((r) => r === key),
    role = roles[key];
  const next = params.get("next") ?? "";
  const suffix = next ? "?next=" + encodeURIComponent(next) : "";
  const mutation = useMutation({
    mutationFn: async (form: HTMLFormElement) => {
      const { email, password, confirm, ...profile } = fields(form);
      if (forgot || reset) {
        if (reset) {
          const value = validate(newPassword.safeParse({ password, confirm }));
          await api("auth/reset-password", {
            ...value,
            token: window.location.hash.slice(1),
          });
          history.replaceState(null, "", path);
        } else await api("auth/forgot-password", { email });
        return;
      }
      const user =
        signup && kind
          ? await api<User>(
              "auth/register/" + kind,
              validate(
                registration(kind).safeParse({
                  email,
                  password,
                  confirm,
                  profile,
                }),
              ),
            )
          : await api<User>("auth/login", { email, password });

      const safe =
        /^\/[a-z-]+(?:\/[\w-]+)?(?:\?[^#]*)?$/.test(next) &&
        !publicRoute(next.split("?")[0]);
      window.location.replace(approved(user) && safe ? next : home(user));
    },
  });
  if (signup && !kind)
    return (
      <section className="account stack">
        <h1>Create account</h1>
        {joinRoles.map((k, i) => {
          const Icon = [PackageOpen, HandHeart, House][i];
          return (
            <Link
              className="panel choice"
              key={k}
              to={"/register/" + k + suffix}
            >
              <Icon />
              <div>
                <b>{join[k][0]}</b>
                <p>{join[k][1]}</p>
              </div>
              <ArrowRight />
            </Link>
          );
        })}
        <Link to={"/login" + suffix}>Already registered? Sign in</Link>
        <Link to="/demo">Explore demo</Link>
      </section>
    );
  const title =
    signup && kind
      ? join[kind][0]
      : forgot
        ? "Recover your account"
        : reset
          ? "Set your password"
          : role
            ? role + " sign in"
            : "Welcome back";
  return (
    <section className="panel account stack">
      <h1>{title}</h1>
      {forgot ? (
        <p>
          Request help from the organisation. After verifying your identity, the
          owner can share a private reset link. No automatic email is sent.
        </p>
      ) : reset ? (
        <p>Use the private link shared by the owner.</p>
      ) : signup ? (
        <p>
          {kind === "donor"
            ? "Start offering supplies straight away."
            : "A coordinator will review your application before you can start."}
        </p>
      ) : (
        <p>
          {key === "admin"
            ? "Use your coordinator account or an invitation from the owner."
            : "Sign in to manage your relief work or create an account to get started."}
        </p>
      )}
      {mutation.isSuccess && (forgot || reset) ? (
        <p role="status">
          {forgot
            ? "If an account matches, the team has received your request."
            : "Password saved. Sign in with your new password."}
        </p>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!mutation.isPending) mutation.mutate(e.currentTarget);
          }}
        >
          {signup && kind && <Details kind={kind} />}
          {!reset && (
            <Field
              name="email"
              type="email"
              title={
                signup && kind === "shelter"
                  ? "Representative email"
                  : "Email address"
              }
            />
          )}
          {!forgot && (
            <>
              <label>
                Password{(signup || reset) && " · 12 characters minimum"}
                <span className="input">
                  <input
                    name="password"
                    autoComplete={
                      signup || reset ? "new-password" : "current-password"
                    }
                    type={show ? "text" : "password"}
                    minLength={signup || reset ? 12 : 1}
                    maxLength={128}
                    required
                  />
                  <button
                    type="button"
                    className="icon"
                    aria-label={show ? "Hide password" : "Show password"}
                    onClick={() => toggle(!show)}
                  >
                    {show ? <EyeOff /> : <Eye />}
                  </button>
                </span>
              </label>
              {signup || reset ? (
                <Field
                  name="confirm"
                  title="Confirm password"
                  type="password"
                />
              ) : (
                <Link to="/forgot-password">Forgot password?</Link>
              )}
            </>
          )}
          {mutation.error && <Failure error={mutation.error} />}
          <button className="primary" disabled={mutation.isPending}>
            {mutation.isPending
              ? "Please wait…"
              : reset
                ? "Save password"
                : forgot
                  ? "Request help"
                  : signup
                    ? "Create account"
                    : "Sign in"}
          </button>
        </form>
      )}
      {signup || forgot || reset ? (
        <Link to={"/login" + suffix}>Return to sign in</Link>
      ) : (
        key !== "admin" && (
          <Link to={(kind ? "/register/" + kind : "/register") + suffix}>
            Create account
          </Link>
        )
      )}
      <div className="between">
        <Link to="/">Return to homepage</Link>
        <Link to="/demo">Explore demo</Link>
      </div>
    </section>
  );
}
export function Status({ user }: { user: User }) {
  const cache = useQueryClient(),
    location = useLocation();
  const kind = user.role === "Volunteer" ? "volunteer" : "shelter";
  const q = useQuery({
    queryKey: ["messages", user.id],
    queryFn: () =>
      api<{ items: { id: string; message: string }[] }>("notifications"),
  });
  const mutation = useMutation({
    mutationFn: async (form?: HTMLFormElement) => {
      if (form)
        await api("application", {
          profile: validate<unknown>(profiles[kind].safeParse(fields(form))),
          version: user.version,
        });
      else await api("auth/logout", {});
      await cache.invalidateQueries({ queryKey: ["me"] });
    },
  });
  const denied = !["/application", "/notifications", "/profile"].includes(
    location.pathname,
  );
  return (
    <main className="account panel stack">
      <Brand />
      <h1>{denied ? "Access denied" : "Application status"}</h1>
      <p>
        {user.name} · {user.email}
      </p>
      <b>
        {user.role} · {words(user.approval!)}
      </b>
      <p>
        {user.decision?.reason ??
          "The organisation will review your application. Your assignments will be available after approval."}
      </p>
      {user.approval === "CHANGES_REQUESTED" && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate(e.currentTarget);
          }}
        >
          <Details kind={kind} m={user} />
          <button disabled={mutation.isPending}>Resubmit application</button>
        </form>
      )}
      {q.data?.items.map((n) => (
        <small key={n.id}>{n.message}</small>
      ))}
      {mutation.error && <Failure error={mutation.error} />}
      <button onClick={() => void cache.invalidateQueries()}>
        Check status
      </button>
      <button onClick={() => mutation.mutate(undefined)}>Sign out</button>
    </main>
  );
}
export function Public({ user }: { user: User | null }) {
  const { pathname: path } = useLocation(),
    [open, set] = useState(false);
  let page: ReactNode;
  if (path === "/") page = <Welcome user={user} />;
  else if (path.startsWith("/needs"))
    page = (
      <div className="stack">
        <h1>Current needs</h1>
        <Needs id={path.split("/")[2]} user={user} />
      </div>
    );
  else if (path === "/how-it-works")
    page = (
      <>
        <h1>From donation to verified delivery</h1>
        <Steps />
        <Link to="/needs">See current needs →</Link>
      </>
    );
  else if (path === "/demo") page = <DemoEntry />;
  else if (user && path !== "/reset-password")
    return <Navigate to={home(user)} replace />;
  else page = <Account path={path} />;
  return (
    <div
      className="public"
      onKeyDown={(e) => {
        if (e.key === "Escape") set(false);
      }}
    >
      <header>
        <div className="frame between">
          <Link to="/">
            <Brand />
          </Link>
          <button
            className="mobile"
            aria-label="Menu"
            aria-expanded={open}
            onClick={() => set(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
          <nav className={open ? "open" : ""}>
            <Link to="/needs">Current needs</Link>
            <Link to="/how-it-works">How it works</Link>
            <Link to="/register/volunteer">Volunteer</Link>
            {user ? (
              <>
                <Link to={home(user)}>Dashboard</Link>
                <Link to="/profile">My account</Link>
              </>
            ) : (
              <Link to="/login">Sign in</Link>
            )}
            <Link className="button" to="/demo">
              Explore demo
            </Link>
          </nav>
        </div>
      </header>
      <main className="frame">{page}</main>
    </div>
  );
}

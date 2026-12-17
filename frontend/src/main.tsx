import { useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, useNavigate } from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
} from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";
import { login, type User } from "../../shared/model";
import { api, HttpError, Failure, Provider, type Data } from "./api";
import { Shell } from "./Shell";
const cache = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: true } },
});
import { Brand } from "./Brand";
function Login() {
  const navigate = useNavigate();
  const [show, setShow] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(login) });
  const mutation = useMutation({
    mutationFn: (input: unknown) => api<User>("auth/login", input),
    onSuccess: (user) => {
      navigate("/", { replace: true });
      cache.removeQueries({ queryKey: ["records"] });
      cache.setQueryData(["me"], user);
    },
  });
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => api<{ ready: boolean; setup: boolean }>("health"),
  });
  return (
    <div className="signin">
      <main>
        <Brand />
        <section className="panel">
          <h1>Welcome back</h1>
          <p>Sign in to coordinate winter relief.</p>
          <form
            className="stack"
            onSubmit={handleSubmit((v) => mutation.mutate(v))}
          >
            {mutation.error && <Failure error={mutation.error} />}
            <label>
              Email address
              <span className="input">
                <Mail />
                <input
                  {...register("email")}
                  type="email"
                  placeholder="you@organisation.org"
                  autoComplete="username"
                  required
                />
              </span>
              {errors.email && <small>Enter a valid email address.</small>}
            </label>
            <label>
              Password
              <span className="input">
                <LockKeyhole />
                <input
                  type={show ? "text" : "password"}
                  {...register("password")}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="icon"
                  aria-label={show ? "Hide password" : "Show password"}
                  onClick={() => setShow(!show)}
                >
                  {show ? <EyeOff /> : <Eye />}
                </button>
              </span>
            </label>
            <button className="primary" disabled={mutation.isPending}>
              {mutation.isPending ? "Signing in…" : "Sign in"}
              <ArrowRight />
            </button>
          </form>
        </section>
        {health.error ? (
          <Failure error={health.error} retry={health.refetch} />
        ) : health.data?.setup ? (
          <p>
            First time here? Run <code>npm run setup</code> in AidLoop.
          </p>
        ) : (
          <p>Need access? Contact your coordinator.</p>
        )}
      </main>
    </div>
  );
}
function Workspace({ user }: { user: User }) {
  const q = useQuery({
    queryKey: ["records", user.id],
    queryFn: () => api<Data>("dashboard"),
    refetchInterval: 20000,
  });
  if (q.error instanceof HttpError && q.error.status === 401) return <Login />;
  if (!q.data)
    return (
      <div className="loading">
        {q.error ? (
          <Failure error={q.error} retry={q.refetch} />
        ) : (
          "Loading workspace…"
        )}
      </div>
    );
  return (
    <Provider user={user} data={q.data}>
      {q.error && <Failure error={q.error} retry={q.refetch} />}
      <Shell />
    </Provider>
  );
}
function App() {
  const q = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api<User | null>("auth/session");
      } catch (e) {
        if (e instanceof HttpError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60000,
  });
  if (q.isPending) return <div className="loading">Opening Blanket Run…</div>;
  if (q.error) return <Failure error={q.error} retry={q.refetch} />;
  return q.data ? <Workspace key={q.data.id} user={q.data} /> : <Login />;
}
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <QueryClientProvider client={cache}>
      <App />
    </QueryClientProvider>
  </BrowserRouter>,
);

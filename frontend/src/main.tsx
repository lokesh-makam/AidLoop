import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, useLocation, Navigate } from "react-router-dom";
import { Public, publicRoute, Status, home } from "./Public";
import { approved, type User } from "../../shared/model";
import { createRoot } from "react-dom/client";

import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import "@fontsource-variable/inter";
import "./style.css";
import { api, HttpError, Failure, Provider, type Data } from "./api";
const Shell = lazy(async () => {
  try {
    const { Shell } = await import("./Shell");
    return { default: Shell };
  } catch {
    return {
      default: () => (
        <Failure
          error={
            new Error(
              "Unable to load the workspace. Check your connection and reload.",
            )
          }
          retry={() => window.location.reload()}
        />
      ),
    };
  }
});
const cache = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: true } },
});
function Workspace({ user }: { user: User }) {
  const q = useQuery({
    queryKey: ["records", user.id],
    queryFn: () => api<Data>("dashboard"),
    refetchInterval: 20000,
  });
  const client = useQueryClient();
  const expired = q.error instanceof HttpError && q.error.status === 401;
  useEffect(() => {
    if (expired) {
      client.setQueryData(["me"], null);
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
    }
  }, [client, expired]);
  if (expired) return <p>Session expired…</p>;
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
      <Suspense fallback={<div className="loading">Opening workspace…</div>}>
        <Shell />
      </Suspense>
    </Provider>
  );
}
function App() {
  const { pathname, search } = useLocation();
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
    refetchInterval: 20000,
  });
  if (q.isPending) return <div className="loading">Opening AidLoop…</div>;
  if (q.error) return <Failure error={q.error} retry={q.refetch} />;
  const user = q.data;
  if (publicRoute(pathname)) return <Public user={user} key={pathname} />;
  if (!user) {
    const login: Record<string, string> = {
      donor: "/login/donor",
      donate: "/login/donor",
      volunteer: "/login/volunteer",
      shelter: "/login/shelter",
      coordinator: "/admin/login",
    };
    return (
      <Navigate
        replace
        to={
          (login[pathname.split("/")[1]] ?? "/login") +
          "?next=" +
          encodeURIComponent(pathname + search)
        }
      />
    );
  }
  if (!approved(user)) return <Status user={user} />;
  if (pathname === "/application") return <Navigate to={home(user)} replace />;
  return <Workspace key={user.id} user={user} />;
}
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <QueryClientProvider client={cache}>
      <App />
    </QueryClientProvider>
  </BrowserRouter>,
);

import { useNavigate } from "react-router-dom";
import {
  createContext,
  useContext,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X, AlertCircle, CheckCircle2 } from "lucide-react";
import type { User, Records, Resource, Pickup } from "../../shared/model";
export type Data = { [K in Resource]: Records[K][] } & {
  receipts: Pickup[];
  liveUpdates?: boolean;
};
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  body?: unknown,
  key = crypto.randomUUID() as string,
): Promise<T> {
  const response = await fetch(
    "/api/" + path,
    body === undefined
      ? { signal: AbortSignal.timeout(30000) }
      : {
          signal: AbortSignal.timeout(30000),
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Blanket-Run": "1",
            "Idempotency-Key": key,
          },
          body: JSON.stringify(body),
        },
  );
  const result = await response.json().catch(() => {
    throw Error("API unavailable. Check the server and try again.");
  });
  if (
    response.status === 409 &&
    result?.processed === true &&
    !result.regenerate
  )
    return { processed: true, id: result.id } as T;
  if (!response.ok)
    throw new HttpError(
      response.status,
      typeof result?.error === "string"
        ? result.error
        : "Unable to complete request.",
    );
  if (
    (path === "dashboard" &&
      ![
        "pickups",
        "collection-points",
        "requests",
        "shelters",
        "inventory",
        "movements",
        "deliveries",
        "allocations",
        "discrepancies",
        "users",
        "audit",
        "notifications",
      ].every((k) => Array.isArray(result?.[k]))) ||
    (path === "allocations/recommend" && !Array.isArray(result)) ||
    (result === null && path !== "auth/session") ||
    (result !== null && typeof result !== "object") ||
    (result &&
      ["auth/session", "auth/login"].includes(path) &&
      (!result.id ||
        !["Coordinator", "Volunteer", "Shelter", "Donor"].includes(
          result.role,
        )))
  )
    throw Error("Invalid API response. Retry or check the API server.");
  return result;
}
export function Failure({
  error,
  retry,
}: {
  error: Error;
  retry?: () => void;
}) {
  return (
    <div role="alert" className="error">
      <AlertCircle size={17} />
      {error.message}
      {retry && (
        <button type="button" onClick={retry}>
          {error instanceof HttpError && error.status === 409
            ? "Refresh records"
            : "Retry"}
        </button>
      )}
    </div>
  );
}
type Workspace = {
  data: Data;
  user: User;
  busy: boolean;
  send: (path: string, body?: unknown, question?: string) => void;
  open: (title: string, content: ReactNode) => void;
};
const Context = createContext<Workspace | null>(null);
export const useApp = () => useContext(Context)!;
function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header className="flex items-center justify-between">
        <h2>{title}</h2>
        <button className="icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Provider({
  data,
  user,
  children,
}: Pick<Workspace, "data" | "user"> & { children: ReactNode }) {
  const cache = useQueryClient();
  const nav = useNavigate();
  const [dialog, setDialog] = useState<{
    title: string;
    content: ReactNode;
  } | null>(null);
  const [success, setSuccess] = useState("");
  const [error, setError] = useState<Error>();
  // Keep only a digest and UUID in this signed-in workspace until the outcome is known.
  const pending = useRef(new Map<string, string>());
  async function submit({ path, body }: { path: string; body: unknown }) {
    const payload = JSON.stringify([path, body]);
    const digest = Array.from(
      new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(payload),
        ),
      ),
    ).join(".");
    // Keep credential and confirmation operations out of browser storage.
    const persistent =
      !path.startsWith("auth/") &&
      !path.endsWith("/confirm") &&
      !path.startsWith("users");
    const index = "aidloop:pending:" + user.id + ":" + digest;
    let stored: string | null = null;
    if (persistent) {
      try {
        stored = sessionStorage.getItem(index);
      } catch {
        /* Storage may be disabled. The in-memory map still protects retries. */
      }
    }
    const key = pending.current.get(digest) ?? stored ?? crypto.randomUUID();
    pending.current.set(digest, key);
    if (persistent) {
      try {
        sessionStorage.setItem(index, key);
      } catch {
        /* Keep retrying within this page. */
      }
    }
    const settled = () => {
      pending.current.delete(digest);
      if (persistent) {
        try {
          sessionStorage.removeItem(index);
        } catch {
          /* Storage unavailable. */
        }
      }
    };
    for (let attempt = 0; ; attempt++) {
      try {
        const value = await api<{
          id?: string;
          token?: string;
          code?: string;
          expires?: number;
          processed?: boolean;
        }>(path, body, key);
        settled();
        return value;
      } catch (err) {
        if (err instanceof HttpError && err.status < 500) {
          settled();
          throw err;
        }
        if (attempt || path.startsWith("auth/"))
          throw Error(
            "Response interrupted. Retry the same submission to check whether it was saved.",
          );
      }
    }
  }
  const mutation = useMutation({
    mutationFn: submit,
    onSuccess: async (result, { path }) => {
      setError(undefined);
      if (path.startsWith("auth/")) {
        window.location.replace("/login");
        return;
      }
      if (result.token) {
        const link = window.location.origin + "/reset-password#" + result.token;
        setDialog({
          title: "Private account link",
          content: (
            <div className="stack">
              <p>
                Verify the recipient and share this link privately. It works
                once and expires {new Date(result.expires!).toLocaleString()}.
                No email was sent.
              </p>
              <label>
                Account link
                <input
                  readOnly
                  value={link}
                  onFocus={(e) => e.target.select()}
                />
              </label>
              <button
                onClick={async (e) => {
                  const el = e.currentTarget;
                  try {
                    await navigator.clipboard.writeText(link);
                    el.textContent = "Copied";
                  } catch {
                    el.textContent = "Select and copy the link above";
                  }
                }}
              >
                Copy link
              </button>
            </div>
          ),
        });
      } else if (result.code)
        setDialog({
          title: "Delivery confirmation",
          content: (
            <div className="stack">
              <p>
                Give this code to the assigned volunteer after checking the
                supplies. It is shown only once.
              </p>
              <strong className="code">{result.code}</strong>
              <p>
                Expires at {new Date(result.expires!).toLocaleTimeString()}. A
                new code invalidates the previous one.
              </p>
            </div>
          ),
        });
      else {
        setDialog(null);
        setSuccess(
          result.processed
            ? "Already saved · records refreshed"
            : "Changes saved",
        );
      }
      if (path === "offers" && result.id)
        nav("/offers/" + result.id + "?submitted=1", { replace: true });
      await cache.invalidateQueries({
        predicate: (q) =>
          q.queryKey[0] === "records" ||
          (!path.startsWith("notifications/") &&
            [
              "recommendations",
              "history",
              "timeline",
              "offers",
              "needs",
              "profile",
              "campaigns",
              "tracking",
              "guide",
              "batches",
            ].includes(String(q.queryKey[0]))),
      });
    },
    onError: (err) => {
      if (err instanceof HttpError && err.status === 401) {
        cache.setQueryData(["me"], null);
        cache.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
      } else {
        setError(err);
        if (err instanceof HttpError && err.status === 409)
          void cache.invalidateQueries();
      }
    },
  });
  useEffect(() => {
    if (success) {
      const timer = setTimeout(() => setSuccess(""), 3200);
      return () => clearTimeout(timer);
    }
  }, [success]);
  useEffect(() => {
    if (error && dialog)
      document
        .querySelector("dialog [role=alert]")
        ?.scrollIntoView({ block: "nearest" });
  }, [error, dialog]);
  const submitting = useRef(false);
  const busy = mutation.isPending;
  function open(title: string, content: ReactNode) {
    setError(undefined);
    setDialog({ title, content });
  }
  function send(path: string, body: unknown = {}, question?: string) {
    if (submitting.current || busy || (question && !window.confirm(question)))
      return;
    setError(undefined);
    setSuccess("");
    submitting.current = true;
    mutation.mutate(
      { path, body },
      {
        onSettled: () => {
          submitting.current = false;
        },
      },
    );
  }
  return (
    <Context.Provider value={{ user, data, open, send, busy }}>
      {error && !dialog && (
        <div className="toast">
          <Failure
            error={error}
            retry={
              error instanceof HttpError && error.status === 409
                ? () => void cache.invalidateQueries({ queryKey: ["records"] })
                : undefined
            }
          />
          <button onClick={() => setError(undefined)} aria-label="Dismiss">
            <X />
          </button>
        </div>
      )}
      {success && (
        <div role="status" className="toast">
          <CheckCircle2 />
          {success}
        </div>
      )}
      {children}
      {dialog && (
        <Modal
          title={dialog.title}
          close={() => {
            if (!busy) {
              setDialog(null);
              setError(undefined);
            }
          }}
        >
          {error && (
            <Failure
              error={error}
              retry={
                error instanceof HttpError && error.status === 409
                  ? () => void cache.invalidateQueries()
                  : undefined
              }
            />
          )}
          {dialog.content}
        </Modal>
      )}
    </Context.Provider>
  );
}

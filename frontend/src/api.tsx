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
import type { User, Records, Resource } from "../../shared/model";
export type Data = { [K in Resource]: Records[K][] };
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Blanket-Run": "1",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify(body),
        },
  );
  const result = await response.json().catch(() => {
    throw Error("API unavailable. Check the server and try again.");
  });
  if (!response.ok)
    throw new HttpError(
      response.status,
      result.error || "Unable to complete request.",
    );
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
      {retry && <button onClick={retry}>Retry</button>}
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
  const [dialog, setDialog] = useState<{
    title: string;
    content: ReactNode;
  } | null>(null);
  const [success, setSuccess] = useState("");
  const [error, setError] = useState<Error>();
  const mutation = useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) =>
      api<{ code?: string; expires?: number }>(path, body),
    onSuccess: async (result, { path }) => {
      setError(undefined);
      if (path.startsWith("auth/")) {
        cache.setQueryData(["me"], null);
        cache.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
        return;
      }
      if (result.code)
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
        setSuccess("Changes saved");
      }
      await cache.invalidateQueries();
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
  const busy = mutation.isPending;
  function open(title: string, content: ReactNode) {
    setError(undefined);
    setDialog({ title, content });
  }
  function send(path: string, body: unknown = {}, question?: string) {
    if (busy || (question && !window.confirm(question))) return;
    setError(undefined);
    setSuccess("");
    mutation.mutate({ path, body });
  }
  return (
    <Context.Provider value={{ user, data, open, send, busy }}>
      {error && !dialog && (
        <div className="toast">
          <Failure error={error} />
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
          {error && <Failure error={error} />}
          {dialog.content}
        </Modal>
      )}
    </Context.Provider>
  );
}

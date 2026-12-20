import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Radio, RefreshCw, WifiOff } from "lucide-react";
import type { User } from "../../shared/model";
import { useApp } from "./api";

export function Updates() {
  const { data, user } = useApp();
  const cache = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const onNetwork = () => {
      if (!navigator.onLine) setConnected(false);
      setOnline(navigator.onLine);
    };
    window.addEventListener("online", onNetwork);
    window.addEventListener("offline", onNetwork);
    return () => {
      window.removeEventListener("online", onNetwork);
      window.removeEventListener("offline", onNetwork);
    };
  }, []);
  useEffect(() => {
    if (!data.liveUpdates || !window.EventSource || !online) return;
    const stream = new EventSource("/api/updates");
    let timer: number | undefined;
    let closed = false;
    const refresh = () => {
      if (timer !== undefined) return;
      timer = window.setTimeout(async () => {
        timer = undefined;
        // Never interrupt an in-flight submit. Its own refresh can race a second writer.
        if (cache.isMutating()) return refresh();
        // A coordinator may have revoked this session in the same transaction.
        await cache.refetchQueries({ queryKey: ["me"], exact: true });
        if (closed || cache.getQueryState(["me"])?.status !== "success") return;
        if (cache.getQueryData<User | null>(["me"])?.id !== user.id) {
          cache.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
          return;
        }
        void cache.invalidateQueries({
          predicate: (q) => q.queryKey[0] !== "me",
        });
      }, 350);
    };
    stream.onopen = () => {
      setConnected(true);
      refresh();
    };
    stream.onmessage = refresh;
    stream.onerror = () => setConnected(false);
    return () => {
      closed = true;
      window.clearTimeout(timer);
      stream.close();
    };
  }, [cache, data.liveUpdates, online, user.id]);
  const failed = cache.getQueryState(["records", user.id])?.status === "error";
  const live = online && connected && !failed;
  const Icon = !online ? WifiOff : live ? Radio : RefreshCw;
  return (
    <button
      className={"sync" + (live ? " connected" : "")}
      disabled={!online}
      onClick={() => void cache.invalidateQueries()}
      title={online ? "Refresh workspace" : "Reconnect to refresh assignments"}
    >
      <Icon />
      {!online ? "Offline" : failed ? "Retry" : live ? "Live" : "Refresh"}
    </button>
  );
}

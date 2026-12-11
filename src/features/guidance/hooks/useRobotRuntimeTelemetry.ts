import { useCallback, useEffect, useRef, useState } from "react";
import { bookGuidanceApi, RobotRuntime } from "../api/bookGuidance.api";
import { signalRClient } from "@/platform/realtime";

const DISCONNECTED_POLL_MS = 2_000;
const CONNECTED_FALLBACK_POLL_MS = 15_000;

export function useRobotRuntimeTelemetry(execution_mode: string): {
  runtime: RobotRuntime | null;
  realtimeConnected: boolean;
  refreshRuntime: () => Promise<RobotRuntime | null>;
} {
  const [runtime, setRuntime] = useState<RobotRuntime | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const polling = useRef(false);
  const subscribing = useRef(false);
  const lastRestRefreshAt = useRef(0);

  const refreshRuntime = useCallback(async (): Promise<RobotRuntime | null> => {
    if (polling.current) return null;
    polling.current = true;
    lastRestRefreshAt.current = Date.now();
    try {
      const latest = await bookGuidanceApi.getRuntime(execution_mode);
      if (latest.id === execution_mode) setRuntime(latest);
      return latest;
    } catch {
      setRuntime((current) => current?.id === execution_mode ? { ...current, connected: false, stale: true } : current);
      return null;
    } finally {
      polling.current = false;
    }
  }, [execution_mode]);

  useEffect(() => {
    let mounted = true;
    const acceptSnapshot = (snapshot: RobotRuntime) => {
      if (snapshot.id !== execution_mode) return;
      setRuntime(snapshot);
      setRealtimeConnected(true);
    };
    const unsubscribeTelemetry = signalRClient.on("RobotTelemetryUpdated", (snapshot) => acceptSnapshot(snapshot as RobotRuntime));
    const unsubscribeConnection = signalRClient.on("RuntimeConnectionChanged", (snapshot) => acceptSnapshot(snapshot as RobotRuntime));

    const subscribe = async () => {
      if (subscribing.current) return;
      subscribing.current = true;
      try {
        await signalRClient.subscribeRuntime(execution_mode);
        if (mounted) setRealtimeConnected(signalRClient.getConnection()?.state === "Connected");
      } catch {
        if (mounted) setRealtimeConnected(false);
      } finally {
        subscribing.current = false;
      }
    };

    const refresh = () => {
      if (!mounted) return;
      const connected = signalRClient.getConnection()?.state === "Connected";
      setRealtimeConnected(connected);
      if (!connected) {
        void subscribe();
        void refreshRuntime();
      } else if (Date.now() - lastRestRefreshAt.current >= CONNECTED_FALLBACK_POLL_MS) {
        void refreshRuntime();
      }
    };

    const initialRefresh = setTimeout(() => {
      void refreshRuntime();
      void subscribe();
    }, 0);
    const timer = setInterval(refresh, DISCONNECTED_POLL_MS);
    return () => {
      mounted = false;
      clearTimeout(initialRefresh);
      clearInterval(timer);
      unsubscribeTelemetry();
      unsubscribeConnection();
      void signalRClient.unsubscribeRuntime(execution_mode).catch(() => {});
    };
  }, [execution_mode, refreshRuntime]);

  return { runtime, realtimeConnected, refreshRuntime };
}

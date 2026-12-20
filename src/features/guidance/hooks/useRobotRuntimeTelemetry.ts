import { useCallback, useEffect, useState } from "react";
import { mobileApi, type MobileContextData } from "@/services/api/mobileApi";
import { mobileAuthService } from "@/services/auth/mobileAuthService";
import { signalRClient } from "@/platform/realtime";
import type { RobotRuntime } from "../types/guidance.types";

function mapContextToRuntime(ctx: MobileContextData): RobotRuntime {
  const connected = ctx.connectionState?.toUpperCase() === "ONLINE";
  return {
    id: ctx.robotId,
    displayName: ctx.robotName,
    kind: "ROBOT",
    connected,
    stale: !connected,
    armed: true,
    telemetry: {
      timestamp: new Date().toISOString(),
      pose: { x: 0, y: 0, yaw: 0 },
      localizationState: ctx.localizationState || "UNLOCALIZED",
      navigationState: "IDLE",
      battery: ctx.battery ?? undefined,
      activeMapId: ctx.activeMapId,
    },
  };
}

export function useRobotRuntimeTelemetry(requestedRobotId?: string): {
  runtime: RobotRuntime | null;
  context: MobileContextData | null;
  realtimeConnected: boolean;
  refreshRuntime: () => Promise<RobotRuntime | null>;
} {
  const [context, setContext] = useState<MobileContextData | null>(null);
  const [runtime, setRuntime] = useState<RobotRuntime | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);

  const refreshRuntime = useCallback(async (): Promise<RobotRuntime | null> => {
    try {
      const ctx = await mobileApi.getContext();
      setContext(ctx);
      const mapped = mapContextToRuntime(ctx);
      setRuntime((prev) => ({
        ...mapped,
        telemetry: {
          ...mapped.telemetry!,
          pose: prev?.telemetry?.pose ?? mapped.telemetry!.pose,
          plannedPath: prev?.telemetry?.plannedPath ?? null,
          navigationState: prev?.telemetry?.navigationState ?? "IDLE",
        },
      }));
      return mapped;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    let subscribedRobotId =
      requestedRobotId && requestedRobotId !== "real" ? requestedRobotId : "";
    let subscribedMapId = "";

    const unsubTelemetry = signalRClient.on("RobotTelemetryUpdated", (payload) => {
      if (!mounted) return;
      if (subscribedRobotId && payload.robotId !== subscribedRobotId) return;
      setRealtimeConnected(true);
      setRuntime((prev) => ({
        id: payload.robotId,
        displayName: prev?.displayName ?? "LibBot",
        kind: "ROBOT",
        connected: true,
        stale: false,
        armed: true,
        telemetry: {
          timestamp: new Date().toISOString(),
          pose: payload.pose ?? prev?.telemetry?.pose ?? { x: 0, y: 0, yaw: 0 },
          localizationState: payload.localizationState ?? prev?.telemetry?.localizationState ?? "UNLOCALIZED",
          navigationState: payload.navigationState ?? prev?.telemetry?.navigationState ?? "IDLE",
          activeGoalId: payload.activeGoalId ?? null,
          plannedPath: payload.plannedPath ?? null,
          battery: payload.battery ?? prev?.telemetry?.battery ?? null,
          activeMapId: payload.activeMapId ?? prev?.telemetry?.activeMapId ?? null,
        },
      }));
    });

    const unsubSession = signalRClient.on("RobotSessionUpdated", (payload) => {
      if (!mounted) return;
      if (subscribedRobotId && payload.robotId !== subscribedRobotId) return;
      const connected = payload.connectionState?.toUpperCase() === "ONLINE";
      setRuntime((prev) => ({
        id: payload.robotId,
        displayName: prev?.displayName ?? "LibBot",
        kind: "ROBOT",
        connected,
        stale: !connected,
        armed: true,
        telemetry: {
          timestamp: new Date().toISOString(),
          pose: payload.latestTelemetry?.pose ?? prev?.telemetry?.pose ?? { x: 0, y: 0, yaw: 0 },
          localizationState: payload.localizationState ?? prev?.telemetry?.localizationState ?? "UNLOCALIZED",
          navigationState: payload.latestTelemetry?.navigationState ?? prev?.telemetry?.navigationState ?? "IDLE",
          activeGoalId: payload.latestTelemetry?.activeGoalId ?? prev?.telemetry?.activeGoalId ?? null,
          plannedPath: payload.latestTelemetry?.plannedPath ?? prev?.telemetry?.plannedPath ?? null,
          battery: payload.batteryPct ?? prev?.telemetry?.battery ?? null,
          activeMapId: payload.reportedActiveMapId ?? payload.desiredActiveMapId ?? prev?.telemetry?.activeMapId ?? null,
        },
      }));
    });

    void (async () => {
      const creds = await mobileAuthService.getStoredDevice();
      if (!mounted || !creds) return;
      subscribedRobotId = subscribedRobotId || creds.robotId;

      const ctx = await mobileApi.getContext().catch(() => null);
      if (!mounted) return;
      if (ctx) {
        setContext(ctx);
        setRuntime(mapContextToRuntime(ctx));
        if (ctx.activeMapId) subscribedMapId = ctx.activeMapId;
      }

      try {
        await signalRClient.subscribeRobot(subscribedRobotId);
        if (subscribedMapId) {
          await signalRClient.subscribeMap(subscribedMapId);
        }
        if (mounted) {
          setRealtimeConnected(signalRClient.getConnection()?.state === "Connected");
        }
      } catch {
        if (mounted) setRealtimeConnected(false);
      }
    })();

    return () => {
      mounted = false;
      unsubTelemetry();
      unsubSession();
      if (subscribedRobotId) {
        void signalRClient.unsubscribeRobot(subscribedRobotId).catch(() => {});
      }
      if (subscribedMapId) {
        void signalRClient.unsubscribeMap(subscribedMapId).catch(() => {});
      }
    };
  }, [requestedRobotId]);

  return { runtime, context, realtimeConnected, refreshRuntime };
}

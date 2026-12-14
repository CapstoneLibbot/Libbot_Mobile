import { useEffect, useRef } from "react";
import { speakAnnouncement } from "voice-audio";
import { useKioskStore } from "@/core/state";
import { signalRClient } from "@/platform/realtime";
import { bookGuidanceApi } from "../api/bookGuidance.api";
import {
  type ExternalRobotActivity,
  mapStepToRobotUI,
} from "../domain/robotActivityMapper";

const TERMINAL_STATUSES = new Set([
  "completed",
  "cancelled",
  "failed",
  "succeeded",
]);

const TELEMETRY_GOAL_PREFIX = "telemetry-goal:";

function isTerminalStatus(raw?: string | null): boolean {
  if (!raw) return false;
  return TERMINAL_STATUSES.has(raw.trim().toLowerCase());
}

/**
 * Mount once in KioskLayout to sync SignalR job & telemetry events into kioskStore
 * and automatically speak SPEAKER_TTS notifications for external workflows.
 */
export function useGlobalRobotActivitySync(): void {
  const activeGuidanceJobId = useKioskStore(
    (state) => state.activeGuidanceSession?.jobId ?? state.activeJobId,
  );
  const activeGuidanceJobIdRef = useRef<string | null>(activeGuidanceJobId);
  const setExternalRobotActivity = useKioskStore(
    (state) => state.setExternalRobotActivity,
  );
  const spokenKeysRef = useRef<Set<string>>(new Set());

  // Keep ref in sync and clear externalRobotActivity if it was tracking our own guidance job
  useEffect(() => {
    activeGuidanceJobIdRef.current = activeGuidanceJobId;
    if (!activeGuidanceJobId) return;
    const curr = useKioskStore.getState().externalRobotActivity;
    if (
      curr &&
      (curr.jobId === activeGuidanceJobId || curr.jobId.startsWith(TELEMETRY_GOAL_PREFIX))
    ) {
      setExternalRobotActivity(null);
    }
  }, [activeGuidanceJobId, setExternalRobotActivity]);

  useEffect(() => {
    let mounted = true;
    void signalRClient
      .subscribeRuntime("real")
      .catch(() => signalRClient.connect().catch(() => {}));

    const clearIfMatching = (jobId: string) => {
      const curr = useKioskStore.getState().externalRobotActivity;
      if (curr?.jobId === jobId) {
        setExternalRobotActivity(null);
      }
    };

    const isOwnGuidanceJob = (jobId?: string | null) => {
      const ownId = activeGuidanceJobIdRef.current;
      return Boolean(ownId && jobId && jobId === ownId);
    };

    const unsubStep = signalRClient.on("JobStepChanged", (payload) => {
      if (!mounted) return;
      if (isOwnGuidanceJob(payload.jobId)) {
        return;
      }

      const statusUpper = String(payload.status ?? "").toUpperCase();
      const stepType = (payload.currentStepType ?? "").toUpperCase() || null;
      const result =
        payload.result && typeof payload.result === "object"
          ? (payload.result as Record<string, unknown>)
          : null;

      if (
        statusUpper === "STEP_COMPLETED" &&
        stepType === "NOTIFY" &&
        result &&
        typeof result.message === "string" &&
        result.message.trim()
      ) {
        const channel =
          typeof result.channel === "string"
            ? result.channel.toUpperCase()
            : "SPEAKER_TTS";
        if (channel === "SPEAKER_TTS") {
          const dedupKey =
            payload.stepRunId ||
            `${payload.jobId}:${payload.currentStep ?? payload.step ?? ""}:${result.message}`;
          if (!spokenKeysRef.current.has(dedupKey)) {
            spokenKeysRef.current.add(dedupKey);
            if (spokenKeysRef.current.size > 100) {
              spokenKeysRef.current.clear();
              spokenKeysRef.current.add(dedupKey);
            }
            void speakAnnouncement(result.message.trim()).catch(() => {});
          }
        }
      }

      if (
        isTerminalStatus(statusUpper) ||
        (statusUpper === "STEP_COMPLETED" && stepType === "END")
      ) {
        clearIfMatching(payload.jobId);
        return;
      }

      const rawMessage =
        result && typeof result.message === "string" ? result.message.trim() : null;
      setExternalRobotActivity({
        jobId: payload.jobId,
        status: statusUpper || "RUNNING",
        stepName: payload.currentStepName ?? payload.currentStep ?? null,
        stepType,
        lastMessage: rawMessage,
        updatedAt: Date.now(),
      });
    });

    const unsubStatus = signalRClient.on("JobStatusChanged", (payload) => {
      if (!mounted) return;
      if (isOwnGuidanceJob(payload.jobId)) {
        return;
      }

      const normalized = String(payload.status ?? "").toLowerCase();
      if (isTerminalStatus(normalized)) {
        clearIfMatching(payload.jobId);
        return;
      }

      const curr = useKioskStore.getState().externalRobotActivity;
      if (!curr || curr.jobId !== payload.jobId || curr.jobId.startsWith(TELEMETRY_GOAL_PREFIX)) {
        setExternalRobotActivity({
          jobId: payload.jobId,
          status: normalized === "creating" ? "QUEUED" : "RUNNING",
          stepName: curr?.jobId === payload.jobId ? curr.stepName : "Đang thực hiện nhiệm vụ",
          stepType: curr?.jobId === payload.jobId ? curr.stepType : null,
          lastMessage: null,
          updatedAt: Date.now(),
        });
      }
    });

    const unsubAutoCharge = signalRClient.on("AutoChargeStarted", (payload) => {
      if (!mounted) return;
      if (isOwnGuidanceJob(payload.jobId)) {
        return;
      }
      setExternalRobotActivity({
        jobId: payload.jobId,
        status: "RUNNING",
        stepName: "Pin yếu — đang quay về trạm sạc",
        stepType: "DISPLAY",
        lastMessage:
          typeof payload.batteryPercent === "number"
            ? `Pin còn ${payload.batteryPercent.toFixed(0)}%, robot đang về trạm sạc.`
            : null,
        updatedAt: Date.now(),
      });
    });

    const syncFromTelemetry = (snapshot: {
      id: string;
      connected: boolean;
      stale: boolean;
      telemetry?: {
        activeGoalId?: string | null;
        navigationState?: string;
      } | null;
    }) => {
      if (!mounted) return;
      if (snapshot.id.toLowerCase() !== "real") return;
      if (activeGuidanceJobIdRef.current) return;

      const curr = useKioskStore.getState().externalRobotActivity;
      const goalId = snapshot.telemetry?.activeGoalId;
      const navState = (snapshot.telemetry?.navigationState ?? "").toUpperCase();
      const navigating = Boolean(
        snapshot.connected &&
          !snapshot.stale &&
          (goalId || navState === "NAVIGATING" || navState === "SENDING"),
      );

      if (navigating && !curr) {
        setExternalRobotActivity({
          jobId: `${TELEMETRY_GOAL_PREFIX}${goalId ?? "nav"}`,
          status: "RUNNING",
          stepName: "Robot đang di chuyển thực hiện nhiệm vụ",
          stepType: "MOVE",
          lastMessage: null,
          updatedAt: Date.now(),
        });
      } else if (!navigating && curr?.jobId.startsWith(TELEMETRY_GOAL_PREFIX)) {
        setExternalRobotActivity(null);
      }
    };

    const unsubTel = signalRClient.on("RobotTelemetryUpdated", syncFromTelemetry);
    const unsubConn = signalRClient.on("RuntimeConnectionChanged", syncFromTelemetry);

    const pollTimer = setInterval(() => {
      if (!mounted) return;
      const curr = useKioskStore.getState().externalRobotActivity;
      if (curr && !curr.jobId.startsWith(TELEMETRY_GOAL_PREFIX)) {
        if (isOwnGuidanceJob(curr.jobId)) {
          setExternalRobotActivity(null);
          return;
        }
        void bookGuidanceApi
          .getExecution(curr.jobId)
          .then((exec) => {
            if (!mounted) return;
            if (isTerminalStatus(exec.status)) {
              clearIfMatching(curr.jobId);
            } else {
              const stepName =
                (exec as { currentStepName?: string | null }).currentStepName ??
                exec.currentStep ??
                curr.stepName;
              if (stepName || exec.currentStepType) {
                setExternalRobotActivity({
                  jobId: curr.jobId,
                  status: String(exec.status ?? curr.status).toUpperCase(),
                  stepName,
                  stepType: exec.currentStepType?.toUpperCase() ?? curr.stepType,
                  lastMessage: curr.lastMessage,
                  updatedAt: Date.now(),
                });
              }
            }
          })
          .catch(() => {});
        return;
      }

      if (!activeGuidanceJobIdRef.current) {
        void bookGuidanceApi
          .getRuntimes()
          .then((runtimes) => {
            const real = runtimes.find((r) => r.id.toLowerCase() === "real");
            if (real) syncFromTelemetry(real);
          })
          .catch(() => {});
      }
    }, 4000);

    return () => {
      mounted = false;
      clearInterval(pollTimer);
      unsubStep();
      unsubStatus();
      unsubAutoCharge();
      unsubTel();
      unsubConn();
      void signalRClient.unsubscribeRuntime("real").catch(() => {});
    };
  }, [setExternalRobotActivity]);
}

export function useGlobalRobotActivity(): ExternalRobotActivity | null {
  return useKioskStore((state) => state.externalRobotActivity);
}

export function useGlobalRobotUI() {
  const activity = useGlobalRobotActivity();
  return mapStepToRobotUI(activity);
}

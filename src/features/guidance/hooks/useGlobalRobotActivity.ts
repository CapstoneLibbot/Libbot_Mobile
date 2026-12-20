import { useEffect, useRef } from "react";
import { speakAnnouncement } from "voice-audio";
import { useMobileStore } from "@/core/state";
import { signalRClient } from "@/platform/realtime";
import { mobileAuthService } from "@/services/auth/mobileAuthService";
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
 * Mount once in KioskLayout to sync SignalR job & telemetry events into mobileStore
 * and automatically speak SPEAKER_TTS notifications for external workflows.
 */
export function useGlobalRobotActivitySync(): void {
  const activeGuidanceJobId = useMobileStore(
    (state) => state.activeGuidanceSession?.jobId ?? state.activeJobId,
  );
  const activeGuidanceJobIdRef = useRef<string | null>(activeGuidanceJobId);
  const setExternalRobotActivity = useMobileStore(
    (state) => state.setExternalRobotActivity,
  );
  const spokenKeysRef = useRef<Set<string>>(new Set());

  // Keep ref in sync and clear externalRobotActivity if it was tracking our own guidance job
  useEffect(() => {
    activeGuidanceJobIdRef.current = activeGuidanceJobId;
    if (!activeGuidanceJobId) return;
    const curr = useMobileStore.getState().externalRobotActivity;
    if (
      curr &&
      (curr.jobId === activeGuidanceJobId || curr.jobId.startsWith(TELEMETRY_GOAL_PREFIX))
    ) {
      setExternalRobotActivity(null);
    }
  }, [activeGuidanceJobId, setExternalRobotActivity]);

  useEffect(() => {
    let mounted = true;
    void mobileAuthService.getRobotId().then((robotId) => {
      if (!mounted || !robotId) return;
      void signalRClient.subscribeRobot(robotId).catch(() => {});
    });

    const clearIfMatching = (jobId: string) => {
      const curr = useMobileStore.getState().externalRobotActivity;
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
      const rawStepName =
        payload.currentStepName != null
          ? String(payload.currentStepName).trim()
          : payload.currentStep != null
            ? String(payload.currentStep).trim()
            : "";
      const stepName = rawStepName && !/^\d+$/.test(rawStepName) ? rawStepName : null;

      setExternalRobotActivity({
        jobId: payload.jobId,
        status: statusUpper || "RUNNING",
        stepName,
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

      const curr = useMobileStore.getState().externalRobotActivity;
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

    const unsubTel = signalRClient.on("RobotTelemetryUpdated", (payload) => {
      if (!mounted) return;
      if (activeGuidanceJobIdRef.current) return;

      const curr = useMobileStore.getState().externalRobotActivity;
      const goalId = payload.currentJobId ?? null;
      const navState = (payload.navigationState ?? "").toUpperCase();
      const connected = payload.isConnected !== false;
      const navigating = Boolean(
        connected &&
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
    });

    return () => {
      mounted = false;
      unsubStep();
      unsubStatus();
      unsubAutoCharge();
      unsubTel();
    };
  }, [setExternalRobotActivity]);
}

export function useGlobalRobotActivity(): ExternalRobotActivity | null {
  return useMobileStore((state) => state.externalRobotActivity);
}

export function useGlobalRobotUI() {
  const activity = useGlobalRobotActivity();
  return mapStepToRobotUI(activity);
}

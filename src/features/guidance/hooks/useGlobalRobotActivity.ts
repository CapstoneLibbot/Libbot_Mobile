import { useEffect, useRef } from "react";
import { speakAnnouncement } from "voice-audio";
import { useKioskStore } from "@/core/state";
import { signalRClient } from "@/platform/realtime";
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

/**
 * Mount once in KioskLayout to sync SignalR job events into kioskStore
 * and automatically speak SPEAKER_TTS notifications for external workflows.
 */
export function useGlobalRobotActivitySync(): void {
  const activeGuidanceJobId = useKioskStore(
    (state) => state.activeGuidanceSession?.jobId ?? state.activeJobId,
  );
  const setExternalRobotActivity = useKioskStore(
    (state) => state.setExternalRobotActivity,
  );
  const spokenKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let mounted = true;
    void signalRClient.connect().catch(() => {});

    const unsubStep = signalRClient.on("JobStepChanged", (payload) => {
      if (!mounted) return;
      if (activeGuidanceJobId && payload.jobId === activeGuidanceJobId) {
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

      if (TERMINAL_STATUSES.has(statusUpper.toLowerCase())) {
        const curr = useKioskStore.getState().externalRobotActivity;
        if (curr?.jobId === payload.jobId) {
          setExternalRobotActivity(null);
        }
        return;
      }

      const rawMessage =
        result && typeof result.message === "string" ? result.message.trim() : null;
      setExternalRobotActivity({
        jobId: payload.jobId,
        status: statusUpper,
        stepName: payload.currentStepName ?? payload.currentStep ?? null,
        stepType,
        lastMessage: rawMessage,
        updatedAt: Date.now(),
      });
    });

    const unsubStatus = signalRClient.on("JobStatusChanged", (payload) => {
      if (!mounted) return;
      const normalized = String(payload.status ?? "").toLowerCase();
      if (TERMINAL_STATUSES.has(normalized)) {
        const curr = useKioskStore.getState().externalRobotActivity;
        if (curr?.jobId === payload.jobId) {
          setExternalRobotActivity(null);
        }
      }
    });

    return () => {
      mounted = false;
      unsubStep();
      unsubStatus();
    };
  }, [activeGuidanceJobId, setExternalRobotActivity]);
}

export function useGlobalRobotActivity(): ExternalRobotActivity | null {
  return useKioskStore((state) => state.externalRobotActivity);
}

export function useGlobalRobotUI() {
  const activity = useGlobalRobotActivity();
  return mapStepToRobotUI(activity);
}

import { useCallback, useEffect, useRef, useState } from "react";
import { signalRClient } from "@/platform/realtime";
import { mobileApi } from "@/services/api/mobileApi";
import type { BookGuidanceExecution } from "../types/guidance.types";
import type { GuidanceSession } from "../types/guidance.types";
import type { useGuidanceAnnouncer } from "./useGuidanceAnnouncer";

export function getWorkflowFailureDetails(execution?: BookGuidanceExecution | null): {
  step?: string;
  code?: string;
  message?: string;
} {
  const results = execution?.result?.results ?? [];
  const failedStep =
    execution?.result?.failed_step ?? execution?.currentStep ?? undefined;
  const failedStepResult =
    results.find((item) => item.step === failedStep) ??
    results.find((item) =>
      ["error", "failed", "timeout"].includes(
        item.result?.status?.toLowerCase() ?? "",
      ),
    );
  return {
    step: failedStep ?? undefined,
    code: failedStepResult?.result?.nav2_result_code ?? undefined,
    message:
      failedStepResult?.result?.message ??
      execution?.error ??
      execution?.message ??
      undefined,
  };
}

const STEP_TYPE_LABELS: Record<string, string> = {
  PROCESS_DATA: "Đang chuẩn bị thông tin điểm đến…",
  MOVE: "Robot đang dẫn đường đến vị trí…",
  WAIT: "Robot đã tới vị trí, đang chờ xác nhận…",
  SCAN: "Đang quét xác nhận mã sách…",
  NOTIFY: "Đã đến nơi, đang phát thông báo…",
  END: "Đang hoàn tất lượt dẫn đường…",
};

export function formatExecutionStepLabel(
  execution?: BookGuidanceExecution | null,
): string | null {
  if (!execution) return null;
  const status = execution.status?.toUpperCase();
  if (status === "STEP_FAILED" || status === "FAILED") {
    return execution.error || "Bước dẫn đường gặp sự cố.";
  }
  const stepType = execution.currentStepType?.toUpperCase();
  if (stepType && STEP_TYPE_LABELS[stepType]) {
    return execution.currentStep
      ? `${execution.currentStep} · ${STEP_TYPE_LABELS[stepType]}`
      : STEP_TYPE_LABELS[stepType];
  }
  if (execution.currentStep) {
    return `Đang xử lý bước ${execution.currentStep}…`;
  }
  return null;
}

export function formatWorkflowFailure(execution: BookGuidanceExecution): string {
  const details = getWorkflowFailureDetails(execution);
  return (
    [
      details.step ? `Bước ${details.step}` : undefined,
      details.code,
      details.message,
    ]
      .filter(Boolean)
      .join(" · ") || "BookGuidance workflow thất bại."
  );
}

export interface UseGuidanceExecutionTrackingOptions {
  activeSession: GuidanceSession | null;
  setSession: (session: GuidanceSession | null) => void;
  announcer: ReturnType<typeof useGuidanceAnnouncer>;
  onGoToFeedback: (jobId: string) => void;
  onErrorMessage?: (message: string) => void;
  pollIntervalMs?: number;
}

export function useGuidanceExecutionTracking({
  activeSession,
  setSession,
  announcer,
  onGoToFeedback,
  onErrorMessage,
  pollIntervalMs = 1200,
}: UseGuidanceExecutionTrackingOptions) {
  const [execution, setExecution] = useState<BookGuidanceExecution | null>(null);
  const latestExecutionRef = useRef<BookGuidanceExecution | null>(null);
  const feedbackNavigated = useRef(false);
  const announcerRef = useRef(announcer);
  const onGoToFeedbackRef = useRef(onGoToFeedback);
  const onErrorMessageRef = useRef(onErrorMessage);

  useEffect(() => {
    announcerRef.current = announcer;
    onGoToFeedbackRef.current = onGoToFeedback;
    onErrorMessageRef.current = onErrorMessage;
  }, [announcer, onGoToFeedback, onErrorMessage]);

  useEffect(() => {
    if (!activeSession || activeSession.terminalStatus) return;
    let mounted = true;

function extractNotifySpeech(
  state: BookGuidanceExecution,
): { key: string; message: string } | null {
  if (state.status.trim().toUpperCase() !== "STEP_COMPLETED") return null;
  const result = state.result;
  const stepType = (state.currentStepType ?? result?.type ?? "").trim().toUpperCase();
  if (stepType !== "NOTIFY") return null;
  if (result?.status?.trim().toLowerCase() === "error") return null;
  if (result?.channel?.trim().toUpperCase() === "LOG") return null;
  const message = typeof result?.message === "string" ? result.message.trim() : "";
  if (!message) return null;
  const key = state.stepRunId?.trim() || `${state.currentStep ?? "NOTIFY"}:${message}`;
  return { key, message };
}

    const announceCompletedNotifyFromSteps = (
      steps?: Array<{
        id?: string;
        sequence: number;
        type?: string;
        stepType?: string;
        status: string;
        input?: { channel?: string; content?: string; message?: string } | null;
      }>,
      onlyArrival = false,
    ) => {
      if (!Array.isArray(steps)) return;
      for (const step of steps) {
        const sType = (step.stepType ?? step.type ?? "").trim().toUpperCase();
        const sStatus = (step.status ?? "").trim().toUpperCase();
        if (sType !== "NOTIFY") continue;
        if (sStatus !== "RUNNING" && sStatus !== "COMPLETED") continue;
        if (onlyArrival && step.sequence <= 1) continue;
        const ch = (step.input?.channel ?? "").trim().toUpperCase();
        if (ch === "LOG") continue;
        const text = (step.input?.content ?? step.input?.message ?? "").trim();
        if (!text) continue;
        const key = step.id?.trim() || `step-${step.sequence}:${text}`;
        announcerRef.current.announceNotification(text, key);
      }
    };

    const handleState = (state: BookGuidanceExecution) => {
      if (!mounted) return;
      latestExecutionRef.current = state;
      setExecution(state);
      const notify = extractNotifySpeech(state);
      if (notify) {
        announcerRef.current.announceNotification(notify.message, notify.key);
      }
      const normalized = state.status.toLowerCase();
      const stepTypeUpper = (state.currentStepType ?? "").trim().toUpperCase();
      const isEndStepCompleted =
        normalized === "step_completed" && stepTypeUpper === "END";
      if (normalized === "completed" || normalized === "succeeded" || isEndStepCompleted) {
        if (feedbackNavigated.current) return;
        feedbackNavigated.current = true;
        setSession({ ...activeSession, terminalStatus: "COMPLETED" });
        void mobileApi
          .getJobProgress(activeSession.jobId)
          .then((progress) => {
            announceCompletedNotifyFromSteps(progress.steps, true);
          })
          .catch(() => {})
          .finally(() => {
            announcerRef.current.announceArrival(() => {
              onGoToFeedbackRef.current(activeSession.jobId);
            });
          });
      } else if (normalized === "failed" || normalized === "cancelled") {
        if (feedbackNavigated.current) return;
        feedbackNavigated.current = true;
        setSession({
          ...activeSession,
          terminalStatus: normalized === "cancelled" ? "CANCELLED" : "FAILED",
        });
        announcerRef.current.announceError(() => {
          onGoToFeedbackRef.current(activeSession.jobId);
        });
      }
    };

    const unsubscribeStep = signalRClient.on("JobStepChanged", (payload) => {
      if (payload.jobId !== activeSession.jobId || !payload.status) return;
      handleState({
        status: payload.status,
        currentStep: payload.currentStep != null ? String(payload.currentStep) : null,
        stepRunId: payload.stepRunId ?? null,
        currentStepType: payload.currentStepType ?? null,
        expectedEventType: payload.expectedEventType ?? null,
        allowedValues: payload.allowedValues,
        result: (payload.result as BookGuidanceExecution["result"]) ?? null,
        error: payload.error ?? null,
      });
    });

    const unsubscribeStatus = signalRClient.on("JobStatusChanged", (payload) => {
      if (payload.jobId !== activeSession.jobId) return;
      handleState({
        ...(latestExecutionRef.current ?? {}),
        status: payload.status,
      });
    });

    void mobileApi
      .getJobProgress(activeSession.jobId)
      .then((progress) => {
        if (!mounted) return;
        announceCompletedNotifyFromSteps(progress.steps, false);
        handleState({
          status: progress.status,
          currentStep: progress.currentStep != null ? String(progress.currentStep) : null,
          currentStepType: progress.currentStepType ?? null,
          error: progress.error ?? null,
        });
      })
      .catch((error: unknown) => {
        if (mounted && onErrorMessageRef.current) {
          onErrorMessageRef.current(
            error instanceof Error ? error.message : "Không thể kết nối với robot.",
          );
        }
      });

    return () => {
      mounted = false;
      unsubscribeStep();
      unsubscribeStatus();
    };
  }, [activeSession, setSession]);

  const resetTracking = useCallback(() => {
    feedbackNavigated.current = false;
    latestExecutionRef.current = null;
    setExecution(null);
  }, []);

  return {
    execution,
    resetTracking,
  };
}

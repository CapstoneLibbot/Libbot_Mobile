import { useCallback, useEffect, useRef, useState } from "react";
import { warmupVoiceAudio } from "voice-audio";
import { type WakeWordPhase } from "../domain/wakeWordState";
import {
  computeKioskVoiceStatusLabel,
  DEFAULT_VOICE_SETTLE_DELAY_MS,
  INITIAL_KIOSK_VOICE_STATE,
  kioskVoiceStateTransitions,
  type KioskVoiceCoordinatorState,
} from "../domain/kioskVoiceCoordinatorState";
import { useWakeWord } from "../wakeword";

export {
  computeKioskVoiceStatusLabel,
  DEFAULT_VOICE_SETTLE_DELAY_MS,
  INITIAL_KIOSK_VOICE_STATE,
  kioskVoiceStateTransitions,
  type KioskVoiceCoordinatorState,
};

export interface UseKioskVoiceCoordinatorOptions {
  isConnected: boolean;
  isBusy?: boolean;
  onRecordInteraction: () => void;
  settleDelayMs?: number;
}

export interface UseKioskVoiceCoordinatorReturn {
  isVoiceModalOpen: boolean;
  voiceActivation: "manual" | "wake";
  wakeWordPhase: WakeWordPhase;
  statusLabel: string;
  openManualVoice: () => void;
  closeVoice: () => void;
  cancelVoiceForNavigation: () => void;
  resumeWakeWordForFocus: () => void;
  waitForMicRelease: () => Promise<void>;
  handleWakeWordDetected: (keyword: string) => void;
}

/**
 * Coordinator điều phối vòng đời âm thanh giữa:
 * 1. openWakeWord (nhận diện offline "Hey Bot" ở màn hình Idle)
 * 2. Voice Agent (hội thoại trực tiếp với Google Speech / Google TTS)
 *
 * Đảm bảo tính loại trừ lẫn nhau (Mutual Exclusion):
 * Tại một thời điểm, chỉ một engine duy nhất được phép chiếm dụng Microphone.
 */
export function useMobileVoiceCoordinator({
  isConnected,
  isBusy = false,
  onRecordInteraction,
  settleDelayMs = DEFAULT_VOICE_SETTLE_DELAY_MS,
}: UseKioskVoiceCoordinatorOptions): UseKioskVoiceCoordinatorReturn {
  const [state, setState] = useState<KioskVoiceCoordinatorState>(
    INITIAL_KIOSK_VOICE_STATE,
  );
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    void warmupVoiceAudio().catch(() => {});
    return () => {
      clearSettleTimer();
    };
  }, [clearSettleTimer]);

  // Khi phát hiện từ khóa "Hey Bot"
  const handleWakeWordDetected = useCallback(() => {
    if (isBusy) return;
    clearSettleTimer();
    onRecordInteraction();
    setState(kioskVoiceStateTransitions.wakeWordDetected());
  }, [clearSettleTimer, isBusy, onRecordInteraction]);

  // Khi người dùng bấm nút FAB Micro trên màn hình
  const openManualVoice = useCallback(() => {
    if (isBusy) return;
    clearSettleTimer();
    onRecordInteraction();
    setState(kioskVoiceStateTransitions.manualTriggered());
  }, [clearSettleTimer, isBusy, onRecordInteraction]);

  // Khi modal đóng (người dùng bấm X / backdrop hoặc timeout 60s)
  const closeVoice = useCallback(() => {
    const current = stateRef.current;
    if (!current.isVoiceModalOpen) {
      return;
    }
    clearSettleTimer();
    onRecordInteraction();

    // 1. Đóng modal ngay lập tức và giữ cờ WakeWord khóa để bước vào settling buffer
    setState((curr) =>
      kioskVoiceStateTransitions.voiceClosedStartSettling(curr),
    );

    // 2. Chờ độ trễ đệm settleDelayMs để Android hoàn tất việc giải phóng mic
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null;
      setState((curr) => kioskVoiceStateTransitions.settlingCompleted(curr));
    }, settleDelayMs);
  }, [clearSettleTimer, onRecordInteraction, settleDelayMs]);

  // Khi điều hướng sang màn khác: đóng modal và giữ WakeWord tắt để tránh re-arm giữa lúc unmount
  const cancelVoiceForNavigation = useCallback(() => {
    clearSettleTimer();
    setState((curr) =>
      curr.isVoiceModalOpen || curr.isWakeWordPermitted
        ? kioskVoiceStateTransitions.voiceClosedImmediately(curr)
        : curr,
    );
  }, [clearSettleTimer]);

  // Khi quay lại màn Idle (vd: router.back() từ Settings): cho phép WakeWord lắng nghe lại
  const resumeWakeWordForFocus = useCallback(() => {
    clearSettleTimer();
    setState((curr) => kioskVoiceStateTransitions.wakeWordResumedOnFocus(curr));
  }, [clearSettleTimer]);

  // Wake Word chỉ được phép lắng nghe khi isWakeWordPermitted === true và robot không bận
  const wakeWord = useWakeWord({
    enabled: state.isWakeWordPermitted && !isBusy,
    onWakeWord: handleWakeWordDetected,
  });

  // Tính toán nhãn trạng thái thân thiện hiển thị trên thanh TopBar
  const statusLabel = computeKioskVoiceStatusLabel({
    isVoiceModalOpen: state.isVoiceModalOpen,
    isWakeWordPermitted: state.isWakeWordPermitted,
    wakeWordPhase: wakeWord.phase,
    isConnected,
  });

  return {
    isVoiceModalOpen: state.isVoiceModalOpen,
    voiceActivation: state.voiceActivation,
    wakeWordPhase: wakeWord.phase,
    statusLabel,
    openManualVoice,
    closeVoice,
    cancelVoiceForNavigation,
    resumeWakeWordForFocus,
    waitForMicRelease: wakeWord.waitForMicRelease,
    handleWakeWordDetected,
  };
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { speakAnnouncement, stopSpeaking as stopNativeSpeaking } from "voice-audio";
import {
  type GuidancePhase,
  GUIDANCE_SPEECH_TEXTS,
  GUIDANCE_TRANSITION_DELAY_MS,
  type GuidanceAnnouncerState,
  INITIAL_GUIDANCE_ANNOUNCER_STATE,
  guidanceAnnouncementRegistry,
  guidanceAnnouncerTransitions,
} from "../domain/guidanceAnnouncerState";

export {
  type GuidancePhase,
  GUIDANCE_SPEECH_TEXTS,
  GUIDANCE_TRANSITION_DELAY_MS,
  type GuidanceAnnouncerState,
  INITIAL_GUIDANCE_ANNOUNCER_STATE,
  guidanceAnnouncementRegistry,
  guidanceAnnouncerTransitions,
};

export interface UseGuidanceAnnouncerOptions {
  activeJobId?: string | null;
  enabled?: boolean;
  transitionDelayMs?: number;
}

export function useGuidanceAnnouncer({
  activeJobId,
  enabled = true,
  transitionDelayMs = GUIDANCE_TRANSITION_DELAY_MS,
}: UseGuidanceAnnouncerOptions = {}) {
  const normalizedJobId = activeJobId ?? null;
  const [state, setState] = useState<GuidanceAnnouncerState>(() => {
    if (!normalizedJobId) return INITIAL_GUIDANCE_ANNOUNCER_STATE;
    if (guidanceAnnouncementRegistry.hasAnnouncedStart(normalizedJobId)) {
      return { phase: "NAVIGATING", announcedJobId: normalizedJobId };
    }
    return guidanceAnnouncerTransitions.sessionStarted(normalizedJobId).state;
  });
  const [prevJobId, setPrevJobId] = useState<string | null>(normalizedJobId);
  const announcedStartJobIdRef = useRef<string | null>(null);
  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transitionTokenRef = useRef(0);
  const pendingSpeechRef = useRef<Promise<void>>(Promise.resolve());

  // Synchronize state during render when activeJobId prop changes (React 19 pattern)
  if (normalizedJobId !== prevJobId) {
    setPrevJobId(normalizedJobId);
    if (!normalizedJobId) {
      setState(guidanceAnnouncerTransitions.reset());
    } else if (guidanceAnnouncementRegistry.hasAnnouncedStart(normalizedJobId)) {
      setState({ phase: "NAVIGATING", announcedJobId: normalizedJobId });
    } else {
      setState((current) => guidanceAnnouncerTransitions.sessionStarted(normalizedJobId, current).state);
    }
  }

  const clearTimer = useCallback(() => {
    transitionTokenRef.current += 1;
    if (transitionTimerRef.current) {
      clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
  }, []);

  const speak = useCallback((text: string): Promise<void> => {
    const p = (async () => {
      try {
        await speakAnnouncement(text);
      } catch {
        // Graceful fallback
      }
    })();
    pendingSpeechRef.current = pendingSpeechRef.current.then(
      () => p,
      () => p,
    );
    return p;
  }, []);

  const stopSpeaking = useCallback(() => {
    clearTimer();
    pendingSpeechRef.current = Promise.resolve();
    try {
      void stopNativeSpeaking();
    } catch {
      // Graceful fallback
    }
  }, [clearTimer]);

  // Mark job started once across remounts; start TTS now comes from workflow NOTIFY step 1.
  useEffect(() => {
    if (!enabled || !normalizedJobId) {
      if (!normalizedJobId) {
        announcedStartJobIdRef.current = null;
      }
      return;
    }

    if (announcedStartJobIdRef.current !== normalizedJobId) {
      announcedStartJobIdRef.current = normalizedJobId;
      guidanceAnnouncementRegistry.markStartAnnounced(normalizedJobId);
    }
  }, [normalizedJobId, enabled]);

  const announceNotification = useCallback(
    (rawMessage: string, dedupKey?: string | null) => {
      const message = rawMessage.trim();
      if (!message) return;
      const key = dedupKey?.trim() || message;
      if (normalizedJobId && !guidanceAnnouncementRegistry.markNotifySpoken(normalizedJobId, key)) {
        return;
      }
      void speak(message);
    },
    [normalizedJobId, speak],
  );

  const scheduleAfterSpeech = useCallback(
    (callback?: () => void) => {
      if (!callback) return;
      const token = transitionTokenRef.current;
      const speechDone = Promise.race([
        pendingSpeechRef.current,
        new Promise<void>((resolve) => setTimeout(resolve, 12000)),
      ]);
      void speechDone.then(() => {
        if (transitionTokenRef.current !== token) return;
        const postDelay = Math.min(transitionDelayMs, 350);
        transitionTimerRef.current = setTimeout(() => {
          transitionTimerRef.current = null;
          if (transitionTokenRef.current === token) {
            callback();
          }
        }, postDelay);
      });
    },
    [transitionDelayMs],
  );

  const announceArrival = useCallback(
    (onComplete?: () => void) => {
      clearTimer();
      setState((current) => {
        const transition = guidanceAnnouncerTransitions.arrived(current);
        const alreadySpokeNotify = normalizedJobId
          ? guidanceAnnouncementRegistry.hasNotifySpoken(normalizedJobId)
          : false;
        if (
          !alreadySpokeNotify &&
          (!normalizedJobId || guidanceAnnouncementRegistry.markTerminalAnnounced(normalizedJobId))
        ) {
          void speak(transition.speechText);
        }
        return transition.state;
      });
      scheduleAfterSpeech(onComplete);
    },
    [clearTimer, normalizedJobId, scheduleAfterSpeech, speak],
  );

  const announceError = useCallback(
    (onError?: () => void) => {
      clearTimer();
      setState((current) => {
        const transition = guidanceAnnouncerTransitions.failed(current);
        if (!normalizedJobId || guidanceAnnouncementRegistry.markTerminalAnnounced(normalizedJobId)) {
          void speak(transition.speechText);
        }
        return transition.state;
      });
      scheduleAfterSpeech(onError);
    },
    [clearTimer, normalizedJobId, scheduleAfterSpeech, speak],
  );

  const reset = useCallback(() => {
    stopSpeaking();
    guidanceAnnouncementRegistry.clearJob(normalizedJobId);
    setState(guidanceAnnouncerTransitions.reset());
    announcedStartJobIdRef.current = null;
  }, [normalizedJobId, stopSpeaking]);

  useEffect(() => {
    return () => {
      // Clear any pending timers. Do not stop audio abruptly on unmount so
      // announcements like "Đã đến nơi rồi" finish speaking cleanly.
      clearTimer();
    };
  }, [clearTimer]);

  return useMemo(
    () => ({
      phase: state.phase,
      announcedJobId: state.announcedJobId,
      announceNotification,
      announceArrival,
      announceError,
      stopSpeaking,
      reset,
    }),
    [state.phase, state.announcedJobId, announceNotification, announceArrival, announceError, stopSpeaking, reset],
  );
}

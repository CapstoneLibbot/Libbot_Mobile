import { useCallback, useEffect, useRef, useState } from "react";
import { PermissionsAndroid, Platform } from "react-native";
import { deriveServerEndpoints, env } from "@/config";
import { useSettingsStore } from "@/features/settings/state/useSettingsStore";
import { mobileAuthService } from "@/services/auth/mobileAuthService";
import { mobileIdleConfig } from "@/core/config";
import VoiceAudio, {
  addVoiceEventListener,
  stopSpeaking,
  type VoiceNativeEvent,
} from "voice-audio";
import {
  toVoiceToolResult,
  type VoiceToolResult,
} from "../utils/voiceToolResult";
import {
  isRenderableAssistantSegment,
  resolvePhaseAfterTtsFinished,
  type VoiceSessionPhase,
} from "../domain/voiceSessionState";
import type { GuidanceKind, GuidanceStartStatus } from "@/features/guidance/types/guidance.types";

export { type VoiceToolResult } from "../utils/voiceToolResult";

export type VoiceAgentStatus = VoiceSessionPhase;

export interface VoiceConversationEntry {
  id: string;
  speaker: "user" | "assistant";
  text: string;
  isPending?: boolean;
  toolResult?: VoiceToolResult;
}

export interface VoiceGuidanceStart {
  jobId: string;
  guidanceKind: GuidanceKind;
  startStatus: GuidanceStartStatus;
  destinationId: string;
  destinationName: string;
  robotId: string;
}

const MAX_RECONNECT_ATTEMPTS = 3;
const OPENING_GREETING = "Xin chào! Tôi có thể giúp gì cho bạn?";
let conversationSequence = 0;

function createConversationId(): string {
  conversationSequence += 1;
  return `voice-${conversationSequence}`;
}

async function requestMicrophonePermission(): Promise<void> {
  if (Platform.OS !== "android") {
    throw new Error("Voice Agent hiện chỉ hỗ trợ Android kiosk.");
  }
  const hasPermission = await PermissionsAndroid.check(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  );
  if (hasPermission) {
    return;
  }
  const permission = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  );
  if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
    throw new Error("Bạn cần cấp quyền microphone để nói chuyện với robot.");
  }
}

export interface UseVoiceAgentSessionOptions {
  waitForMicRelease?: () => Promise<void>;
}

/** Native Voice Agent audio transport. It only receives public LAN connection data. */
export function useVoiceAgentSession(options: UseVoiceAgentSessionOptions = {}) {
  const serverUrl = useSettingsStore((s) => s.settings.serverUrl);
  const activeWsUrl = (
    (() => {
      try {
        return deriveServerEndpoints(serverUrl)?.voiceWsUrl;
      } catch {
        return undefined;
      }
    })() ||
    env.voiceWsUrl ||
    ""
  ).trim();

  const [status, setStatus] = useState<VoiceAgentStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [assistantText, setAssistantText] = useState<string | null>(null);
  const [voiceActivitySequence, setVoiceActivitySequence] = useState(0);
  const [conversation, setConversation] = useState<VoiceConversationEntry[]>(
    [],
  );
  const [guidanceStart, setGuidanceStart] = useState<VoiceGuidanceStart | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [thinkingDetail, setThinkingDetail] = useState<string | null>(null);
  const [speechHint, setSpeechHint] = useState<string | null>(null);
  const speechHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wantsSessionRef = useRef(false);
  const isConnectedRef = useRef(false);
  const isMutedRef = useRef(false);
  const waitForMicReleaseRef = useRef(options.waitForMicRelease);
  useEffect(() => {
    waitForMicReleaseRef.current = options.waitForMicRelease;
  }, [options.waitForMicRelease]);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const responseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasGreetedRef = useRef(false);
  const greetingInProgressRef = useRef(false);
  const greetingRef = useRef(OPENING_GREETING);
  const pendingAssistantIdRef = useRef<string | null>(null);
  const nativeSessionEndedRef = useRef(true);
  const endingPromiseRef = useRef<Promise<void> | null>(null);

  const recordVoiceActivity = useCallback(() => {
    setVoiceActivitySequence((previous) => previous + 1);
  }, []);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    reconnectTimerRef.current = null;
  }, []);

  const clearResponseTimer = useCallback(() => {
    if (responseTimerRef.current) clearTimeout(responseTimerRef.current);
    responseTimerRef.current = null;
  }, []);

  const clearSpeakingTimer = useCallback(() => {
    if (speakingTimerRef.current) clearTimeout(speakingTimerRef.current);
    speakingTimerRef.current = null;
  }, []);

  const clearSpeechHintTimer = useCallback(() => {
    if (speechHintTimerRef.current) clearTimeout(speechHintTimerRef.current);
    speechHintTimerRef.current = null;
  }, []);

  const armResponseTimeout = useCallback(() => {
    clearResponseTimer();
    responseTimerRef.current = setTimeout(() => {
      if (!wantsSessionRef.current) return;
      if (__DEV__) {
        console.warn(
          `[useVoiceAgentSession] Voice response timeout (${mobileIdleConfig.voiceResponseTimeoutSeconds}s) exceeded without answer from AI backend.`,
        );
      }
      setError("Robot chưa phản hồi. Bạn có thể nói lại câu hỏi.");
      setStatus("listening");
      if (!isMutedRef.current) {
        void VoiceAudio?.resumeCapture();
      }
    }, mobileIdleConfig.voiceResponseMs);
  }, [clearResponseTimer]);

  const armSpeakingTimeout = useCallback(() => {
    clearSpeakingTimer();
    speakingTimerRef.current = setTimeout(() => {
      if (!wantsSessionRef.current) return;
      if (__DEV__) {
        console.warn(
          `[useVoiceAgentSession] Voice speaking watchdog (${mobileIdleConfig.voiceSpeakingTimeoutSeconds}s) exceeded. Recovering from stuck speaking state.`,
        );
      }
      greetingInProgressRef.current = false;
      void stopSpeaking();
      setStatus(resolvePhaseAfterTtsFinished({ isConnected: isConnectedRef.current }));
      if (isConnectedRef.current && !isMutedRef.current) {
        void VoiceAudio?.resumeCapture();
      }
    }, mobileIdleConfig.voiceSpeakingMs);
  }, [clearSpeakingTimer]);

  const connect = useCallback(async (connectOptions?: { preserveSpeakingStatus?: boolean }) => {
    const storedDevice = await mobileAuthService.getStoredDevice();
    const deviceId = storedDevice?.deviceId?.trim() || "";
    const robotId = storedDevice?.robotId?.trim() || undefined;
    if (!activeWsUrl || !deviceId || !robotId) {
      throw new Error(
        "Thiết bị chưa được ghép nối với robot hoặc chưa cấu hình kết nối giọng nói.",
      );
    }
    if (!VoiceAudio) {
      throw new Error(
        "Bản APK này chưa có native voice-audio module. Hãy dùng development/EAS build, không dùng Expo Go.",
      );
    }
    if (!connectOptions?.preserveSpeakingStatus) {
      setStatus("connecting");
    }
    await VoiceAudio.connect(activeWsUrl, deviceId, robotId);
  }, [activeWsUrl]);

  const reconnect = useCallback(async () => {
    while (
      wantsSessionRef.current &&
      reconnectAttemptRef.current < MAX_RECONNECT_ATTEMPTS
    ) {
      const attempt = reconnectAttemptRef.current++;
      await new Promise<void>((resolve) => {
        reconnectTimerRef.current = setTimeout(
          resolve,
          Math.min(1_000 * 2 ** attempt, 4_000),
        );
      });
      if (!wantsSessionRef.current) return;
      try {
        await connect();
        return;
      } catch {
        // Try the bounded next backoff interval.
      }
    }
    if (wantsSessionRef.current) {
      setStatus("error");
      setError("Mất kết nối Voice Agent. Vui lòng đóng và thử lại.");
    }
  }, [connect]);

  const handleEvent = useCallback(
    (event: VoiceNativeEvent) => {
      switch (event.type) {
        case "speech_started":
          // This is emitted by Android as soon as it detects human speech,
          // before a partial/final transcript is available.
          recordVoiceActivity();
          clearSpeechHintTimer();
          setSpeechHint(null);
          setStatus("listening");
          return;
        case "speech_hint":
          if (event.text?.trim()) {
            clearSpeechHintTimer();
            setSpeechHint(event.text.trim());
            speechHintTimerRef.current = setTimeout(() => {
              setSpeechHint(null);
              speechHintTimerRef.current = null;
            }, 3200);
          }
          return;
        case "connected":
          isConnectedRef.current = true;
          reconnectAttemptRef.current = 0;
          setError(null);
          if (!hasGreetedRef.current) {
            hasGreetedRef.current = true;
            greetingInProgressRef.current = true;
            const greeting = greetingRef.current;
            setAssistantText(greeting);
            setConversation([
              {
                id: createConversationId(),
                speaker: "assistant",
                text: greeting,
              },
            ]);
            setStatus("speaking");
            armSpeakingTimeout();
            void VoiceAudio?.speakGreeting(greeting);
          } else if (!greetingInProgressRef.current && !isMutedRef.current) {
            void VoiceAudio?.resumeCapture();
          }
          return;
        case "listening":
          greetingInProgressRef.current = false;
          clearResponseTimer();
          clearSpeakingTimer();
          isMutedRef.current = false;
          setIsMuted(false);
          setThinkingDetail(null);
          setStatus("listening");
          return;
        case "listening_paused":
          clearResponseTimer();
          clearSpeechHintTimer();
          isMutedRef.current = true;
          setIsMuted(true);
          setMicLevel(0);
          setSpeechHint(null);
          return;
        case "rms":
          if (typeof event.level === "number") {
            setMicLevel(Math.max(0, Math.min(1, event.level)));
          }
          return;
        case "stt":
          setMicLevel(0);
          setThinkingDetail(null);
          if (event.text?.trim()) {
            recordVoiceActivity();
            const userText = event.text.trim();
            const assistantId = createConversationId();
            pendingAssistantIdRef.current = assistantId;
            setTranscript(userText);
            setConversation((previous) => [
              ...previous,
              { id: createConversationId(), speaker: "user", text: userText },
              {
                id: assistantId,
                speaker: "assistant",
                text: "",
                isPending: true,
              },
            ]);
          }
          setAssistantText(null);
          setStatus("thinking");
          armResponseTimeout();
          return;
        case "stt_partial":
          // Android SpeechRecognizer emits this locally while the person is
          // talking. It is intentionally not sent to the LLM until final.
          clearSpeechHintTimer();
          setSpeechHint(null);
          setTranscript(event.text || null);
          recordVoiceActivity();
          setStatus("listening");
          return;
        case "thinking":
          // SpeechRecognizer has ended the user's turn or Voice Agent is executing an MCP tool.
          setMicLevel(0);
          if (event.text?.trim()) {
            setThinkingDetail(event.text.trim());
          }
          setStatus("thinking");
          return;
        case "tts": {
          if (!isRenderableAssistantSegment(event.text)) {
            return;
          }
          const segment = event.text!.trim();
          setAssistantText((previous) => {
            if (
              !previous ||
              previous === segment ||
              previous.endsWith(segment)
            ) {
              return segment;
            }
            return `${previous} ${segment}`;
          });
          setConversation((previous) => {
            const pendingId = pendingAssistantIdRef.current;
            if (!pendingId) return previous;
            return previous.map((entry) =>
              entry.id === pendingId
                ? {
                    ...entry,
                    text: entry.text ? `${entry.text} ${segment}` : segment,
                    isPending: false,
                  }
                : entry,
            );
          });
          if (event.state === "start" || event.state === "sentence_start") {
            clearResponseTimer();
            setThinkingDetail(null);
            setError(null);
            setStatus("speaking");
            armSpeakingTimeout();
          }
          return;
        }
        case "tts_progress":
          if (wantsSessionRef.current && speakingTimerRef.current) {
            armSpeakingTimeout();
          }
          return;
        case "tts_finished":
          clearSpeakingTimer();
          greetingInProgressRef.current = false;
          setStatus((current) =>
            current === "speaking"
              ? resolvePhaseAfterTtsFinished({ isConnected: isConnectedRef.current })
              : current,
          );
          return;
        case "tool_result": {
          const toolResult = toVoiceToolResult(event);
          const pendingId = pendingAssistantIdRef.current;
          if (toolResult && pendingId) {
            setConversation((previous) =>
              previous.map((entry) =>
                entry.id === pendingId ? { ...entry, toolResult } : entry,
              ),
            );
          }
          return;
        }
        case "guidance_started": {
          const { jobId, startStatus, destinationId, destinationName } = event;
          const guidanceKind =
            event.guidanceKind ??
            (event.workflowCode === "SEARCH_AND_GUIDE_TO_BOOK"
              ? "BOOK_GUIDANCE"
              : event.workflowCode === "SEARCH_AND_GUIDE_TO_FACILITY"
                ? "LOCATION_GUIDANCE"
                : undefined);
          const robotId =
            event.robotId?.trim() ||
            event.execution_mode?.trim() ||
            event.runtimeId?.trim();
          if (
            !jobId ||
            !destinationId ||
            !destinationName ||
            !robotId ||
            (guidanceKind !== "BOOK_GUIDANCE" && guidanceKind !== "LOCATION_GUIDANCE") ||
            (startStatus !== "ACCEPTED" && startStatus !== "FAILED")
          ) {
            return;
          }
          clearResponseTimer();
          clearSpeakingTimer();
          if (startStatus === "FAILED") {
            setError("Robot chưa sẵn sàng để dẫn đường lúc này.");
            return;
          }
          setGuidanceStart({
            jobId,
            guidanceKind,
            startStatus,
            destinationId,
            destinationName,
            robotId,
          });
          return;
        }
        case "disconnected":
          isConnectedRef.current = false;
          clearResponseTimer();
          clearSpeakingTimer();
          if (wantsSessionRef.current) {
            setStatus("disconnected");
            void reconnect();
          }
          return;
        case "error":
          clearResponseTimer();
          clearSpeakingTimer();
          greetingInProgressRef.current = false;
          setError(event.text || "Voice Agent gặp lỗi âm thanh.");
          setStatus("error");
          return;
      }
    },
    [armResponseTimeout, armSpeakingTimeout, clearResponseTimer, clearSpeakingTimer, clearSpeechHintTimer, reconnect, recordVoiceActivity],
  );

  const resetLocalSession = useCallback(() => {
    wantsSessionRef.current = false;
    isConnectedRef.current = false;
    isMutedRef.current = false;
    clearReconnectTimer();
    clearResponseTimer();
    clearSpeakingTimer();
    clearSpeechHintTimer();
    reconnectAttemptRef.current = 0;
    hasGreetedRef.current = false;
    greetingInProgressRef.current = false;
    greetingRef.current = OPENING_GREETING;
    pendingAssistantIdRef.current = null;
    setIsMuted(false);
    setMicLevel(0);
    setThinkingDetail(null);
    setSpeechHint(null);
    setStatus("idle");
    setTranscript(null);
    setAssistantText(null);
    setVoiceActivitySequence(0);
    setConversation([]);
    setGuidanceStart(null);
  }, [clearReconnectTimer, clearResponseTimer, clearSpeakingTimer, clearSpeechHintTimer]);

  const toggleMute = useCallback(async (): Promise<void> => {
    recordVoiceActivity();
    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    if (nextMuted) {
      await VoiceAudio?.pauseCapture();
    } else {
      await VoiceAudio?.resumeCapture();
    }
  }, [recordVoiceActivity]);

  const interruptSpeaking = useCallback(async (): Promise<void> => {
    recordVoiceActivity();
    clearResponseTimer();
    clearSpeakingTimer();
    greetingInProgressRef.current = false;
    setThinkingDetail(null);
    await VoiceAudio?.interruptSpeaking();
    if (isConnectedRef.current && !isMutedRef.current) {
      setStatus("listening");
    }
  }, [clearResponseTimer, clearSpeakingTimer, recordVoiceActivity]);

  const stop = useCallback(async (): Promise<void> => {
    if (nativeSessionEndedRef.current && !wantsSessionRef.current) {
      await endingPromiseRef.current;
      return;
    }
    resetLocalSession();
    setStatus("ending");
    if (nativeSessionEndedRef.current) return;
    if (!endingPromiseRef.current) {
      nativeSessionEndedRef.current = true;
      endingPromiseRef.current = Promise.resolve(VoiceAudio?.endSession())
        .catch(() => {
          // The modal can still close if Android has already torn the session down.
        })
        .finally(() => {
          endingPromiseRef.current = null;
        });
    }
    await endingPromiseRef.current;
  }, [resetLocalSession]);

  const start = useCallback(async (greeting = OPENING_GREETING) => {
    await endingPromiseRef.current;
    resetLocalSession();
    nativeSessionEndedRef.current = false;
    wantsSessionRef.current = true;
    hasGreetedRef.current = true;
    greetingInProgressRef.current = true;
    greetingRef.current = greeting;
    setError(null);
    try {
      await requestMicrophonePermission();
      if (!wantsSessionRef.current) return;
      if (!activeWsUrl) {
        throw new Error(
          "Chưa cấu hình địa chỉ kết nối trợ lý giọng nói.",
        );
      }
      if (!VoiceAudio) {
        throw new Error(
          "Bản APK này chưa có native voice-audio module. Hãy dùng development/EAS build, không dùng Expo Go.",
        );
      }
      // Show greeting immediately, then await WS connect & WakeWord mic release before speaking
      // so connect()'s internal disconnect()/releaseAudio() cannot cancel the greeting TTS.
      setAssistantText(greeting);
      setConversation([
        {
          id: createConversationId(),
          speaker: "assistant",
          text: greeting,
        },
      ]);
      setStatus("speaking");
      armSpeakingTimeout();
      const connectPromise = connect({ preserveSpeakingStatus: true });
      await Promise.all([
        connectPromise,
        waitForMicReleaseRef.current ? waitForMicReleaseRef.current() : Promise.resolve(),
      ]);
      if (!wantsSessionRef.current) return;
      void VoiceAudio.speakGreeting(greeting);
    } catch (cause) {
      if (!wantsSessionRef.current) return;
      clearSpeakingTimer();
      greetingInProgressRef.current = false;
      void stopSpeaking();
      setError(
        cause instanceof Error
          ? cause.message
          : "Không thể bắt đầu cuộc trò chuyện.",
      );
      setStatus("error");
    }
  }, [activeWsUrl, armSpeakingTimeout, clearSpeakingTimer, connect, resetLocalSession]);

  useEffect(() => {
    const subscription = addVoiceEventListener(handleEvent);
    return () => {
      subscription?.remove();
      void stop();
    };
  }, [handleEvent, stop]);

  return {
    status,
    error,
    transcript,
    assistantText,
    voiceActivitySequence,
    conversation,
    guidanceStart,
    isMuted,
    micLevel,
    thinkingDetail,
    speechHint,
    toggleMute,
    interruptSpeaking,
    start,
    stop,
  };
}

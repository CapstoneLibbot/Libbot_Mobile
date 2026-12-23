import { requireOptionalNativeModule } from "expo-modules-core";

export type VoiceNativeEvent = {
  type:
    | "connected"
    | "disconnected"
    | "error"
    | "stt"
    | "stt_partial"
    | "speech_started"
    | "speech_hint"
    | "rms"
    | "thinking"
    | "tts"
    | "tts_progress"
    | "tts_finished"
    | "listening"
    | "listening_paused"
    | "tool_result"
    | "guidance_started"
    | "session_ended";
  text?: string;
  level?: number;
  state?: string;
  code?: string;
  tool?: "search_books" | "search_locations";
  query?: string;
  totalMatches?: number;
  books?: VoiceBookResult[];
  locations?: VoiceLocationResult[];
  jobId?: string;
  workflowCode?: string;
  guidanceKind?: GuidanceKind;
  startStatus?: "ACCEPTED" | "FAILED";
  destinationId?: string;
  destinationName?: string;
  robotId?: string;
  execution_mode?: string;
  runtimeId?: string;
};

export type GuidanceKind = "BOOK_GUIDANCE" | "LOCATION_GUIDANCE";

/** Presentation-safe records sent by the LiBot Voice Agent server after an MCP tool call. */
export interface VoiceBookResult {
  bookId: string;
  title: string;
  author: string;
  floorName?: string | null;
  shelfName?: string | null;
  levelNumber?: number | null;
  guidanceStatus?: string | null;
  canGuide: boolean;
  mapId?: string | null;
  endpointId?: string | null;
  targetX?: number | null;
  targetY?: number | null;
  targetTheta?: number | null;
}

export interface VoiceLocationResult {
  endpointId: string;
  name: string;
  floorName?: string | null;
  guidanceStatus?: string | null;
  canGuide: boolean;
  mapId?: string | null;
  targetX?: number | null;
  targetY?: number | null;
  targetTheta?: number | null;
}

export interface VoiceAudioNativeModule {
  addListener(
    eventName: "onVoiceEvent",
    listener: (event: VoiceNativeEvent) => void,
  ): { remove(): void };
  warmup(): Promise<void>;
  connect(url: string, deviceId: string, robotId?: string): Promise<void>;
  disconnect(): Promise<void>;
  speakGreeting(text: string): Promise<void>;
  speakAnnouncement(text: string): Promise<void>;
  stopSpeaking(): Promise<void>;
  interruptSpeaking(): Promise<void>;
  resumeCapture(): Promise<void>;
  pauseCapture(): Promise<void>;
  abort(): Promise<void>;
  endSession(): Promise<void>;
}

const VoiceAudio =
  requireOptionalNativeModule<VoiceAudioNativeModule>("VoiceAudio");

export function addVoiceEventListener(
  listener: (event: VoiceNativeEvent) => void,
): { remove(): void } | undefined {
  if (!VoiceAudio) return undefined;
  return VoiceAudio.addListener("onVoiceEvent", listener);
}

export function warmupVoiceAudio(): Promise<void> {
  if (!VoiceAudio?.warmup) {
    return Promise.resolve();
  }
  return VoiceAudio.warmup();
}

export function speakAnnouncement(text: string): Promise<void> {
  if (!VoiceAudio?.speakAnnouncement) {
    return Promise.resolve();
  }
  return VoiceAudio.speakAnnouncement(text);
}

export function stopSpeaking(): Promise<void> {
  if (!VoiceAudio?.stopSpeaking) {
    return Promise.resolve();
  }
  return VoiceAudio.stopSpeaking();
}

export default VoiceAudio;

export type GuidancePhase =
  | "IDLE"
  | "DEPARTING"
  | "NAVIGATING"
  | "ARRIVED"
  | "FAILED";

export const GUIDANCE_SPEECH_TEXTS = {
  START: "Mời bạn đi theo tôi",
  ARRIVED: "Đã đến nơi rồi",
  ERROR: "Đã có lỗi xảy ra",
} as const;

export const GUIDANCE_TRANSITION_DELAY_MS = 1800;

export interface GuidanceAnnouncerState {
  phase: GuidancePhase;
  announcedJobId: string | null;
}

export const INITIAL_GUIDANCE_ANNOUNCER_STATE: GuidanceAnnouncerState = {
  phase: "IDLE",
  announcedJobId: null,
};

export const guidanceAnnouncerTransitions = {
  sessionStarted(jobId: string, current: GuidanceAnnouncerState = INITIAL_GUIDANCE_ANNOUNCER_STATE): {
    state: GuidanceAnnouncerState;
    shouldSpeak: boolean;
    speechText?: string;
  } {
    if (!jobId || current.announcedJobId === jobId) {
      return { state: current, shouldSpeak: false };
    }
    return {
      state: { phase: "DEPARTING", announcedJobId: jobId },
      shouldSpeak: true,
      speechText: GUIDANCE_SPEECH_TEXTS.START,
    };
  },

  departingCompleted(current: GuidanceAnnouncerState): GuidanceAnnouncerState {
    if (current.phase === "DEPARTING") {
      return { ...current, phase: "NAVIGATING" };
    }
    return current;
  },

  arrived(current: GuidanceAnnouncerState): {
    state: GuidanceAnnouncerState;
    shouldSpeak: boolean;
    speechText: string;
  } {
    return {
      state: { ...current, phase: "ARRIVED" },
      shouldSpeak: true,
      speechText: GUIDANCE_SPEECH_TEXTS.ARRIVED,
    };
  },

  failed(current: GuidanceAnnouncerState): {
    state: GuidanceAnnouncerState;
    shouldSpeak: boolean;
    speechText: string;
  } {
    return {
      state: { ...current, phase: "FAILED" },
      shouldSpeak: true,
      speechText: GUIDANCE_SPEECH_TEXTS.ERROR,
    };
  },

  reset(): GuidanceAnnouncerState {
    return INITIAL_GUIDANCE_ANNOUNCER_STATE;
  },
};

export interface GuidanceAnnouncementRecord {
  started: boolean;
  terminal: boolean;
  spokenNotifyKeys: Set<string>;
}

/**
 * Job-scoped announcement guard so a guidance session never repeats its start
 * or terminal speech even if GuidanceScreen remounts during navigation.
 */
export class GuidanceAnnouncementRegistry {
  private records = new Map<string, GuidanceAnnouncementRecord>();

  hasAnnouncedStart(jobId?: string | null): boolean {
    if (!jobId) return false;
    return Boolean(this.records.get(jobId)?.started);
  }

  markStartAnnounced(jobId?: string | null): boolean {
    if (!jobId) return false;
    const existing = this.records.get(jobId);
    if (existing?.started) return false;
    this.records.set(jobId, {
      started: true,
      terminal: existing?.terminal ?? false,
      spokenNotifyKeys: existing?.spokenNotifyKeys ?? new Set<string>(),
    });
    return true;
  }

  markTerminalAnnounced(jobId?: string | null): boolean {
    if (!jobId) return false;
    const existing = this.records.get(jobId);
    if (existing?.terminal) return false;
    this.records.set(jobId, {
      started: existing?.started ?? false,
      terminal: true,
      spokenNotifyKeys: existing?.spokenNotifyKeys ?? new Set<string>(),
    });
    return true;
  }

  hasNotifySpoken(jobId?: string | null): boolean {
    if (!jobId) return false;
    return (this.records.get(jobId)?.spokenNotifyKeys.size ?? 0) > 0;
  }

  markNotifySpoken(jobId: string | null | undefined, notifyKey: string): boolean {
    const normalizedKey = notifyKey.trim();
    if (!jobId || !normalizedKey) return false;
    const existing = this.records.get(jobId);
    const spokenNotifyKeys = existing?.spokenNotifyKeys ?? new Set<string>();
    if (spokenNotifyKeys.has(normalizedKey)) return false;
    spokenNotifyKeys.add(normalizedKey);
    this.records.set(jobId, {
      started: existing?.started ?? false,
      terminal: existing?.terminal ?? false,
      spokenNotifyKeys,
    });
    return true;
  }

  clearJob(jobId?: string | null): void {
    if (!jobId) return;
    this.records.delete(jobId);
  }

  resetAll(): void {
    this.records.clear();
  }
}

export const guidanceAnnouncementRegistry = new GuidanceAnnouncementRegistry();

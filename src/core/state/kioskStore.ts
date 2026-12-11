import { create } from "zustand";
import type { ExternalRobotActivity } from "@/features/guidance/domain/robotActivityMapper";
import { guidanceAnnouncementRegistry } from "@/features/guidance/domain/guidanceAnnouncerState";
import type { GuidanceSession } from "@/features/guidance/types/guidance.types";

export interface KioskState {
  kioskSessionId: string;
  activeJobId: string | null;
  activeGuidanceSession: GuidanceSession | null;
  externalRobotActivity: ExternalRobotActivity | null;
  lastInteractionAt: number;
  selectedFacilityId: string | null;
  isVoiceActive: boolean;
  setActiveJobId: (jobId: string | null) => void;
  setActiveGuidanceSession: (session: GuidanceSession | null) => void;
  setExternalRobotActivity: (activity: ExternalRobotActivity | null) => void;
  setSelectedFacilityId: (facilityId: string | null) => void;
  setVoiceActive: (active: boolean) => void;
  recordInteraction: () => void;
  resetKioskSession: () => void;
}

export const generateSessionId = (): string =>
  `kiosk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export const useKioskStore = create<KioskState>((set) => ({
  kioskSessionId: generateSessionId(),
  activeJobId: null,
  activeGuidanceSession: null,
  externalRobotActivity: null,
  lastInteractionAt: Date.now(),
  selectedFacilityId: null,
  isVoiceActive: false,
  setActiveJobId: (jobId: string | null) =>
    set({ activeJobId: jobId, lastInteractionAt: Date.now() }),
  setActiveGuidanceSession: (session: GuidanceSession | null) =>
    set({ activeGuidanceSession: session, activeJobId: session?.jobId ?? null, lastInteractionAt: Date.now() }),
  setExternalRobotActivity: (externalRobotActivity: ExternalRobotActivity | null) =>
    set({ externalRobotActivity }),
  setSelectedFacilityId: (facilityId: string | null) =>
    set({ selectedFacilityId: facilityId, lastInteractionAt: Date.now() }),
  setVoiceActive: (active: boolean) =>
    set({ isVoiceActive: active, lastInteractionAt: Date.now() }),
  recordInteraction: () => set({ lastInteractionAt: Date.now() }),
  resetKioskSession: () => {
    guidanceAnnouncementRegistry.resetAll();
    set({
      kioskSessionId: generateSessionId(),
      activeJobId: null,
      activeGuidanceSession: null,
      selectedFacilityId: null,
      isVoiceActive: false,
      lastInteractionAt: Date.now(),
    });
  },
}));

import { create } from "zustand";
import type { ExternalRobotActivity } from "@/features/guidance/domain/robotActivityMapper";
import { guidanceAnnouncementRegistry } from "@/features/guidance/domain/guidanceAnnouncerState";
import type { GuidanceSession } from "@/features/guidance/types/guidance.types";

export type PairingStatus = "checking" | "unpaired" | "revoked" | "paired";

export interface MobileState {
  mobileSessionId: string;
  pairingStatus: PairingStatus;
  pairingNotice: string | null;
  activeJobId: string | null;
  activeGuidanceSession: GuidanceSession | null;
  externalRobotActivity: ExternalRobotActivity | null;
  lastInteractionAt: number;
  selectedFacilityId: string | null;
  isVoiceActive: boolean;
  setPairingStatus: (status: PairingStatus, notice?: string | null) => void;
  setActiveJobId: (jobId: string | null) => void;
  setActiveGuidanceSession: (session: GuidanceSession | null) => void;
  setExternalRobotActivity: (activity: ExternalRobotActivity | null) => void;
  setSelectedFacilityId: (facilityId: string | null) => void;
  setVoiceActive: (active: boolean) => void;
  recordInteraction: () => void;
  resetMobileSession: () => void;
}

export const generateSessionId = (): string =>
  `mobile-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export const useMobileStore = create<MobileState>((set) => ({
  mobileSessionId: generateSessionId(),
  pairingStatus: "checking",
  pairingNotice: null,
  activeJobId: null,
  activeGuidanceSession: null,
  externalRobotActivity: null,
  lastInteractionAt: Date.now(),
  selectedFacilityId: null,
  isVoiceActive: false,
  setPairingStatus: (pairingStatus: PairingStatus, pairingNotice: string | null = null) =>
    set({ pairingStatus, pairingNotice }),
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
  resetMobileSession: () => {
    guidanceAnnouncementRegistry.resetAll();
    set({
      mobileSessionId: generateSessionId(),
      activeJobId: null,
      activeGuidanceSession: null,
      selectedFacilityId: null,
      isVoiceActive: false,
      lastInteractionAt: Date.now(),
    });
  },
}));

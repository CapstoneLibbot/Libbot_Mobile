import { describe, expect, it } from "vitest";
import { guidanceAnnouncementRegistry } from "@/features/guidance/domain/guidanceAnnouncerState";
import { useMobileStore } from "../mobileStore";

describe("Kiosk Zustand Store (src/core/state)", () => {
  it("initializes with default kiosk state", () => {
    const state = useMobileStore.getState();
    expect(state.mobileSessionId).toBeDefined();
    expect(state.activeJobId).toBeNull();
    expect(state.selectedFacilityId).toBeNull();
    expect(typeof state.lastInteractionAt).toBe("number");
  });

  it("updates activeJobId and records interaction timestamp", () => {
    const store = useMobileStore.getState();
    const previousTime = store.lastInteractionAt;

    store.setActiveJobId("job-12345");
    const newState = useMobileStore.getState();

    expect(newState.activeJobId).toBe("job-12345");
    expect(newState.lastInteractionAt).toBeGreaterThanOrEqual(previousTime);
  });

  it("records interaction without changing active job", () => {
    const store = useMobileStore.getState();
    store.setActiveJobId("job-keep-active");
    const initialTime = store.lastInteractionAt;

    store.recordInteraction();
    const state = useMobileStore.getState();

    expect(state.activeJobId).toBe("job-keep-active");
    expect(state.lastInteractionAt).toBeGreaterThanOrEqual(initialTime);
  });

  it("resetMobileSession clears active job, selected facility and generates a fresh session ID", () => {
    const store = useMobileStore.getState();
    store.setActiveJobId("job-to-clear");
    store.setSelectedFacilityId("fac-reading-1");
    guidanceAnnouncementRegistry.markStartAnnounced("job-to-clear");
    const oldSessionId = store.mobileSessionId;

    store.resetMobileSession();
    const resetState = useMobileStore.getState();

    expect(resetState.activeJobId).toBeNull();
    expect(resetState.selectedFacilityId).toBeNull();
    expect(guidanceAnnouncementRegistry.hasAnnouncedStart("job-to-clear")).toBe(false);
    expect(resetState.mobileSessionId).not.toBe(oldSessionId);
    expect(resetState.mobileSessionId).toMatch(/^mobile-/);
  });
});

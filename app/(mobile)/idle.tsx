import { router } from "expo-router";
import React from "react";
import { IdleAttractScreen } from "@/features/idle";
import { useMobileStore } from "@/core/state";

export default function IdleRoute(): React.ReactElement {
  const setActiveGuidanceSession = useMobileStore((state) => state.setActiveGuidanceSession);
  return (
    <IdleAttractScreen
      onNavigateToSearch={() => router.push("/(mobile)/search")}
      onNavigateToFacilities={() => router.push("/(mobile)/facilities")}
      onNavigateToSettings={() => router.push("/(mobile)/settings" as any)}
      onNavigateToBook={(bookId) => {
        router.push(`/(mobile)/books/${bookId}`);
      }}
      onNavigateToLocation={(endpointId) => {
        router.push(`/(mobile)/facilities/${endpointId}`);
      }}
      onGuidanceStarted={(guidance) => {
        setActiveGuidanceSession(guidance);
        const params = new URLSearchParams({
          jobId: guidance.jobId,
          endpointId: guidance.destinationId,
          guidanceKind: guidance.guidanceKind,
          query: guidance.destinationName,
        });
        router.replace(`/(mobile)/guidance/map?${params.toString()}` as any);
      }}
    />
  );
}

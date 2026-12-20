import { FacilitySearchScreen } from "@/features/facilities";
import { router } from "expo-router";
import React from "react";

export default function FacilitiesSearchRoute(): React.ReactElement {
  return (
    <FacilitySearchScreen
      onSelectFacility={(facilityId) => {
        router.push(`/(mobile)/facilities/${facilityId}`);
      }}
      onStartGuidance={(facilityId) => {
        router.push(`/(mobile)/facilities/${encodeURIComponent(facilityId)}/guidance`);
      }}
      onBackToIdle={() => {
        router.replace("/(mobile)/idle");
      }}
    />
  );
}

import { FeedbackScreen } from "@/features/feedback";
import { router, useLocalSearchParams } from "expo-router";
import { useMobileStore } from "@/core/state";
import React from "react";

export default function FeedbackRoute(): React.ReactElement {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const session = useMobileStore((state) => state.activeGuidanceSession);

  return (
    <FeedbackScreen
      jobId={session?.jobId ?? jobId ?? ""}
      guidanceKind={session?.guidanceKind ?? "BOOK_GUIDANCE"}
      terminalStatus={session?.terminalStatus ?? "COMPLETED"}
      destinationName={session?.destinationName ?? "địa điểm đã chọn"}
      onComplete={() => {
        router.replace("/(mobile)/idle");
      }}
      onSkip={() => {
        router.replace("/(mobile)/idle");
      }}
    />
  );
}

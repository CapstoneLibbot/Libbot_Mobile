import { useMutation } from "@tanstack/react-query";
import { getFeedbackRepository } from "@/core/composition";
import { useMobileStore } from "@/core/state";
import {
  FeedbackSubmissionResult,
  SubmitFeedbackRequest,
} from "../types/feedback.types";

export const useSubmitFeedback = () => {
  const resetMobileSession = useMobileStore((state) => state.resetMobileSession);

  return useMutation<FeedbackSubmissionResult, Error, SubmitFeedbackRequest>({
    mutationFn: (req) => getFeedbackRepository().submitFeedback(req),
    onSuccess: () => {
      resetMobileSession();
    },
  });
};

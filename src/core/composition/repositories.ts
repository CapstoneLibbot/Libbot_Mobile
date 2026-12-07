import type { CatalogRepository } from "@/features/catalog/types/catalog.types";
import type { FacilitiesRepository } from "@/features/facilities/types/facility.types";
import type { GuidanceRepository } from "@/features/guidance/types/guidance.types";
import type { FeedbackRepository } from "@/features/feedback/types/feedback.types";
import { HttpFeedbackRepository } from "@/features/feedback/api/feedback.api";
import { HttpCatalogRepository } from "@/features/catalog/api/catalog.api";
import { HttpFacilitiesRepository } from "@/features/facilities/api/facilityGuidance.api";

export interface AppRepositories {
  catalog: CatalogRepository;
  facilities: FacilitiesRepository;
  guidance: GuidanceRepository;
  feedback: FeedbackRepository;
}

const unconfiguredGuidanceRepository: GuidanceRepository = {
  createJob: async () => {
    throw new Error("GuidanceRepository is deprecated; use bookGuidanceApi or facilityGuidanceApi.");
  },
  getJob: async () => {
    throw new Error("GuidanceRepository is deprecated; use bookGuidanceApi or facilityGuidanceApi.");
  },
  cancelJob: async () => {
    throw new Error("GuidanceRepository is deprecated; use bookGuidanceApi or facilityGuidanceApi.");
  },
  completeJob: async () => {
    throw new Error("GuidanceRepository is deprecated; use bookGuidanceApi or facilityGuidanceApi.");
  },
};

export const appRepositories: AppRepositories = {
  catalog: new HttpCatalogRepository(),
  facilities: new HttpFacilitiesRepository(),
  guidance: unconfiguredGuidanceRepository,
  feedback: new HttpFeedbackRepository(),
};

export const getCatalogRepository = (): CatalogRepository =>
  appRepositories.catalog;
export const getFacilitiesRepository = (): FacilitiesRepository =>
  appRepositories.facilities;
export const getGuidanceRepository = (): GuidanceRepository =>
  appRepositories.guidance;
export const getFeedbackRepository = (): FeedbackRepository =>
  appRepositories.feedback;

export const setCatalogRepository = (repository: CatalogRepository): void => {
  appRepositories.catalog = repository;
};

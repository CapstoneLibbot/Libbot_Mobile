import type { CatalogRepository } from "@/features/books/types/book.types";
import type { FacilitiesRepository } from "@/features/facilities/types/facility.types";
import type { FeedbackRepository } from "@/features/feedback/types/feedback.types";
import { HttpFeedbackRepository } from "@/features/feedback/api/feedback.api";
import { HttpBooksRepository } from "@/features/books/api/books.api";
import { HttpFacilitiesRepository } from "@/features/facilities/api/facilityGuidance.api";

export interface AppRepositories {
  catalog: CatalogRepository;
  facilities: FacilitiesRepository;
  feedback: FeedbackRepository;
}

export const appRepositories: AppRepositories = {
  catalog: new HttpBooksRepository(),
  facilities: new HttpFacilitiesRepository(),
  feedback: new HttpFeedbackRepository(),
};

export const getCatalogRepository = (): CatalogRepository =>
  appRepositories.catalog;
export const getFacilitiesRepository = (): FacilitiesRepository =>
  appRepositories.facilities;
export const getFeedbackRepository = (): FeedbackRepository =>
  appRepositories.feedback;

export const setCatalogRepository = (repository: CatalogRepository): void => {
  appRepositories.catalog = repository;
};

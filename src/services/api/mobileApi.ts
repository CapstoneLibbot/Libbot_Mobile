import { apiClient } from "./client";
import type { GuidanceMapEndpoint, GuidanceMapZone } from "@/features/guidance/types/guidance.types";
import type { LibraryMapMetadata } from "@/features/guidance/utils/libraryMapCoordinates";

interface WrappedResponse<T> {
  success: boolean;
  data: T;
  message?: string;
}

export type GuidanceEligibilityStatus =
  | "CAN_GUIDE"
  | "DIFFERENT_FLOOR"
  | "DIFFERENT_MAP"
  | "SHELF_NOT_MAPPED"
  | "OUT_OF_STOCK"
  | "ROBOT_UNAVAILABLE";

export interface MobileContextData {
  robotId: string;
  robotName: string;
  connectionState: string;
  localizationState: string;
  battery: number | null;
  activeMapId: string | null;
  mapName: string | null;
  floorId: string | null;
  floorName: string | null;
  bookGuidanceWorkflowId: string | null;
  facilityGuidanceWorkflowId: string | null;
  endpoints: Array<{
    id: string;
    mapId: string;
    name: string;
    endpointType?: "WAYPOINT" | "CHARGER" | "PARK";
    positionX: number;
    positionY: number;
    theta: number;
    isActive: boolean;
  }>;
  zones: GuidanceMapZone[];
}

export interface MobileBookItem {
  bookId: string;
  isbn?: string | null;
  title: string;
  author: string;
  categoryName: string | null;
  image: string | null;
  availableCopies: number;
  floorName: string | null;
  shelfName: string | null;
  levelNumber: number | null;
  endpointId: string | null;
  guidanceStatus: GuidanceEligibilityStatus;
  canGuide: boolean;
}

export interface MobileBooksPage {
  items: MobileBookItem[];
  page: number;
  pageSize: number;
  totalCount: number;
  hasMore: boolean;
}

export interface MobileFacilityItem {
  facilityId: string;
  name: string;
  type: string;
  floorId: string;
  floorName: string;
  mapId: string;
  endpointId: string;
  isCurrentFloor: boolean;
  guidanceStatus: GuidanceEligibilityStatus;
  canGuide: boolean;
}

export interface MobileFacilitiesPage {
  items: MobileFacilityItem[];
  page: number;
  pageSize: number;
  totalCount: number;
  hasMore: boolean;
}

export interface JobProgressData {
  jobId: string;
  status: string;
  currentStep?: number | string | null;
  currentStepName?: string | null;
  currentStepType?: string | null;
  error?: string | null;
  steps?: Array<{
    id?: string;
    sequence: number;
    name: string;
    type?: string;
    stepType?: string;
    status: string;
    input?: { channel?: string; content?: string; message?: string } | null;
    error?: string | null;
  }>;
}

function unwrap<T>(res: { data: WrappedResponse<T> }): T {
  return res.data.data;
}

export const mobileApi = {
  async getContext(): Promise<MobileContextData> {
    const res = await apiClient.get<WrappedResponse<MobileContextData>>("/mobile/context");
    return unwrap(res);
  },

  async getBooks(params: {
    search?: string;
    categoryId?: string;
    categoryName?: string;
    onlyGuideReady?: boolean;
    page?: number;
    pageSize?: number;
  }): Promise<MobileBooksPage> {
    const res = await apiClient.get<WrappedResponse<MobileBooksPage>>("/mobile/books", {
      params: {
        ...(params.search?.trim() ? { search: params.search.trim() } : {}),
        ...(params.categoryId ? { categoryId: params.categoryId } : {}),
        ...(params.categoryName && params.categoryName !== "All"
          ? { categoryName: params.categoryName }
          : {}),
        onlyGuideReady: Boolean(params.onlyGuideReady),
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 20,
      },
    });
    return unwrap(res);
  },

  async getFacilities(params: {
    search?: string;
    floorId?: string;
    onlyCurrentFloor?: boolean;
    page?: number;
    pageSize?: number;
  }): Promise<MobileFacilitiesPage> {
    const res = await apiClient.get<WrappedResponse<MobileFacilitiesPage>>("/mobile/facilities", {
      params: {
        ...(params.search?.trim() ? { search: params.search.trim() } : {}),
        ...(params.floorId ? { floorId: params.floorId } : {}),
        onlyCurrentFloor: params.onlyCurrentFloor ?? true,
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 20,
      },
    });
    return unwrap(res);
  },

  async getMapGrid(mapId: string): Promise<LibraryMapMetadata | null> {
    const res = await apiClient.get<
      WrappedResponse<{
        id: string;
        name: string;
        width?: number | null;
        height?: number | null;
        resolution?: number | null;
        originX?: number | null;
        originY?: number | null;
        originYaw?: number | null;
      }>
    >(`/maps/${encodeURIComponent(mapId)}`);
    const saved = unwrap(res);
    if (
      !saved
      || typeof saved.width !== "number"
      || !Number.isInteger(saved.width)
      || saved.width <= 0
      || typeof saved.height !== "number"
      || !Number.isInteger(saved.height)
      || saved.height <= 0
      || typeof saved.resolution !== "number"
      || saved.resolution <= 0
      || typeof saved.originX !== "number"
      || typeof saved.originY !== "number"
    ) {
      return null;
    }

    let previewUri: string | undefined;
    try {
      const previewRes = await apiClient.get<ArrayBuffer>(
        `/maps/${encodeURIComponent(mapId)}/preview`,
        { responseType: "arraybuffer" },
      );
      const bytes = new Uint8Array(previewRes.data);
      if (bytes.length > 0) {
        let binary = "";
        const chunkSize = 8192;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
        }
        const b64 = typeof globalThis.btoa === "function" ? globalThis.btoa(binary) : "";
        if (b64) {
          previewUri = `data:image/png;base64,${b64}`;
        }
      }
    } catch {
      // Fallback to grid + vector overlays if preview image is unavailable
    }

    return {
      id: saved.id,
      name: saved.name,
      version: "1",
      imageWidth: saved.width,
      imageHeight: saved.height,
      resolution: saved.resolution,
      origin: [saved.originX, saved.originY, saved.originYaw ?? 0],
      obstacles: [],
      previewUri,
    };
  },

  mapContextEndpoints(context: MobileContextData): GuidanceMapEndpoint[] {
    return (context.endpoints ?? []).map((ep) => ({
      id: ep.id,
      mapId: ep.mapId,
      name: ep.name,
      ...(ep.endpointType ? { endpointType: ep.endpointType } : {}),
      x: ep.positionX,
      y: ep.positionY,
      theta: ep.theta,
      isActive: ep.isActive,
    }));
  },

  async startBookGuidance(payload: {
    bookId: string;
    bookItemId?: string;
    robotId?: string;
    query?: string;
  }): Promise<{ jobId: string; workflowId?: string }> {
    const res = await apiClient.post<WrappedResponse<{ jobId: string; workflowId?: string }>>(
      "/book-guidance/start",
      payload,
    );
    return unwrap(res);
  },

  async startFacilityGuidance(payload: {
    facilityId: string;
    robotId?: string;
    query?: string;
  }): Promise<{ jobId: string; workflowId?: string }> {
    const res = await apiClient.post<WrappedResponse<{ jobId: string; workflowId?: string }>>(
      "/facility-guidance/start",
      payload,
    );
    return unwrap(res);
  },

  async createJob(payload: {
    workflowId: string;
    robotId: string;
    mapId: string;
    name?: string;
    scopeContext: Record<string, unknown>;
  }): Promise<{ id: string; status: string }> {
    const res = await apiClient.post<WrappedResponse<{ id: string; status: string }>>(
      "/jobs",
      {
        ...payload,
        priority: "HIGH",
      },
    );
    return unwrap(res);
  },

  async startJob(jobId: string): Promise<void> {
    await apiClient.post(`/jobs/${encodeURIComponent(jobId)}/start`, {});
  },

  async cancelJob(jobId: string): Promise<void> {
    await apiClient.post(`/jobs/${encodeURIComponent(jobId)}/cancel`);
  },

  async getJobProgress(jobId: string): Promise<JobProgressData> {
    const res = await apiClient.get<WrappedResponse<JobProgressData>>(
      `/jobs/${encodeURIComponent(jobId)}/progress`,
    );
    return unwrap(res);
  },
};

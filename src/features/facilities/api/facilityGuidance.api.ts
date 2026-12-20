import { apiClient } from "@/services/api/client";
import { mobileApi, type MobileFacilityItem } from "@/services/api/mobileApi";
import type {
  FacilitiesRepository,
  FacilityDetail,
  FacilityEndpoint,
  FacilitySearchFilter,
  FacilitySearchItem,
  FacilitySearchPage,
  FacilityType,
} from "../types/facility.types";

interface FacilityDetailDto {
  facilityId: string;
  name: string;
  type: FacilityType;
  description?: string | null;
  location: {
    mapId: string;
    mapName: string;
    mapWidth: number;
    mapHeight: number;
    endpoint: {
      endpointId: string;
      name: string;
      x: number;
      y: number;
      theta: number;
    };
  };
  actions?: string[];
}

function mapEndpoint(
  endpoint: FacilityDetailDto["location"]["endpoint"],
): FacilityEndpoint {
  return {
    endpointId: endpoint.endpointId,
    name: endpoint.name,
    x: endpoint.x,
    y: endpoint.y,
    theta: endpoint.theta,
  };
}

function mapDetail(dto: FacilityDetailDto): FacilityDetail {
  return {
    id: dto.facilityId,
    name: dto.name,
    type: dto.type,
    description: dto.description,
    location: { ...dto.location, endpoint: mapEndpoint(dto.location.endpoint) },
    actions: Array.isArray(dto.actions) ? dto.actions : [],
  };
}

function mapMobileFacility(item: MobileFacilityItem): FacilitySearchItem {
  return {
    id: item.facilityId,
    name: item.name,
    type: "ENDPOINT",
    mapId: item.mapId,
    mapName: item.floorName,
    floorId: item.floorId,
    floorName: item.floorName,
    endpointId: item.endpointId,
    isCurrentFloor: item.isCurrentFloor,
    guidanceStatus: item.guidanceStatus,
    canGuide: item.canGuide,
  };
}

export const facilityGuidanceApi = {
  async getById(facilityId: string): Promise<FacilityDetail | null> {
    try {
      const response = await apiClient.get<FacilityDetailDto>(
        `/facility-guidance/facilities/${encodeURIComponent(facilityId)}`,
      );
      return mapDetail(response.data);
    } catch (error: unknown) {
      if (
        typeof error === "object" &&
        error !== null &&
        "status" in error &&
        (error as { status: number }).status === 404
      ) {
        return null;
      }
      throw error;
    }
  },
};

export class HttpFacilitiesRepository implements FacilitiesRepository {
  async search(filter?: FacilitySearchFilter): Promise<FacilitySearchItem[]> {
    const page = await this.searchPage({ ...filter, page: 1, pageSize: 50 });
    return page.items;
  }

  async searchPage(
    filter?: FacilitySearchFilter & { page?: number; pageSize?: number },
  ): Promise<FacilitySearchPage> {
    const res = await mobileApi.getFacilities({
      search: filter?.query,
      floorId: filter?.floorId,
      onlyCurrentFloor: filter?.onlyCurrentFloor,
      page: filter?.page ?? 1,
      pageSize: filter?.pageSize ?? 20,
    });
    const items = res.items.map(mapMobileFacility);
    const totalPages = Math.max(1, Math.ceil(res.totalCount / res.pageSize));
    return {
      items: filter?.type ? items.filter((item) => item.type === filter.type) : items,
      page: res.page,
      pageSize: res.pageSize,
      totalCount: res.totalCount,
      totalPages: res.hasMore ? Math.max(totalPages, res.page + 1) : res.page,
    };
  }

  getById(facilityId: string): Promise<FacilityDetail | null> {
    return facilityGuidanceApi.getById(facilityId);
  }
}

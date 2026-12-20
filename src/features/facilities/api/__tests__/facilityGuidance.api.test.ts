import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "@/services/api/client";
import { mobileApi } from "@/services/api/mobileApi";
import {
  facilityGuidanceApi,
  HttpFacilitiesRepository,
} from "../facilityGuidance.api";

vi.mock("@/services/api/client", () => ({
  apiClient: { get: vi.fn() },
}));

vi.mock("@/services/api/mobileApi", () => ({
  mobileApi: { getFacilities: vi.fn() },
}));

describe("facilityGuidanceApi & HttpFacilitiesRepository", () => {
  beforeEach(() => vi.clearAllMocks());

  it("loads facility detail and returns null on 404", async () => {
    const get = vi.mocked(apiClient.get);
    get.mockResolvedValueOnce({
      data: {
        facilityId: "f-1",
        name: "Phòng đọc",
        type: "ENDPOINT",
        location: {
          mapId: "m-1",
          mapName: "Tầng 1",
          mapWidth: 100,
          mapHeight: 100,
          endpoint: { endpointId: "ep-1", name: "Phòng đọc", x: 1, y: 2, theta: 0 },
        },
        actions: ["VIEW_LOCATION", "START_GUIDANCE"],
      },
    });
    const detail = await facilityGuidanceApi.getById("f-1");
    expect(get).toHaveBeenCalledWith("/facility-guidance/facilities/f-1");
    expect(detail?.location.endpoint.endpointId).toBe("ep-1");

    get.mockRejectedValueOnce({ status: 404 });
    await expect(facilityGuidanceApi.getById("missing")).resolves.toBeNull();
  });

  it("HttpFacilitiesRepository.searchPage uses mobileApi.getFacilities", async () => {
    vi.mocked(mobileApi.getFacilities).mockResolvedValueOnce({
      items: [
        {
          facilityId: "ep-1",
          name: "Kệ lịch sử A",
          type: "ENDPOINT",
          floorId: "f-1",
          floorName: "Tầng 1",
          mapId: "m-1",
          endpointId: "ep-1",
          isCurrentFloor: true,
          guidanceStatus: "CAN_GUIDE",
          canGuide: true,
        },
      ],
      page: 2,
      pageSize: 20,
      totalCount: 25,
      hasMore: false,
    });

    const page = await new HttpFacilitiesRepository().searchPage({
      query: "Kệ",
      onlyCurrentFloor: true,
      page: 2,
      pageSize: 20,
    });

    expect(mobileApi.getFacilities).toHaveBeenCalledWith({
      search: "Kệ",
      floorId: undefined,
      onlyCurrentFloor: true,
      page: 2,
      pageSize: 20,
    });
    expect(page.items).toHaveLength(1);
    expect(page.items[0].isCurrentFloor).toBe(true);
    expect(page.items[0].canGuide).toBe(true);
  });
});

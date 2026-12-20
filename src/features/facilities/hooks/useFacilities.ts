import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { getFacilitiesRepository } from "@/core/composition";
import { queryKeys } from "@/core/state";
import { mobileApi } from "@/services/api/mobileApi";
import {
  FacilitySearchFilter,
  FacilitySearchItem,
  FacilitySearchPage,
} from "../types/facility.types";

const DEFAULT_PAGE_SIZE = 20;

export const useFacilities = (filter?: FacilitySearchFilter) => {
  return useQuery<FacilitySearchItem[], Error>({
    queryKey: queryKeys.facilities.list(filter),
    queryFn: () => getFacilitiesRepository().search(filter),
  });
};

export const useInfiniteFacilities = (
  filter?: FacilitySearchFilter,
  pageSize = DEFAULT_PAGE_SIZE,
) => {
  return useInfiniteQuery<FacilitySearchPage, Error>({
    queryKey: [...queryKeys.facilities.list(filter), "infinite", pageSize],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const res = await mobileApi.getFacilities({
        search: filter?.query,
        floorId: filter?.floorId,
        onlyCurrentFloor: filter?.onlyCurrentFloor,
        page: Number(pageParam),
        pageSize,
      });
      const items: FacilitySearchItem[] = res.items.map((item) => ({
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
      }));
      const totalPages = Math.max(1, Math.ceil(res.totalCount / res.pageSize));
      return {
        items,
        page: res.page,
        pageSize: res.pageSize,
        totalCount: res.totalCount,
        totalPages: res.hasMore ? Math.max(totalPages, res.page + 1) : res.page,
      };
    },
    getNextPageParam: (lastPage) =>
      lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined,
  });
};

import { useQuery } from "@tanstack/react-query";
import { appQueryClient } from "@/core/providers/QueryProvider";
import { queryKeys } from "@/core/state";
import { mobileApi } from "@/services/api/mobileApi";
import type { NavigationEndpoint } from "../types/guidance.types";
import type { GuidanceMapEndpoint, GuidanceMapZone } from "../types/guidance.types";
import type { LibraryMapMetadata } from "../utils/libraryMapCoordinates";

const MAP_STALE_TIME_MS = 5 * 60_000;

export function seedEndpointQueryCache(endpoint?: {
  endpointId: string;
  mapId?: string;
  name: string;
  x: number;
  y: number;
  theta: number;
} | null): void {
  if (!endpoint?.endpointId || !endpoint.mapId) return;
  const cached: NavigationEndpoint = {
    id: endpoint.endpointId,
    mapId: endpoint.mapId,
    name: endpoint.name,
    positionX: endpoint.x,
    positionY: endpoint.y,
    theta: endpoint.theta,
    isActive: true,
  };
  appQueryClient.setQueryData(queryKeys.endpoints.detail(endpoint.endpointId), cached);
}

export interface RobotMapOverlays {
  mapMetadata: LibraryMapMetadata | null;
  mapEndpoints: GuidanceMapEndpoint[];
  mapZones: GuidanceMapZone[];
  mapError: string | null;
  endpointsError: string | null;
  zonesError: string | null;
}

export interface RobotMapOverlayOptions {
  includeZones?: boolean;
  runtimeActiveMapId?: string | null;
}

/** Loads robot context (endpoints/zones) + cached map occupancy grid once per activeMapId. */
export function useRobotMapOverlays(
  _selectedEndpointId?: string | null,
  requestedMapId?: string | null,
  options?: RobotMapOverlayOptions,
): RobotMapOverlays {
  const includeZones = options?.includeZones ?? true;
  const runtimeActiveMapId = options?.runtimeActiveMapId ?? null;

  const contextQuery = useQuery({
    queryKey: ["mobile", "context"] as const,
    queryFn: () => mobileApi.getContext(),
    staleTime: 60_000,
  });

  const targetMapId =
    requestedMapId ||
    runtimeActiveMapId ||
    contextQuery.data?.activeMapId ||
    null;

  const mapQuery = useQuery({
    queryKey: queryKeys.maps.detail(targetMapId ?? ""),
    queryFn: () => mobileApi.getMapGrid(targetMapId!),
    enabled: Boolean(targetMapId),
    staleTime: MAP_STALE_TIME_MS,
  });

  const mapEndpoints =
    contextQuery.data && (!targetMapId || contextQuery.data.activeMapId === targetMapId)
      ? mobileApi.mapContextEndpoints(contextQuery.data)
      : [];

  const mapZones =
    includeZones && contextQuery.data && (!targetMapId || contextQuery.data.activeMapId === targetMapId)
      ? (contextQuery.data.zones ?? [])
      : [];

  let mapError: string | null = null;
  if (contextQuery.isError) {
    mapError = "Không tải được thông tin bản đồ từ máy chủ.";
  } else if (mapQuery.isError) {
    mapError = "Không tải được ảnh bản đồ từ máy chủ.";
  } else if (targetMapId && mapQuery.isFetched && !mapQuery.data) {
    mapError = "Dữ liệu bản đồ không hợp lệ.";
  }

  return {
    mapMetadata: mapQuery.data ?? null,
    mapEndpoints,
    mapZones,
    mapError,
    endpointsError: contextQuery.isError ? "Không tải được các điểm trên bản đồ." : null,
    zonesError: includeZones && contextQuery.isError ? "Không tải được vùng trên bản đồ." : null,
  };
}

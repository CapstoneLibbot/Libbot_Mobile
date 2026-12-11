import { apiClient } from "@/services/api/client";
import type { GuidanceMapEndpoint, GuidanceMapZone } from "../types/guidance.types";
import type { GazeboMapMetadata } from "../utils/gazeboMapCoordinates";

interface LibraryEndpointDto {
  id: string;
  mapId: string;
  name: string;
  endpointType?: "WAYPOINT" | "CHARGER" | "PARK";
  positionX: number;
  positionY: number;
  theta: number;
  isActive: boolean;
}
type LibraryZoneDto = GuidanceMapZone;

export interface RobotRuntimeTelemetry {
  timestamp: string;
  pose: { x: number; y: number; yaw: number };
  localizationState: string;
  navigationState: string;
  activeGoalId?: string | null;
  plannedPath?: { x: number; y: number }[] | null;
  error?: string | null;
  battery?: number | null;
  activeMapId?: string | null;
}

export interface NavigationEndpoint {
  id: string;
  mapId: string;
  name: string;
  positionX: number;
  positionY: number;
  theta: number;
  isActive: boolean;
}

export interface RobotRuntime {
  id: string;
  displayName: string;
  kind: "SIM" | "REAL" | string;
  connected: boolean;
  stale: boolean;
  armed: boolean;
  armExpiresAt?: string | null;
  telemetry?: RobotRuntimeTelemetry | null;
}

export interface BookGuidanceStartRequest {
  execution_mode?: string;
  runtimeId?: string;
  endpointId: string;
  bookId?: string;
  bookItemId?: string;
  armLeaseId?: string;
  query?: string;
}

export interface BookGuidanceStartResponse {
  jobId: string;
  execution_mode?: string;
  runtimeId?: string;
  workflowId: string;
  robot?: unknown;
}

export interface BookGuidanceExecution {
  status: string;
  currentStep?: string | null;
  stepRunId?: string | null;
  currentStepType?: string | null;
  expectedEventType?: string | null;
  allowedValues?: string[];
  error?: string | null;
  message?: string | null;
  result?: {
    type?: string | null;
    channel?: string | null;
    status?: string | null;
    message?: string | null;
    failed_step?: string | null;
    results?: {
      step?: string | null;
      step_type?: string | null;
      result?: {
        status?: string | null;
        move_status?: string | null;
        nav2_result_code?: string | null;
        message?: string | null;
      } | null;
    }[];
  } | null;
}

export interface RuntimeArmLease {
  execution_mode: string;
  leaseId: string;
  expiresAt: string;
}

export const bookGuidanceApi = {
  async getLatestRobotMap(): Promise<{ id: string; name: string; version: string } | null> {
    const response = await apiClient.get<{ id: string; name: string; version: string } | null>(
      "/robot-runtimes/real/maps/latest",
    );
    return response.data;
  },

  async getRobotMap(mapId: string): Promise<GazeboMapMetadata | null> {
    const response = await apiClient.get<{
      id: string;
      name: string;
      version: string;
      width: number;
      height: number;
      data?: {
        format?: string;
        resolution?: number;
        origin?: unknown;
        cells?: unknown;
      } | null;
    }>(`/maps/${encodeURIComponent(mapId)}`);
    const saved = response.data;
    const origin = saved.data?.origin;
    const cells = saved.data?.cells;
    if (saved.data?.format !== "occupancy-grid-v1"
      || !Number.isInteger(saved.width) || saved.width <= 0
      || !Number.isInteger(saved.height) || saved.height <= 0
      || typeof saved.data.resolution !== "number" || saved.data.resolution <= 0
      || !Array.isArray(origin) || origin.length < 3 || !origin.slice(0, 3).every((value) => typeof value === "number")
      || !Array.isArray(cells) || cells.length !== saved.width * saved.height
      || !cells.every((value) => typeof value === "number")) {
      return null;
    }
    return {
      id: saved.id,
      name: saved.name,
      version: saved.version,
      imageWidth: saved.width,
      imageHeight: saved.height,
      resolution: saved.data.resolution,
      origin: origin.slice(0, 3) as [number, number, number],
      obstacles: [],
      cells: cells as number[],
    };
  },

  async getMapEndpoints(mapId?: string): Promise<GuidanceMapEndpoint[]> {
    const endpointUrl = mapId ? `/maps/${encodeURIComponent(mapId)}/endpoints` : "/endpoints";
    const response = await apiClient.get<LibraryEndpointDto[]>(endpointUrl);
    return response.data
      .filter((endpoint) => (
        typeof endpoint.id === "string"
        && (!mapId || endpoint.mapId === mapId)
        && typeof endpoint.name === "string"
        && (!endpoint.endpointType || ["WAYPOINT", "CHARGER", "PARK"].includes(endpoint.endpointType))
        && Number.isFinite(endpoint.positionX)
        && Number.isFinite(endpoint.positionY)
        && Number.isFinite(endpoint.theta)
      ))
      .map((endpoint) => ({
        id: endpoint.id,
        mapId: endpoint.mapId,
        name: endpoint.name,
        ...(endpoint.endpointType ? { endpointType: endpoint.endpointType } : {}),
        x: endpoint.positionX,
        y: endpoint.positionY,
        theta: endpoint.theta,
        isActive: endpoint.isActive,
      }));
  },

  async getMapZones(mapId: string): Promise<GuidanceMapZone[]> {
    const response = await apiClient.get<LibraryZoneDto[]>(`/maps/${encodeURIComponent(mapId)}/zones`);
    return response.data.filter((zone) => (
      typeof zone.id === "string"
      && zone.mapId === mapId
      && ["KEEP_OUT", "SPEED_LIMIT", "NO_STOP"].includes(zone.zoneType)
      && [zone.minX, zone.minY, zone.maxX, zone.maxY].every(Number.isFinite)
      && zone.minX <= zone.maxX
      && zone.minY <= zone.maxY
      && ((zone.width == null && zone.height == null)
        || (Number.isFinite(zone.width) && (zone.width ?? 0) > 0
          && Number.isFinite(zone.height) && (zone.height ?? 0) > 0))
      && Number.isFinite(zone.rotationAngle ?? 0)
      && typeof zone.isActive === "boolean"
    ));
  },

  async getRuntimes(): Promise<RobotRuntime[]> {
    const response = await apiClient.get<RobotRuntime[]>("/robot-runtimes");
    return response.data;
  },

  async getRuntime(execution_mode: string): Promise<RobotRuntime> {
    const response = await apiClient.get<RobotRuntime>(`/robot-runtimes/${encodeURIComponent(execution_mode)}`);
    return response.data;
  },

  async getEndpoint(endpointId: string): Promise<NavigationEndpoint | null> {
    try {
      const response = await apiClient.get<NavigationEndpoint>(
        `/endpoints/${encodeURIComponent(endpointId)}`,
      );
      return response.data;
    } catch (error: unknown) {
      if (typeof error === "object" && error !== null && "status" in error
        && (error as { status: number }).status === 404) return null;
      throw error;
    }
  },

  async arm(execution_mode: string): Promise<RuntimeArmLease> {
    const response = await apiClient.post<RuntimeArmLease>(`/robot-runtimes/${encodeURIComponent(execution_mode)}/arm`);
    return response.data;
  },

  async disarm(execution_mode: string): Promise<void> {
    await apiClient.delete(`/robot-runtimes/${encodeURIComponent(execution_mode)}/arm`);
  },

  async start(request: BookGuidanceStartRequest): Promise<BookGuidanceStartResponse> {
    const { runtimeId, execution_mode, ...rest } = request;
    const response = await apiClient.post<BookGuidanceStartResponse>("/book-guidance/start", {
      ...rest,
      execution_mode: execution_mode ?? runtimeId,
    });
    return response.data;
  },

  async getExecution(jobId: string): Promise<BookGuidanceExecution> {
    const response = await apiClient.get<{ execution: BookGuidanceExecution }>(
      `/book-guidance/executions/${encodeURIComponent(jobId)}`,
    );
    return response.data.execution;
  },

  async submitEvent(jobId: string, eventType: string, data: Record<string, unknown>): Promise<void> {
    await apiClient.post("/book-guidance/events", { jobId, eventType, data });
  },

  async complete(jobId: string, succeeded: boolean, message?: string): Promise<void> {
    await apiClient.post(`/book-guidance/jobs/${encodeURIComponent(jobId)}/complete`, {
      status: succeeded ? "SUCCEEDED" : "FAILED",
      message,
    });
  },

  async cancelJob(jobId: string): Promise<void> {
    await apiClient.post(`/jobs/${encodeURIComponent(jobId)}/cancel`);
  },
};

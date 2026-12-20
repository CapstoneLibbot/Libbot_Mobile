export type GuidanceJobStatus =
  "creating" | "active" | "completed" | "cancelled" | "failed";

export interface RobotPose {
  x: number;
  y: number;
  yaw: number;
}

export interface GuidanceMapEndpoint {
  id: string;
  mapId: string;
  name: string;
  endpointType?: "WAYPOINT" | "CHARGER" | "PARK";
  x: number;
  y: number;
  theta: number;
  isActive: boolean;
}

export interface GuidanceMapZone {
  id: string;
  mapId: string;
  zoneType: "KEEP_OUT" | "SPEED_LIMIT" | "NO_STOP";
  maxSpeed: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width?: number | null;
  height?: number | null;
  rotationAngle?: number;
  isActive: boolean;
}

export interface GuidanceJob {
  id: string;
  bookId: string;
  bookTitle?: string;
  shelf?: string;
  targetFacilityId?: string;
  robotId: string;
  status: GuidanceJobStatus;
  progress: number;
  currentPose?: RobotPose;
  destination?: RobotPose;
  path?: RobotPose[];
  errorMessage?: string;
  mapVersion?: string;
  routeRevision?: number;
  createdAt: string;
  updatedAt: string;
}

export interface GuidanceSession {
  jobId: string;
  execution_mode: string;
  destinationId: string;
  destinationName: string;
  guidanceKind: GuidanceKind;
  startStatus: GuidanceStartStatus;
  terminalStatus?: GuidanceTerminalStatus;
}

export type GuidanceKind = "BOOK_GUIDANCE" | "LOCATION_GUIDANCE";
export type GuidanceStartStatus = "ACCEPTED" | "FAILED";
export type GuidanceTerminalStatus = "COMPLETED" | "FAILED" | "CANCELLED";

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

export interface CreateJobRequest {
  bookId: string;
  mobileSessionId: string;
  bookItemId?: string;
  targetShelf?: string;
  barcode?: string;
}

export interface GuidanceRepository {
  createJob(req: CreateJobRequest): Promise<GuidanceJob>;
  getJob(jobId: string): Promise<GuidanceJob | null>;
  cancelJob(jobId: string): Promise<GuidanceJob>;
  completeJob(jobId: string): Promise<GuidanceJob>;
}


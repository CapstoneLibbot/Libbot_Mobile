import { z } from "zod";

export const robotTelemetryUpdatedSchema = z.object({
  robotId: z.string(),
  pose: z.object({
    x: z.number(),
    y: z.number(),
    yaw: z.number(),
  }).nullable().optional(),
  twist: z.object({
    linearX: z.number(),
    linearY: z.number(),
    angularZ: z.number(),
  }).nullable().optional(),
  battery: z.number().nullable().optional(),
  localizationState: z.string().optional(),
  navigationState: z.string().optional(),
  activeGoalId: z.string().nullable().optional(),
  plannedPath: z.array(z.object({ x: z.number(), y: z.number() })).nullable().optional(),
  mappingActive: z.boolean().optional(),
  navigationActive: z.boolean().optional(),
  navigationReady: z.boolean().optional(),
  activeMapId: z.string().nullable().optional(),
  isCharging: z.boolean().optional(),
}).passthrough();

export const robotSessionUpdatedSchema = z.object({
  robotId: z.string(),
  connectionState: z.string().optional(),
  localizationState: z.string().optional(),
  desiredActiveMapId: z.string().nullable().optional(),
  reportedActiveMapId: z.string().nullable().optional(),
  batteryPct: z.number().nullable().optional(),
  latestTelemetry: robotTelemetryUpdatedSchema.nullable().optional(),
}).passthrough();

export const robotMapUpdatedSchema = z.object({
  mapId: z.string().optional(),
  robotId: z.string().optional(),
}).passthrough();

export const jobStatusChangedSchema = z.object({
  jobId: z.string(),
  status: z.string().min(1),
  progress: z.number().min(0).max(100).optional(),
}).passthrough();

export const jobStepChangedSchema = z.object({
  jobId: z.string(),
  status: z.string().optional(),
  currentStep: z.union([z.string(), z.number()]).nullable().optional(),
  stepRunId: z.string().nullable().optional(),
  currentStepName: z.string().nullable().optional(),
  currentStepType: z.string().nullable().optional(),
  expectedEventType: z.string().nullable().optional(),
  allowedValues: z.array(z.string()).optional(),
  result: z.record(z.string(), z.unknown()).nullable().optional(),
  error: z.string().nullable().optional(),
  progress: z.number().min(0).max(100).optional(),
}).passthrough();

export const autoChargeStartedSchema = z.object({
  jobId: z.string(),
  robotId: z.string().optional(),
  status: z.string().optional(),
  batteryPercent: z.number().optional(),
}).passthrough();

export const mobileDeviceStatusChangedSchema = z.object({
  robotId: z.string(),
  isPaired: z.boolean(),
  deviceId: z.string().nullable().optional(),
  deviceName: z.string().nullable().optional(),
  pairedAtUtc: z.string().nullable().optional(),
}).passthrough();

export type RealtimeEventName =
  | "RobotTelemetryUpdated"
  | "RobotSessionUpdated"
  | "RobotMapUpdated"
  | "JobStatusChanged"
  | "JobStepChanged"
  | "AutoChargeStarted"
  | "MobileDeviceStatusChanged";

export interface RealtimeEventMap {
  RobotTelemetryUpdated: z.infer<typeof robotTelemetryUpdatedSchema>;
  RobotSessionUpdated: z.infer<typeof robotSessionUpdatedSchema>;
  RobotMapUpdated: z.infer<typeof robotMapUpdatedSchema>;
  JobStatusChanged: z.infer<typeof jobStatusChangedSchema>;
  JobStepChanged: z.infer<typeof jobStepChangedSchema>;
  AutoChargeStarted: z.infer<typeof autoChargeStartedSchema>;
  MobileDeviceStatusChanged: z.infer<typeof mobileDeviceStatusChangedSchema>;
}

export const realtimeEventSchemas = {
  RobotTelemetryUpdated: robotTelemetryUpdatedSchema,
  RobotSessionUpdated: robotSessionUpdatedSchema,
  RobotMapUpdated: robotMapUpdatedSchema,
  JobStatusChanged: jobStatusChangedSchema,
  JobStepChanged: jobStepChangedSchema,
  AutoChargeStarted: autoChargeStartedSchema,
  MobileDeviceStatusChanged: mobileDeviceStatusChangedSchema,
};

export function validateRealtimePayload<T extends RealtimeEventName>(
  eventName: T,
  rawPayload: unknown,
): RealtimeEventMap[T] | null {
  const schema = realtimeEventSchemas[eventName];
  const result = schema.safeParse(rawPayload);
  if (!result.success) {
    return null;
  }
  return result.data as RealtimeEventMap[T];
}

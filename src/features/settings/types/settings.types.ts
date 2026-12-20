import { z } from "zod";
import { env } from "@/config/env";
import { mobileIdleConfig } from "@/core/config/mobileIdleConfig";

export const appSettingsSchema = z.object({
  serverUrl: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập địa chỉ máy chủ")
    .refine(
      (val) => /^https?:\/\//i.test(val),
      "Địa chỉ máy chủ phải bắt đầu bằng http:// hoặc https://",
    )
    .transform((val) => val.replace(/\/+$/, "").replace(/\/api$/i, "")),

  // Cấu hình thời gian chờ & tương tác (giây)
  mobileIdleSeconds: z.coerce
    .number()
    .positive("Thời gian chờ phải lớn hơn 0")
    .min(5, "Tối thiểu 5 giây")
    .max(3600, "Tối đa 3600 giây (1 giờ)")
    .default(60),
  voiceModalInactivitySeconds: z.coerce
    .number()
    .positive("Thời gian chờ phải lớn hơn 0")
    .min(5, "Tối thiểu 5 giây")
    .max(600, "Tối đa 600 giây (10 phút)")
    .default(60),
  voiceResponseTimeoutSeconds: z.coerce
    .number()
    .positive("Thời gian chờ phải lớn hơn 0")
    .min(5, "Tối thiểu 5 giây")
    .max(180, "Tối đa 180 giây (3 phút)")
    .default(30),
  feedbackIdleSeconds: z.coerce
    .number()
    .positive("Thời gian chờ phải lớn hơn 0")
    .min(5, "Tối thiểu 5 giây")
    .max(300, "Tối đa 300 giây (5 phút)")
    .default(45),
});

export type AppSettings = z.infer<typeof appSettingsSchema>;

export type FieldTestStatus = "idle" | "testing" | "success" | "error";

export interface FieldTestState {
  status: FieldTestStatus;
  message?: string;
  latencyMs?: number;
  testedAt?: string;
}

export interface ConnectionTestResult {
  isTesting: boolean;
  success: boolean | null;
  message: string;
  latencyMs?: number;
  testedAt?: string;
}

export function getDefaultSettings(): AppSettings {
  return {
    serverUrl: (env.serverUrl || "").replace(/\/+$/, ""),
    mobileIdleSeconds: mobileIdleConfig.mobileIdleSeconds ?? 60,
    voiceModalInactivitySeconds: mobileIdleConfig.voiceModalInactivitySeconds ?? 60,
    voiceResponseTimeoutSeconds: mobileIdleConfig.voiceResponseTimeoutSeconds ?? 30,
    feedbackIdleSeconds: mobileIdleConfig.feedbackIdleSeconds ?? 45,
  };
}

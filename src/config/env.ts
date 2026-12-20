import { z } from "zod";

const urlSchema = z.string().url("Phải là một URL hợp lệ");

export interface ServerEndpoints {
  serverUrl: string;
  apiBaseUrl: string;
  signalRUrl: string;
  voiceWsUrl: string;
}

export interface AppEnv {
  serverUrl?: string;
  apiBaseUrl?: string;
  signalRUrl?: string;
  voiceWsUrl?: string;
  adminPin: string;
  isMock: boolean;
  isDev: boolean;
  isProduction: boolean;
}

/**
 * Validates and normalizes a server origin URL (strips trailing slashes and `/api`).
 */
export function validateAndFormatUrl(rawUrl?: string): string | undefined {
  if (!rawUrl || typeof rawUrl !== "string") {
    return undefined;
  }
  const trimmed = rawUrl.trim().replace(/\/+$/, "").replace(/\/api$/i, "");
  if (!trimmed) {
    return undefined;
  }
  const parsed = urlSchema.safeParse(trimmed);
  if (!parsed.success) {
    throw new Error(
      `Định dạng URL không hợp lệ: "${rawUrl}". URL phải bắt đầu bằng http:// hoặc https://.`,
    );
  }
  return trimmed;
}

/**
 * Derives REST API, SignalR Hub, and Voice WebSocket URLs from a single server origin.
 */
export function deriveServerEndpoints(rawServerUrl?: string): ServerEndpoints | null {
  const normalized = validateAndFormatUrl(rawServerUrl);
  if (!normalized) return null;
  const parsed = new URL(normalized);
  const wsProtocol = parsed.protocol === "https:" ? "wss:" : "ws:";
  return {
    serverUrl: normalized,
    apiBaseUrl: `${normalized}/api`,
    signalRUrl: `${normalized}/robotHub`,
    voiceWsUrl: `${wsProtocol}//${parsed.hostname}:8000/ws/voice`,
  };
}

/**
 * Parses and validates environment variables.
 */
export function parseEnv(
  rawEnv: Record<string, string | undefined> = {},
): AppEnv {
  const isProduction = rawEnv.NODE_ENV === "production";
  const rawServerUrl = rawEnv.EXPO_PUBLIC_SERVER_URL || rawEnv.EXPO_PUBLIC_API_BASE_URL;
  const adminPin = rawEnv.EXPO_PUBLIC_ADMIN_PIN?.trim() || "1234";

  if (isProduction && (!rawServerUrl || !rawServerUrl.trim())) {
    throw new Error(
      "Thiếu biến môi trường EXPO_PUBLIC_SERVER_URL trong môi trường production. Vui lòng cung cấp URL LAN hoặc HTTPS hợp lệ.",
    );
  }

  const endpoints =
    rawServerUrl && rawServerUrl.trim()
      ? deriveServerEndpoints(rawServerUrl)
      : null;

  return {
    serverUrl: endpoints?.serverUrl,
    apiBaseUrl: endpoints?.apiBaseUrl,
    signalRUrl: endpoints?.signalRUrl,
    voiceWsUrl: endpoints?.voiceWsUrl,
    adminPin,
    isMock: !endpoints,
    isDev: !isProduction,
    isProduction,
  };
}

export const env: AppEnv = parseEnv({
  NODE_ENV: process.env.NODE_ENV,
  EXPO_PUBLIC_SERVER_URL: process.env.EXPO_PUBLIC_SERVER_URL,
  EXPO_PUBLIC_API_BASE_URL: process.env.EXPO_PUBLIC_API_BASE_URL,
  EXPO_PUBLIC_ADMIN_PIN: process.env.EXPO_PUBLIC_ADMIN_PIN,
});

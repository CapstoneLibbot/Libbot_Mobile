import axios from "axios";
import { deriveServerEndpoints, env } from "@/config/env";
import { useMobileStore, type PairingStatus } from "@/core/state/mobileStore";
import { useSettingsStore } from "@/features/settings/state/useSettingsStore";
import { secureStorage } from "@/platform/storage";

const DEVICE_STORAGE_KEY = "mobile_device_credentials";
const TOKEN_REFRESH_BUFFER_MS = 60_000;

export interface MobileDeviceCredentials {
  deviceId: string;
  deviceSecret: string;
  robotId: string;
  robotName: string;
}

interface WrappedResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
}

interface PairResponseData {
  deviceId: string;
  deviceSecret: string;
  robotId: string;
  robotName: string;
}

interface TokenResponseData {
  accessToken: string;
  expiresAtUtc: string;
  robotId: string;
}

let cachedCredentials: MobileDeviceCredentials | null | undefined;
let cachedToken: string | null = null;
let cachedTokenExpiresAtMs = 0;
let inFlightTokenPromise: Promise<string> | null = null;

function resolveBaseUrl(): string {
  const configured = useSettingsStore.getState().settings.serverUrl;
  try {
    const derived = deriveServerEndpoints(configured)?.apiBaseUrl;
    if (derived) return derived;
  } catch {
    // ignore malformed runtime serverUrl
  }
  return (env.apiBaseUrl || "").replace(/\/$/, "");
}

export const mobileAuthService = {
  async getStoredDevice(): Promise<MobileDeviceCredentials | null> {
    if (cachedCredentials !== undefined) {
      return cachedCredentials;
    }
    const stored = await secureStorage.get<MobileDeviceCredentials>(DEVICE_STORAGE_KEY);
    cachedCredentials =
      stored && stored.deviceId && stored.deviceSecret && stored.robotId
        ? stored
        : null;
    return cachedCredentials;
  },

  async getRobotId(): Promise<string | null> {
    const dev = await this.getStoredDevice();
    return dev?.robotId ?? null;
  },

  async pairWithCode(
    pairingCode: string,
    deviceName = "Màn hình trên Robot",
  ): Promise<MobileDeviceCredentials> {
    const normalized = pairingCode.trim();
    if (!/^\d{6}$/.test(normalized)) {
      throw new Error("Vui lòng nhập đúng mã kết nối gồm 6 chữ số.");
    }
    const baseUrl = resolveBaseUrl();
    if (!baseUrl) {
      throw new Error("Chưa cấu hình địa chỉ máy chủ.");
    }

    const res = await axios.post<WrappedResponse<PairResponseData>>(
      `${baseUrl}/mobile/pair`,
      { pairingCode: normalized, deviceName },
      { timeout: 15_000 },
    );
    const data = res.data?.data;
    if (!data?.deviceId || !data.deviceSecret || !data.robotId) {
      throw new Error(res.data?.message || "Mã kết nối không đúng hoặc đã hết hạn.");
    }

    const creds: MobileDeviceCredentials = {
      deviceId: data.deviceId,
      deviceSecret: data.deviceSecret,
      robotId: data.robotId,
      robotName: data.robotName || "LiBot",
    };

    cachedCredentials = creds;
    cachedToken = null;
    cachedTokenExpiresAtMs = 0;
    await secureStorage.set(DEVICE_STORAGE_KEY, creds);
    await this.getAccessToken(true);
    useMobileStore.getState().setPairingStatus("paired", null);
    return creds;
  },

  async clearPairing(
    nextStatus: "unpaired" | "revoked" = "unpaired",
    notice: string | null = null,
  ): Promise<void> {
    cachedCredentials = null;
    cachedToken = null;
    cachedTokenExpiresAtMs = 0;
    await secureStorage.remove(DEVICE_STORAGE_KEY);
    useMobileStore.getState().resetMobileSession();
    useMobileStore.getState().setPairingStatus(nextStatus, notice);
  },

  async bootstrapPairing(): Promise<PairingStatus> {
    useMobileStore.getState().setPairingStatus("checking", null);
    const creds = await this.getStoredDevice();
    if (!creds) {
      useMobileStore.getState().setPairingStatus("unpaired", null);
      return "unpaired";
    }
    await this.getAccessToken();
    const currentStatus = useMobileStore.getState().pairingStatus;
    if (currentStatus === "revoked" || currentStatus === "unpaired") {
      return currentStatus;
    }
    useMobileStore.getState().setPairingStatus("paired", null);
    return "paired";
  },

  invalidateToken(): void {
    cachedToken = null;
    cachedTokenExpiresAtMs = 0;
  },

  async getAccessToken(forceRefresh = false): Promise<string> {
    if (
      !forceRefresh
      && cachedToken
      && Date.now() < cachedTokenExpiresAtMs - TOKEN_REFRESH_BUFFER_MS
    ) {
      return cachedToken;
    }

    if (inFlightTokenPromise) {
      return inFlightTokenPromise;
    }

    inFlightTokenPromise = (async () => {
      try {
        const creds = await this.getStoredDevice();
        const baseUrl = resolveBaseUrl();
        if (!creds || !baseUrl) {
          return "";
        }

        const res = await axios.post<WrappedResponse<TokenResponseData>>(
          `${baseUrl}/mobile/token`,
          { deviceId: creds.deviceId, deviceSecret: creds.deviceSecret },
          { timeout: 15_000 },
        );
        const tokenData = res.data?.data;
        if (!tokenData?.accessToken) {
          cachedToken = null;
          cachedTokenExpiresAtMs = 0;
          return "";
        }
        cachedToken = tokenData.accessToken;
        const parsedExpiry = Date.parse(tokenData.expiresAtUtc);
        cachedTokenExpiresAtMs = Number.isFinite(parsedExpiry)
          ? parsedExpiry
          : Date.now() + 25 * 60_000;
        return cachedToken;
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.status === 401) {
          await this.clearPairing(
            "revoked",
            "Màn hình này đã được ngắt kết nối bởi quản trị viên. Vui lòng nhập mã kết nối mới.",
          );
        }
        return "";
      } finally {
        inFlightTokenPromise = null;
      }
    })();

    return inFlightTokenPromise;
  },
};

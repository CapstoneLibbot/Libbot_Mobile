import { deriveServerEndpoints } from "@/config/env";
import { updateKioskTimeoutConfig } from "@/core/config/mobileIdleConfig";
import { appQueryClient } from "@/core/providers/QueryProvider";
import { signalRClient } from "@/platform/realtime/signalRClient";
import { setApiBaseUrl } from "@/services/api/client";
import { mobileAuthService } from "@/services/auth/mobileAuthService";
import { AppSettings } from "../types/settings.types";

export const settingsSyncService = {
  /**
   * Đồng bộ ngay lập tức các client (Axios, SignalR, QueryClient, Timeouts) từ 1 serverUrl duy nhất
   */
  async applySettingsToRuntime(settings: AppSettings): Promise<void> {
    const {
      serverUrl,
      mobileIdleSeconds,
      voiceModalInactivitySeconds,
      voiceResponseTimeoutSeconds,
      feedbackIdleSeconds,
    } = settings;

    const endpoints = (() => {
      try {
        return deriveServerEndpoints(serverUrl);
      } catch {
        return null;
      }
    })();

    if (endpoints) {
      setApiBaseUrl(endpoints.apiBaseUrl);
      signalRClient.setHubUrl(endpoints.signalRUrl);
    }

    updateKioskTimeoutConfig({
      mobileIdleSeconds,
      voiceModalInactivitySeconds,
      voiceResponseTimeoutSeconds,
      feedbackIdleSeconds,
    });

    try {
      const storedDevice = await mobileAuthService.getStoredDevice();
      if (storedDevice && endpoints) {
        await signalRClient.reconnectWithUrl(endpoints.signalRUrl);
      }
    } catch (error) {
      if (__DEV__) {
        console.warn("[settingsSyncService] Không thể kết nối SignalR với Hub mới:", error);
      }
    }

    try {
      appQueryClient.clear();
    } catch (error) {
      if (__DEV__) {
        console.warn("[settingsSyncService] Lỗi khi xóa QueryClient cache:", error);
      }
    }
  },
};

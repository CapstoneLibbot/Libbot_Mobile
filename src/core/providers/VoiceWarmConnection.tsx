import { useEffect, useRef } from "react";
import { deriveServerEndpoints, env } from "@/config";
import { useMobileStore } from "@/core/state";
import { useSettingsStore } from "@/features/settings/state/useSettingsStore";
import { useNetworkStatus } from "@/platform/network";
import { mobileAuthService } from "@/services/auth/mobileAuthService";
import VoiceAudio, { addVoiceEventListener } from "voice-audio";

const INITIAL_RECONNECT_DELAY_MS = 2_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

/**
 * Giữ một WebSocket connection sẵn sàng tới Voice Agent server khi thiết bị đã ghép nối.
 */
export function VoiceWarmConnection(): null {
  const { isConnected } = useNetworkStatus();
  const pairingStatus = useMobileStore((s) => s.pairingStatus);
  const retryAttemptRef = useRef(0);
  const serverUrl = useSettingsStore((s) => s.settings.serverUrl);
  const voiceWsUrl =
    (() => {
      try {
        return deriveServerEndpoints(serverUrl)?.voiceWsUrl;
      } catch {
        return undefined;
      }
    })() || env.voiceWsUrl;

  useEffect(() => {
    const audio = VoiceAudio;
    if (!audio || !voiceWsUrl || !isConnected || pairingStatus !== "paired") {
      return;
    }

    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const warm = () => {
      if (disposed) return;
      void mobileAuthService.getStoredDevice().then((storedDevice) => {
        if (disposed || !storedDevice?.deviceId || !storedDevice.robotId) return;
        return audio
          .connect(voiceWsUrl, storedDevice.deviceId, storedDevice.robotId)
          .then(() => {
            retryAttemptRef.current = 0;
          })
          .catch(() => {
            if (!disposed) {
              const delay = Math.min(
                INITIAL_RECONNECT_DELAY_MS * 2 ** retryAttemptRef.current,
                MAX_RECONNECT_DELAY_MS,
              );
              retryAttemptRef.current += 1;
              reconnectTimer = setTimeout(warm, delay);
            }
          });
      });
    };

    const subscription = addVoiceEventListener((event) => {
      if (event.type === "session_ended" || event.type === "disconnected") {
        if (reconnectTimer) clearTimeout(reconnectTimer);
        retryAttemptRef.current = 0;
        // Allow a 2s quiet window after reader session ends so Vosk wake-word listener can reclaim mic smoothly
        reconnectTimer = setTimeout(warm, INITIAL_RECONNECT_DELAY_MS);
      }
    });

    warm();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      subscription?.remove();
      void audio.disconnect();
    };
  }, [isConnected, pairingStatus, voiceWsUrl]);

  return null;
}

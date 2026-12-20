import { mobileIdleConfig, useIdleTimeout, useMobileOrientation } from "@/core";
import { useMobileStore } from "@/core/state";
import { RobotBusyBanner } from "@/features/guidance/components/RobotBusyBanner";
import { useGlobalRobotActivitySync } from "@/features/guidance/hooks/useGlobalRobotActivity";
import { signalRClient } from "@/platform/realtime";
import { mobileAuthService } from "@/services/auth/mobileAuthService";
import { useKeepAwake } from "expo-keep-awake";
import { router, Stack, usePathname } from "expo-router";
import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";

export default function MobileLayout(): React.ReactElement {
  // Keep tablet screen awake for robot kiosk operations
  useKeepAwake();

  // Enforce landscape orientation dynamically while inside the mobile route tree
  useMobileOrientation();

  const pathname = usePathname();
  const pairingStatus = useMobileStore((state) => state.pairingStatus);
  const recordInteraction = useMobileStore((state) => state.recordInteraction);
  const lastMoveInteractionRef = React.useRef(0);

  useGlobalRobotActivitySync();

  useEffect(() => {
    if (pairingStatus === "unpaired" || pairingStatus === "revoked") {
      router.replace("/pairing");
    }
  }, [pairingStatus]);

  useEffect(() => {
    let active = true;
    let currentDeviceId: string | null = null;
    void mobileAuthService.getStoredDevice().then((creds) => {
      if (!active || !creds) return;
      currentDeviceId = creds.deviceId;
      void signalRClient.subscribeRobot(creds.robotId).catch(() => {});
    });

    const off = signalRClient.on("MobileDeviceStatusChanged", (payload) => {
      if (!active) return;
      if (!payload.isPaired || (payload.deviceId && currentDeviceId && payload.deviceId !== currentDeviceId)) {
        void signalRClient.disconnect().catch(() => {});
        void mobileAuthService.clearPairing(
          "revoked",
          "Màn hình này đã được ngắt kết nối hoặc thay thế bởi thiết bị khác.",
        );
      }
    });

    return () => {
      active = false;
      off();
    };
  }, []);

  // Reset session and return to idle when kiosk is inactive and no job is active
  useIdleTimeout({
    onTimeout: () => {
      if (pathname && !pathname.endsWith("/idle") && pathname !== "/") {
        if (__DEV__) {
          console.log(
            `[KioskLayout] Inactivity timeout (${mobileIdleConfig.mobileIdleSeconds}s) triggered. Navigating from "${pathname}" to "/(mobile)/idle".`,
          );
        }
        router.replace("/(mobile)/idle");
      }
    },
  });

  return (
    <View
      style={styles.container}
      onStartShouldSetResponderCapture={() => {
        // Ghi nhận ngay lập tức khi người dùng bắt đầu chạm màn hình
        recordInteraction();
        return false;
      }}
      onMoveShouldSetResponderCapture={() => {
        // Giới hạn tần suất ghi nhận khi vuốt/cuộn (tối đa 1 lần / giây) để giữ mượt mà 60fps
        const now = Date.now();
        if (now - lastMoveInteractionRef.current >= 1000) {
          lastMoveInteractionRef.current = now;
          recordInteraction();
        }
        return false;
      }}
    >
      <Stack screenOptions={{ headerShown: false }} />
      <RobotBusyBanner hidden={!pathname || pathname.endsWith("/idle") || pathname === "/"} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});


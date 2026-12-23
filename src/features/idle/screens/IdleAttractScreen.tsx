import { Mic } from "lucide-react-native";
import { useFocusEffect } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, {
  Defs,
  LinearGradient,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import { useMobileStore } from "@/core/state";
import { mobileApi } from "@/services/api/mobileApi";
import { useGlobalRobotUI } from "@/features/guidance/hooks/useGlobalRobotActivity";
import { AdminPinModal } from "@/features/settings";
import type { VoiceGuidanceStart } from "../hooks/useVoiceAgentSession";
import { useNetworkStatus } from "@/platform/network";
import { AppText } from "@/shared/ui";
import { useResponsiveLayout } from "@/shared/layout";
import { colors, radius, shadows, spacing } from "@/shared/theme";
import { LiBotActionMenu } from "../components/LiBotActionMenu";
import { RobotFace, RobotFaceRef } from "../components/RobotFace";
import { VoiceListeningModal } from "../components/VoiceListeningModal";
import { IDLE_MENU_CONFIG } from "../constants/idleMenuConfig";
import { useMobileVoiceCoordinator } from "../hooks/useMobileVoiceCoordinator";

export interface IdleAttractScreenProps {
  onNavigateToSearch: () => void;
  onNavigateToFacilities: () => void;
  onNavigateToBook: (bookId: string) => void;
  onNavigateToLocation: (endpointId: string) => void;
  onGuidanceStarted: (guidance: VoiceGuidanceStart) => void;
  onNavigateToSettings?: () => void;
}

export function IdleAttractScreen({
  onNavigateToSearch,
  onNavigateToFacilities,
  onNavigateToBook,
  onNavigateToLocation,
  onGuidanceStarted,
  onNavigateToSettings,
}: IdleAttractScreenProps): React.ReactElement {
  const recordInteraction = useMobileStore((state) => state.recordInteraction);
  const resetMobileSession = useMobileStore((state) => state.resetMobileSession);
  const { isConnected } = useNetworkStatus();
  const { isTablet, isNarrowHeight, insets } = useResponsiveLayout();
  const robotUI = useGlobalRobotUI();
  const isMissionBusy = robotUI.mode === "BUSY_ON_MISSION";

  const robotFaceRef = useRef<RobotFaceRef>(null);
  const [isPinModalVisible, setIsPinModalVisible] = useState(false);
  const isNavigatingRef = useRef(false);

  // Mở khóa chuyển màn hình mỗi khi quay lại màn hình Idle
  // Voice Coordinator: điều phối nhả/nhận mic giữa Vosk và Voice Agent có buffer an toàn
  const voice = useMobileVoiceCoordinator({
    isConnected,
    isBusy: isMissionBusy,
    onRecordInteraction: recordInteraction,
  });

  // Giữ ref ổn định cho closeVoice để không kích hoạt re-render hoặc hủy session
  // trong suốt quá trình người dùng trò chuyện và chuyển đổi các trạng thái AI (listening <-> thinking <-> speaking)
  const closeVoiceRef = useRef(voice.closeVoice);
  useEffect(() => {
    closeVoiceRef.current = voice.closeVoice;
  }, [voice.closeVoice]);

  // Cleanup an toàn KHI RỜI MÀN HÌNH (Un-focus / chuyển trang như sang Settings/Search):
  // Dependency [] đảm bảo cleanup chỉ chạy DUY NHẤT khi screen unmount hoặc blur sang screen khác,
  // hoàn toàn không can thiệp hay làm chậm các state transition giọng nói đang diễn ra.
  const cancelVoiceRef = useRef(voice.cancelVoiceForNavigation);
  useEffect(() => {
    cancelVoiceRef.current = voice.cancelVoiceForNavigation;
  }, [voice.cancelVoiceForNavigation]);

  const resumeWakeWordRef = useRef(voice.resumeWakeWordForFocus);
  useEffect(() => {
    resumeWakeWordRef.current = voice.resumeWakeWordForFocus;
  }, [voice.resumeWakeWordForFocus]);

  useFocusEffect(
    useCallback(() => {
      isNavigatingRef.current = false;
      resumeWakeWordRef.current();
      return () => {
        cancelVoiceRef.current();
      };
    }, []),
  );

  // Single-flight navigation handler to search (Tìm sách)
  const handleNavigateToSearch = useCallback(() => {
    if (isNavigatingRef.current) {
      return;
    }
    isNavigatingRef.current = true;
    setTimeout(() => {
      isNavigatingRef.current = false;
    }, 1000);

    cancelVoiceRef.current();
    resetMobileSession();
    recordInteraction();
    onNavigateToSearch();
  }, [onNavigateToSearch, recordInteraction, resetMobileSession]);

  // Single-flight navigation handler to facilities (Tìm khu vực)
  const handleNavigateToFacilities = useCallback(() => {
    if (isNavigatingRef.current) {
      return;
    }
    isNavigatingRef.current = true;
    setTimeout(() => {
      isNavigatingRef.current = false;
    }, 1000);

    cancelVoiceRef.current();
    resetMobileSession();
    recordInteraction();
    onNavigateToFacilities();
  }, [onNavigateToFacilities, recordInteraction, resetMobileSession]);

  // Single-flight navigation handler to settings (Cài đặt)
  const handleNavigateToSettings = useCallback(() => {
    if (isNavigatingRef.current) {
      return;
    }
    isNavigatingRef.current = true;
    setTimeout(() => {
      isNavigatingRef.current = false;
    }, 1000);

    cancelVoiceRef.current();
    resetMobileSession();
    recordInteraction();
    onNavigateToSettings?.();
  }, [onNavigateToSettings, recordInteraction, resetMobileSession]);

  // Touching the robot face triggers the playful eye reaction without navigating
  const handleFaceTouch = useCallback(() => {
    recordInteraction();
    robotFaceRef.current?.triggerTouchReaction();
  }, [recordInteraction]);

  const handleCloseVoice = useCallback(() => {
    closeVoiceRef.current();
  }, []);

  const handleSelectBook = useCallback(
    (bookId: string) => {
      cancelVoiceRef.current();
      onNavigateToBook(bookId);
    },
    [onNavigateToBook],
  );

  const handleSelectLocation = useCallback(
    (endpointId: string) => {
      cancelVoiceRef.current();
      onNavigateToLocation(endpointId);
    },
    [onNavigateToLocation],
  );

  const handleGuidanceStarted = useCallback(
    (guidance: VoiceGuidanceStart) => {
      cancelVoiceRef.current();
      onGuidanceStarted(guidance);
    },
    [onGuidanceStarted],
  );

  const handleGuideBook = useCallback(
    async (bookId: string, title?: string) => {
      try {
        const res = await mobileApi.startBookGuidance({ bookId });
        if (res.jobId) {
          handleGuidanceStarted({
            jobId: res.jobId,
            guidanceKind: "BOOK_GUIDANCE",
            startStatus: "ACCEPTED",
            destinationId: bookId,
            destinationName: title ?? "Sách cần tìm",
            robotId: "",
          });
        }
      } catch {
        handleSelectBook(bookId);
      }
    },
    [handleGuidanceStarted, handleSelectBook],
  );

  const handleGuideLocation = useCallback(
    async (endpointId: string, name?: string) => {
      try {
        const res = await mobileApi.startFacilityGuidance({ facilityId: endpointId });
        if (res.jobId) {
          handleGuidanceStarted({
            jobId: res.jobId,
            guidanceKind: "LOCATION_GUIDANCE",
            startStatus: "ACCEPTED",
            destinationId: endpointId,
            destinationName: name ?? "Khu vực cần tìm",
            robotId: "",
          });
        }
      } catch {
        handleSelectLocation(endpointId);
      }
    },
    [handleGuidanceStarted, handleSelectLocation],
  );

  const voiceFabBottom = Math.max(insets.bottom, spacing.md);
  const voiceFabRight = Math.max(insets.right, spacing.lg);

  return (
    <View style={styles.container}>
      {/* Fullscreen subtle vector gradient & soft center highlight background */}
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <LinearGradient id="screenBg" x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0%" stopColor={colors.accent} stopOpacity="0.85" />
            <Stop offset="55%" stopColor="#F3F7FD" stopOpacity="0.95" />
            <Stop offset="100%" stopColor={colors.background} stopOpacity="1" />
          </LinearGradient>
          <RadialGradient id="centerGlow" cx="50%" cy="40%" rx="45%" ry="45%">
            <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.8" />
            <Stop offset="100%" stopColor={colors.accent} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#screenBg)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#centerGlow)" />
      </Svg>

      {/* Floating Hamburger Speed Dial Menu (Top-Right) */}
      <LiBotActionMenu
        onSearchSelect={handleNavigateToSearch}
        onFacilitySelect={handleNavigateToFacilities}
        disabled={isMissionBusy}
      />

      {onNavigateToSettings ? (
        <AdminPinModal
          visible={isPinModalVisible}
          onSuccess={() => {
            setIsPinModalVisible(false);
            handleNavigateToSettings();
          }}
          onClose={() => setIsPinModalVisible(false)}
        />
      ) : null}

      {/* Independent Voice FAB (Bottom-Right, Safe Area aware) */}
      <Pressable
        onPress={voice.openManualVoice}
        disabled={isMissionBusy}
        style={({ pressed }) => [
          styles.voiceFabButton,
          {
            bottom: voiceFabBottom,
            right: voiceFabRight,
            opacity: isMissionBusy ? 0.4 : pressed ? 0.88 : 1,
          },
        ]}
        accessibilityRole="button"
        accessibilityState={{ disabled: isMissionBusy }}
        accessibilityLabel={isMissionBusy ? "Robot đang làm nhiệm vụ" : "Trò chuyện với robot"}
      >
        <Mic
          color={colors.surface}
          size={IDLE_MENU_CONFIG.fabIconSize}
          strokeWidth={2.4}
        />
      </Pressable>

      {/* Voice Listening Simulation Modal */}
      <VoiceListeningModal
        visible={voice.isVoiceModalOpen}
        activation={voice.voiceActivation}
        waitForMicRelease={voice.waitForMicRelease}
        onClose={voice.closeVoice}
        onSelectBook={handleSelectBook}
        onSelectLocation={handleSelectLocation}
        onGuideBook={handleGuideBook}
        onGuideLocation={handleGuideLocation}
        onGuidanceStarted={handleGuidanceStarted}
      />

      <View
        style={[
          styles.contentWrapper,
          {
            paddingLeft: Math.max(insets.left, spacing.xl),
            paddingRight: Math.max(insets.right, spacing.xl),
            paddingTop: Math.max(insets.top, spacing.sm),
            paddingBottom: Math.max(insets.bottom, spacing.xs),
          },
        ]}
      >
        {/* Top bar kiosk status indicator */}
        <View style={styles.topBar}>
          <View style={styles.statusIndicator}>
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor:
                    robotUI.mode === "BUSY_ON_MISSION"
                      ? colors.warning
                      : isConnected
                        ? colors.success
                        : colors.warning,
                },
              ]}
            />
            <AppText variant="caption" color={colors.textSecondary}>
              {robotUI.mode === "BUSY_ON_MISSION"
                ? `Đang làm nhiệm vụ · ${robotUI.badgeLabel}`
                : voice.statusLabel}
            </AppText>
          </View>
        </View>

        {/* Center robot face section */}
        <View
          style={[
            styles.centerSection,
            { gap: isNarrowHeight ? spacing.sm : spacing.lg },
          ]}
        >
          <Pressable
            onPress={handleFaceTouch}
            onLongPress={() => {
              if (!onNavigateToSettings) return;
              handleCloseVoice();
              setIsPinModalVisible(true);
            }}
            delayLongPress={3000}
            accessible={false}
            style={[
              styles.faceTouchContainer,
              isNarrowHeight && { transform: [{ scale: 0.82 }] },
            ]}
          >
            <RobotFace ref={robotFaceRef} mood={robotUI.mood} />
          </Pressable>

          {/* Greeting / Mission text block */}
          <View
            style={[
              styles.textContainer,
              { gap: isNarrowHeight ? 2 : spacing.xs },
            ]}
          >
            <AppText
              variant={isTablet ? "hero" : "title"}
              style={styles.greetingTitle}
            >
              {robotUI.title}
            </AppText>
            {robotUI.isSpeechBubble ? (
              <View style={styles.speechBubble}>
                <AppText
                  variant={isNarrowHeight ? "body" : "subtitle"}
                  style={styles.speechBubbleText}
                >
                  “{robotUI.subtitle}”
                </AppText>
              </View>
            ) : (
              <AppText
                variant={isNarrowHeight ? "body" : "subtitle"}
                color={colors.textSecondary}
                style={[
                  styles.greetingSubtitle,
                  isNarrowHeight && { lineHeight: 20 },
                ]}
              >
                {robotUI.subtitle}
              </AppText>
            )}
          </View>
        </View>

        {/* Bottom subtle spacer to preserve landscape vertical balance */}
        <View style={[styles.bottomSpacer, isNarrowHeight && { height: 4 }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  contentWrapper: {
    flex: 1,
    justifyContent: "space-between",
    alignItems: "center",
  },
  topBar: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "flex-start",
    alignItems: "center",
  },
  statusIndicator: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: "rgba(255, 255, 255, 0.75)",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    maxWidth: "60%",
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    flexShrink: 0,
  },
  centerSection: {
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
  },
  faceTouchContainer: {
    alignItems: "center",
    justifyContent: "center",
  },
  textContainer: {
    alignItems: "center",
    maxWidth: 680,
  },
  greetingTitle: {
    color: colors.text,
    textAlign: "center",
  },
  greetingSubtitle: {
    textAlign: "center",
    lineHeight: 24,
  },
  bottomSpacer: {
    height: spacing.lg,
  },
  voiceFabButton: {
    position: "absolute",
    width: IDLE_MENU_CONFIG.fabSize,
    height: IDLE_MENU_CONFIG.fabSize,
    borderRadius: IDLE_MENU_CONFIG.fabSize / 2,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    ...shadows.card,
    shadowColor: colors.primary,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 8,
    zIndex: IDLE_MENU_CONFIG.zIndex.fabMenu,
  },
  speechBubble: {
    marginTop: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.lg,
    backgroundColor: "rgba(255, 255, 255, 0.92)",
    borderWidth: 1.5,
    borderColor: colors.primary,
    maxWidth: 640,
  },
  speechBubbleText: {
    color: colors.text,
    fontWeight: "600",
    textAlign: "center",
  },
});

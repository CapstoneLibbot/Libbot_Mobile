import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  MapPin,
  MessageCircle,
  Mic,
  MicOff,
  X,
} from "lucide-react-native";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { appQueryClient } from "@/core/providers/QueryProvider";
import { queryKeys, useMobileStore } from "@/core/state";
import { mobileIdleConfig } from "@/core/config";
import { mobileApi, type GuidanceEligibilityStatus } from "@/services/api/mobileApi";
import { getGuidanceStatusPresentation } from "@/shared/lib/guidanceStatus";
import { useResponsiveLayout } from "@/shared/layout";
import { colors, radius, shadows, spacing } from "@/shared/theme";
import { AppButton, AppText } from "@/shared/ui";
import { IDLE_MENU_CONFIG } from "../constants/idleMenuConfig";
import { LibraryMap2D } from "@/features/guidance/components/LibraryMap2D";
import { useRobotMapOverlays } from "@/features/guidance/hooks/useRobotMapOverlays";
import { useRobotRuntimeTelemetry } from "@/features/guidance/hooks/useRobotRuntimeTelemetry";
import {
  type VoiceConversationEntry,
  type VoiceGuidanceStart,
  type VoiceToolResult,
} from "../hooks/useVoiceAgentSession";
import { useVoiceSession } from "../hooks/useVoiceSession";
import {
  computeVoiceModalLayout,
  DEFAULT_LIBOT_GREETING,
} from "../utils/voiceModalLayout";
import {
  getVoiceSessionCopy,
  isAnimatedWaveformPhase,
} from "../domain/voiceSessionState";

export {
  DEFAULT_LIBOT_GREETING,
} from "../utils/voiceModalLayout";
export {
  getVoiceSessionCopy as voiceSessionCopy,
} from "../domain/voiceSessionState";

export interface VoiceListeningModalProps {
  visible: boolean;
  activation?: "manual" | "wake";
  waitForMicRelease?: () => Promise<void>;
  onClose: () => void;
  onSelectBook: (bookId: string) => void;
  onSelectLocation: (endpointId: string) => void;
  onGuideBook?: (bookId: string, title?: string) => void;
  onGuideLocation?: (endpointId: string, name?: string) => void;
  onGuidanceStarted: (guidance: VoiceGuidanceStart) => void;
}

const WAVEFORM_BAR_CONFIG = [
  { heightRatio: 0.45, duration: 420, restScale: 0.35 },
  { heightRatio: 0.72, duration: 360, restScale: 0.45 },
  { heightRatio: 0.55, duration: 480, restScale: 0.38 },
  { heightRatio: 1.0, duration: 390, restScale: 0.5 },
  { heightRatio: 0.55, duration: 450, restScale: 0.38 },
  { heightRatio: 0.72, duration: 370, restScale: 0.45 },
  { heightRatio: 0.45, duration: 430, restScale: 0.35 },
] as const;

function WaveformBars({
  scales,
  maxBarHeight,
  barColor,
  onPressInterrupt,
  canInterrupt,
}: {
  scales: Animated.Value[];
  maxBarHeight: number;
  barColor: string;
  onPressInterrupt?: () => void;
  canInterrupt?: boolean;
}): React.ReactElement {
  return (
    <Pressable
      onPress={onPressInterrupt}
      disabled={!canInterrupt}
      style={({ pressed }) => [
        styles.waveBarsRow,
        canInterrupt && pressed && { opacity: 0.72, transform: [{ scale: 0.96 }] },
      ]}
      accessibilityRole={canInterrupt ? "button" : undefined}
      accessibilityLabel={canInterrupt ? "Chạm vào sóng âm để ngắt lời và nói tiếp" : undefined}
      hitSlop={10}
    >
      {WAVEFORM_BAR_CONFIG.map((cfg, index) => (
        <Animated.View
          key={index}
          style={[
            styles.waveBar,
            {
              height: Math.round(maxBarHeight * cfg.heightRatio),
              backgroundColor: barColor,
              transform: [{ scaleY: scales[index] }],
            },
          ]}
        />
      ))}
    </Pressable>
  );
}

function VoiceResultStage({
  result,
  isLandscape = false,
  onSelectBook,
  onSelectLocation,
  onGuideBook,
  onGuideLocation,
}: {
  result: VoiceToolResult;
  isLandscape?: boolean;
  onSelectBook: (bookId: string) => void;
  onSelectLocation: (endpointId: string) => void;
  onGuideBook?: (bookId: string, title?: string) => void;
  onGuideLocation?: (endpointId: string, name?: string) => void;
}): React.ReactElement | null {
  const items = result.kind === "books" ? result.books : result.locations;
  const defaultIdx = Math.max(
    0,
    items.findIndex((item) => item.canGuide),
  );
  const [selectedIndex, setSelectedIndex] = useState(defaultIdx);

  useEffect(() => {
    setSelectedIndex(
      Math.max(
        0,
        items.findIndex((item) => item.canGuide),
      ),
    );
  }, [result]);

  if (items.length === 0) return null;
  const safeIndex = selectedIndex < items.length ? selectedIndex : 0;

  if (result.kind === "books") {
    const selected = result.books[safeIndex] ?? result.books[0];
    const hasMap =
      Boolean(selected.mapId) &&
      typeof selected.targetX === "number" &&
      typeof selected.targetY === "number";
    const shelfLocation = [
      selected.floorName,
      selected.shelfName
        ? /^kệ\b/i.test(selected.shelfName.trim())
          ? selected.shelfName
          : `Kệ ${selected.shelfName}`
        : null,
      selected.levelNumber != null ? `Ngăn ${selected.levelNumber}` : null,
    ]
      .filter(Boolean)
      .join(" • ");

    return (
      <View style={[styles.stageContainer, isLandscape && styles.stageContainerRow]}>
        {hasMap && selected.mapId && typeof selected.targetX === "number" && typeof selected.targetY === "number" ? (
          <View style={[styles.heroMapBox, isLandscape && styles.heroMapBoxLandscape]}>
            <VoiceResultMiniMap
              mapId={selected.mapId}
              endpointId={selected.endpointId}
              targetX={selected.targetX}
              targetY={selected.targetY}
              targetTheta={selected.targetTheta}
              label={selected.shelfName ?? selected.title}
            />
          </View>
        ) : null}

        <View style={[styles.stageSideColumn, isLandscape && styles.stageSideColumnLandscape]}>
          <ScrollView
            style={styles.stageListScroll}
            contentContainerStyle={styles.stageListContent}
            showsVerticalScrollIndicator={false}
          >
            {result.books.map((book, idx) => {
              const active = idx === safeIndex;
              const loc = [
                book.floorName,
                book.shelfName
                  ? /^kệ\b/i.test(book.shelfName.trim())
                    ? book.shelfName
                    : `Kệ ${book.shelfName}`
                  : null,
                book.levelNumber != null ? `Ngăn ${book.levelNumber}` : null,
              ]
                .filter(Boolean)
                .join(" • ");
              return (
                <Pressable
                  key={book.bookId}
                  onPress={() => setSelectedIndex(idx)}
                  style={[styles.stageCard, active && styles.stageCardActive]}
                  accessibilityRole="button"
                >
                  <View style={styles.resultIcon}>
                    <BookOpen color={colors.primary} size={18} />
                  </View>
                  <View style={styles.resultCopy}>
                    <AppText variant="body" style={styles.resultTitle} numberOfLines={2}>
                      {book.title}
                    </AppText>
                    <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
                      {loc || book.author || "Không rõ vị trí"}
                    </AppText>
                    <AppText
                      variant="caption"
                      color={book.canGuide ? colors.primary : colors.textSecondary}
                      style={styles.stageBadgeInline}
                    >
                      {
                        getGuidanceStatusPresentation(
                          book.guidanceStatus as GuidanceEligibilityStatus,
                          { floorName: book.floorName, available: book.canGuide },
                        ).badgeLabel
                      }
                    </AppText>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.stageActionBar}>
            <View style={styles.stageActionButtons}>
              {selected.canGuide && onGuideBook ? (
                <AppButton
                  title="Dẫn tôi đến đây"
                  size="md"
                  onPress={() => onGuideBook(selected.bookId, selected.title)}
                  style={styles.stagePrimaryBtn}
                />
              ) : null}
              <AppButton
                title="Chi tiết"
                variant={selected.canGuide && onGuideBook ? "outline" : "primary"}
                size="md"
                onPress={() => onSelectBook(selected.bookId)}
                style={selected.canGuide && onGuideBook ? styles.stageSecondaryBtn : styles.stagePrimaryBtn}
              />
            </View>
            {selected.canGuide ? (
              <AppText variant="caption" color={colors.subtext} style={styles.stageVoiceHint}>
                {shelfLocation ? `${shelfLocation} · ` : ""}Hoặc nói &quot;Có, dẫn tôi đi&quot;
              </AppText>
            ) : null}
          </View>
        </View>
      </View>
    );
  }

  const selected = result.locations[safeIndex] ?? result.locations[0];
  const hasMap =
    Boolean(selected.mapId) &&
    typeof selected.targetX === "number" &&
    typeof selected.targetY === "number";

  return (
    <View style={[styles.stageContainer, isLandscape && styles.stageContainerRow]}>
      {hasMap && selected.mapId && typeof selected.targetX === "number" && typeof selected.targetY === "number" ? (
        <View style={[styles.heroMapBox, isLandscape && styles.heroMapBoxLandscape]}>
          <VoiceResultMiniMap
            mapId={selected.mapId}
            endpointId={selected.endpointId}
            targetX={selected.targetX}
            targetY={selected.targetY}
            targetTheta={selected.targetTheta}
            label={selected.name}
          />
        </View>
      ) : null}

      <View style={[styles.stageSideColumn, isLandscape && styles.stageSideColumnLandscape]}>
        <ScrollView
          style={styles.stageListScroll}
          contentContainerStyle={styles.stageListContent}
          showsVerticalScrollIndicator={false}
        >
          {result.locations.map((locItem, idx) => {
            const active = idx === safeIndex;
            return (
              <Pressable
                key={locItem.endpointId}
                onPress={() => setSelectedIndex(idx)}
                style={[styles.stageCard, active && styles.stageCardActive]}
                accessibilityRole="button"
              >
                <View style={styles.resultIcon}>
                  <MapPin color={colors.primary} size={18} />
                </View>
                <View style={styles.resultCopy}>
                  <AppText variant="body" style={styles.resultTitle} numberOfLines={2}>
                    {locItem.name}
                  </AppText>
                  {locItem.floorName ? (
                    <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
                      {locItem.floorName}
                    </AppText>
                  ) : null}
                  <AppText
                    variant="caption"
                    color={locItem.canGuide ? colors.primary : colors.textSecondary}
                    style={styles.stageBadgeInline}
                  >
                    {
                      getGuidanceStatusPresentation(
                        locItem.guidanceStatus as GuidanceEligibilityStatus,
                        { floorName: locItem.floorName, available: locItem.canGuide },
                      ).badgeLabel
                    }
                  </AppText>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.stageActionBar}>
          <View style={styles.stageActionButtons}>
            {selected.canGuide && onGuideLocation ? (
              <AppButton
                title="Dẫn tôi đến đây"
                size="md"
                onPress={() => onGuideLocation(selected.endpointId, selected.name)}
                style={styles.stagePrimaryBtn}
              />
            ) : null}
            <AppButton
              title="Chi tiết"
              variant={selected.canGuide && onGuideLocation ? "outline" : "primary"}
              size="md"
              onPress={() => onSelectLocation(selected.endpointId)}
              style={selected.canGuide && onGuideLocation ? styles.stageSecondaryBtn : styles.stagePrimaryBtn}
            />
          </View>
          {selected.canGuide ? (
            <AppText variant="caption" color={colors.subtext} style={styles.stageVoiceHint}>
              Hoặc nói &quot;Có, dẫn tôi đi&quot; để bắt đầu dẫn đường
            </AppText>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function VoiceResultMiniMap({
  mapId,
  endpointId,
  targetX,
  targetY,
  targetTheta,
  label,
}: {
  mapId: string;
  endpointId?: string | null;
  targetX: number;
  targetY: number;
  targetTheta?: number | null;
  label: string;
}): React.ReactElement | null {
  const { runtime } = useRobotRuntimeTelemetry();
  const activeMapId = runtime?.telemetry?.activeMapId ?? mapId;
  const { mapMetadata, mapEndpoints, mapZones } = useRobotMapOverlays(
    endpointId ?? undefined,
    mapId,
    { runtimeActiveMapId: activeMapId },
  );

  if (!mapMetadata) {
    return (
      <View style={[styles.miniMapBox, { alignItems: "center", justifyContent: "center" }]}>
        <AppText variant="caption" color={colors.textSecondary}>
          Đang tải bản đồ vị trí...
        </AppText>
      </View>
    );
  }

  return (
    <View style={styles.miniMapBox}>
      <LibraryMap2D
        robot={runtime?.telemetry?.pose ?? null}
        robotConnected={Boolean(runtime?.connected && !runtime.stale)}
        destination={{ x: targetX, y: targetY, yaw: targetTheta ?? 0 }}
        destinationLabel={label}
        mapEndpoints={mapEndpoints}
        mapZones={mapZones}
        selectedEndpointId={endpointId ?? undefined}
        mapMetadata={mapMetadata}
        fillContainer
        cropToContent
        zoom={1.08}
        showMapTag={false}
        showScaleBar={false}
      />
    </View>
  );
}

function ToolResultCards({
  result,
  onSelectBook,
  onSelectLocation,
  onGuideBook,
  onGuideLocation,
}: {
  result: VoiceToolResult;
  onSelectBook: (bookId: string) => void;
  onSelectLocation: (endpointId: string) => void;
  onGuideBook?: (bookId: string, title?: string) => void;
  onGuideLocation?: (endpointId: string, name?: string) => void;
}): React.ReactElement | null {
  if (result.kind === "books") {
    if (result.books.length === 0) return null;
    const primary = result.books.find(
      (b) => b.mapId && typeof b.targetX === "number" && typeof b.targetY === "number",
    );
    return (
      <View style={styles.resultList}>
        {primary && primary.mapId && typeof primary.targetX === "number" && typeof primary.targetY === "number" ? (
          <VoiceResultMiniMap
            mapId={primary.mapId}
            endpointId={primary.endpointId}
            targetX={primary.targetX}
            targetY={primary.targetY}
            targetTheta={primary.targetTheta}
            label={primary.shelfName ?? primary.title}
          />
        ) : null}
        <AppText variant="caption" color={colors.subtext}>
          {result.totalMatches} kết quả phù hợp
        </AppText>
        {result.books.map((book) => (
          <View key={book.bookId} style={styles.resultCard}>
            <Pressable
              onPress={() => onSelectBook(book.bookId)}
              style={({ pressed }) => [
                styles.resultCardMain,
                pressed && styles.resultCardPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Mở chi tiết sách ${book.title}`}
            >
              <View style={styles.resultIcon}>
                <BookOpen color={colors.primary} size={20} />
              </View>
              <View style={styles.resultCopy}>
                <AppText
                  variant="body"
                  style={styles.resultTitle}
                  numberOfLines={2}
                >
                  {book.title}
                </AppText>
                <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
                  {book.author || "Không rõ tác giả"}
                </AppText>
                {(book.floorName || book.shelfName || book.levelNumber != null) ? (
                  <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
                    {[
                      book.floorName,
                      book.shelfName
                        ? (/^kệ\b/i.test(book.shelfName.trim()) ? book.shelfName : `Kệ ${book.shelfName}`)
                        : null,
                      book.levelNumber != null ? `Ngăn ${book.levelNumber}` : null,
                    ]
                      .filter(Boolean)
                      .join(" • ")}
                  </AppText>
                ) : null}
                <AppText
                  variant="caption"
                  color={book.canGuide ? colors.primary : colors.textSecondary}
                  numberOfLines={1}
                >
                  {
                    getGuidanceStatusPresentation(
                      book.guidanceStatus as GuidanceEligibilityStatus,
                      { floorName: book.floorName, available: book.canGuide },
                    ).badgeLabel
                  }
                </AppText>
              </View>
            </Pressable>
            <View style={styles.resultActions}>
              {book.canGuide && onGuideBook ? (
                <AppButton
                  title="Dẫn đến"
                  size="md"
                  onPress={() => onGuideBook(book.bookId, book.title)}
                  style={styles.detailButton}
                />
              ) : null}
              <AppButton
                title="Chi tiết"
                variant={book.canGuide && onGuideBook ? "outline" : "primary"}
                size="md"
                onPress={() => onSelectBook(book.bookId)}
                style={styles.detailButton}
              />
            </View>
          </View>
        ))}
      </View>
    );
  }

  if (result.kind === "locations") {
    if (result.locations.length === 0) return null;
    const primary = result.locations.find(
      (l) => l.mapId && typeof l.targetX === "number" && typeof l.targetY === "number",
    );
    return (
      <View style={styles.resultList}>
        {primary && primary.mapId && typeof primary.targetX === "number" && typeof primary.targetY === "number" ? (
          <VoiceResultMiniMap
            mapId={primary.mapId}
            endpointId={primary.endpointId}
            targetX={primary.targetX}
            targetY={primary.targetY}
            targetTheta={primary.targetTheta}
            label={primary.name}
          />
        ) : null}
        <AppText variant="caption" color={colors.subtext}>
          {result.totalMatches} địa điểm phù hợp
        </AppText>
        {result.locations.map((location) => (
          <View key={location.endpointId} style={styles.resultCard}>
            <Pressable
              onPress={() => onSelectLocation(location.endpointId)}
              style={({ pressed }) => [styles.resultCardMain, pressed && styles.resultCardPressed]}
              accessibilityRole="button"
              accessibilityLabel={`Mở địa điểm ${location.name}`}
            >
              <View style={styles.resultIcon}>
                <MapPin color={colors.primary} size={20} />
              </View>
              <View style={styles.resultCopy}>
                <AppText variant="body" style={styles.resultTitle} numberOfLines={2}>
                  {location.name}
                </AppText>
                {location.floorName ? (
                  <AppText variant="caption" color={colors.textSecondary} numberOfLines={1}>
                    {location.floorName}
                  </AppText>
                ) : null}
                <AppText
                  variant="caption"
                  color={location.canGuide ? colors.primary : colors.textSecondary}
                  numberOfLines={1}
                >
                  {
                    getGuidanceStatusPresentation(
                      location.guidanceStatus as GuidanceEligibilityStatus,
                      { floorName: location.floorName, available: location.canGuide },
                    ).badgeLabel
                  }
                </AppText>
              </View>
            </Pressable>
            <View style={styles.resultActions}>
              {location.canGuide && onGuideLocation ? (
                <AppButton
                  title="Dẫn đến"
                  size="md"
                  onPress={() => onGuideLocation(location.endpointId, location.name)}
                  style={styles.detailButton}
                />
              ) : null}
              <AppButton
                title="Chi tiết"
                variant={location.canGuide && onGuideLocation ? "outline" : "primary"}
                size="md"
                onPress={() => onSelectLocation(location.endpointId)}
                style={styles.detailButton}
              />
            </View>
          </View>
        ))}
      </View>
    );
  }

  return null;
}

function ConversationMessageEntry({
  entry,
  onSelectBook,
  onSelectLocation,
  onGuideBook,
  onGuideLocation,
}: {
  entry: VoiceConversationEntry;
  onSelectBook: (bookId: string) => void;
  onSelectLocation: (endpointId: string) => void;
  onGuideBook?: (bookId: string, title?: string) => void;
  onGuideLocation?: (endpointId: string, name?: string) => void;
}): React.ReactElement {
  const isUser = entry.speaker === "user";
  return (
    <View style={[styles.messageRow, isUser && styles.userMessageRow]}>
      {!isUser ? (
        <View style={styles.assistantAvatar}>
          <AppText variant="caption" style={styles.assistantAvatarText}>
            LB
          </AppText>
        </View>
      ) : null}
      <View style={[styles.messageColumn, isUser && styles.userMessageColumn]}>
        <View
          style={[
            styles.messageBubble,
            isUser ? styles.userBubble : styles.assistantBubble,
          ]}
        >
          {entry.text ? (
            <AppText
              variant="body"
              color={isUser ? colors.surface : colors.text}
            >
              {entry.text}
            </AppText>
          ) : entry.isPending ? (
            <AppText variant="body" color={colors.textSecondary}>
              Đang tìm thông tin…
            </AppText>
          ) : null}
        </View>
        {entry.toolResult ? (
          <ToolResultCards
            result={entry.toolResult}
            onSelectBook={onSelectBook}
            onSelectLocation={onSelectLocation}
            onGuideBook={onGuideBook}
            onGuideLocation={onGuideLocation}
          />
        ) : null}
      </View>
    </View>
  );
}

function VoiceListeningModalInner({
  onClose,
  onSelectBook,
  onSelectLocation,
  onGuideBook,
  onGuideLocation,
  onGuidanceStarted,
  waitForMicRelease,
  activation = "manual",
}: Omit<VoiceListeningModalProps, "visible">): React.ReactElement {
  const recordInteraction = useMobileStore((state) => state.recordInteraction);
  const setVoiceActive = useMobileStore((state) => state.setVoiceActive);
  const { width, height, insets } = useResponsiveLayout();
  const {
    status,
    error,
    transcript,
    conversation,
    start,
    stop,
    voiceActivitySequence,
    guidanceStart,
    isMuted,
    micLevel,
    thinkingDetail,
    speechHint,
    toggleMute,
    interruptSpeaking,
  } =
    useVoiceSession({ waitForMicRelease });
  const conversationRef = useRef<ScrollView>(null);
  const baseStatusCopy = isMuted
    ? {
      title: "Đã tạm dừng nghe",
      description: "Bấm nút để tiếp tục nói.",
    }
    : getVoiceSessionCopy(status, error);
  const statusCopy =
    !isMuted && status === "listening" && speechHint
      ? { ...baseStatusCopy, description: speechHint }
      : !isMuted && status === "thinking" && thinkingDetail
        ? { ...baseStatusCopy, description: thinkingDetail }
        : !isMuted && status === "speaking"
          ? { ...baseStatusCopy, description: "Chạm vào sóng âm để ngắt lời và hỏi tiếp" }
          : baseStatusCopy;

  const handleInterruptSpeaking = useCallback(() => {
    if (status !== "speaking") return;
    recordInteraction();
    void interruptSpeaking();
  }, [interruptSpeaking, recordInteraction, status]);

  const isTogglingMuteRef = useRef(false);
  const handleToggleMute = useCallback(() => {
    if (isTogglingMuteRef.current) return;
    isTogglingMuteRef.current = true;
    recordInteraction();
    void toggleMute().finally(() => {
      setTimeout(() => {
        isTogglingMuteRef.current = false;
      }, 350);
    });
  }, [recordInteraction, toggleMute]);

  // Responsive layout dimensions
  const layout = computeVoiceModalLayout(width, height, insets);
  const maxBarHeight = layout.isNarrowHeight ? 34 : 52;
  const isWaveAnimating = isAnimatedWaveformPhase(status, isMuted);

  // Expansion state: always false initially on fresh mount
  const [isExpanded, setIsExpanded] = useState(false);

  // One progress value drives both layout and visual transition. Width is a
  // JS-driven Animated property, so this animation must never use native driver.
  const [expandProgress] = useState(() => new Animated.Value(0));

  // Waveform bar scaleY values driven purely on native UI thread (useNativeDriver: true)
  const [waveScales] = useState(() =>
    WAVEFORM_BAR_CONFIG.map((cfg) => new Animated.Value(cfg.restScale)),
  );
  const closeInFlightRef = useRef(false);
  const guidanceHandledJobRef = useRef<string | null>(null);

  const handleClose = useCallback(() => {
    if (closeInFlightRef.current) return Promise.resolve();
    closeInFlightRef.current = true;
    return stop().finally(() => {
      setVoiceActive(false);
      recordInteraction();
      onClose();
    });
  }, [onClose, recordInteraction, setVoiceActive, stop]);

  const handleSelectBook = useCallback(
    async (bookId: string) => {
      await handleClose();
      onSelectBook(bookId);
    },
    [handleClose, onSelectBook],
  );
  const handleSelectLocation = useCallback(
    async (endpointId: string) => {
      await handleClose();
      onSelectLocation(endpointId);
    },
    [handleClose, onSelectLocation],
  );

  useEffect(() => {
    if (!guidanceStart || guidanceStart.startStatus !== "ACCEPTED") return;
    if (guidanceHandledJobRef.current === guidanceStart.jobId) return;
    guidanceHandledJobRef.current = guidanceStart.jobId;
    const sessionToStart = guidanceStart;
    // Prefetch robot context while closing the voice session so GuidanceScreen renders smoothly.
    void appQueryClient.prefetchQuery({
      queryKey: ["mobile", "context"] as const,
      queryFn: () => mobileApi.getContext(),
      staleTime: 60_000,
    });
    setVoiceActive(false);
    void stop().finally(() => {
      onGuidanceStarted(sessionToStart);
    });
  }, [guidanceStart, onGuidanceStarted, setVoiceActive, stop]);

  const handleExpand = useCallback(() => {
    recordInteraction();
    setIsExpanded(true);
    Animated.timing(expandProgress, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [expandProgress, recordInteraction]);

  const handleCollapse = useCallback(() => {
    recordInteraction();
    Animated.timing(expandProgress, {
      toValue: 0,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) {
        setIsExpanded(false);
      }
    });
  }, [expandProgress, recordInteraction]);

  // A shared kiosk must not leave an abandoned reader's conversation on
  // screen. Reads lastInteractionAt from store imperatively to avoid re-renders.
  useEffect(() => {
    if (status !== "listening" || isMuted) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleNextCheck = () => {
      const lastAt = useMobileStore.getState().lastInteractionAt;
      const elapsed = Math.max(0, Date.now() - lastAt);
      const remaining = Math.max(
        500,
        mobileIdleConfig.voiceModalInactivityMs - elapsed,
      );
      timer = setTimeout(() => {
        const currentElapsed =
          Date.now() - useMobileStore.getState().lastInteractionAt;
        if (currentElapsed >= mobileIdleConfig.voiceModalInactivityMs) {
          if (__DEV__) {
            console.log(
              `[VoiceListeningModal] Inactivity timeout (${mobileIdleConfig.voiceModalInactivitySeconds}s) reached without voice activity. Auto-closing modal.`,
            );
          }
          void handleClose();
        } else {
          scheduleNextCheck();
        }
      }, remaining);
    };
    scheduleNextCheck();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [handleClose, isMuted, status, voiceActivitySequence]);

  // Session lifecycle
  useEffect(() => {
    setVoiceActive(true);
    recordInteraction();
    void start(activation === "wake" ? "Tôi nghe đây" : undefined);

    return () => {
      void stop();
      setVoiceActive(false);
    };
  }, [activation, recordInteraction, setVoiceActive, start, stop]);

  // Waveform animation:
  // - listening (unmuted): driven in real time by Android SpeechRecognizer RMS micLevel
  // - thinking (unmuted): gentle slow shimmer pulse so user sees AI is processing
  // - speaking (unmuted): smooth continuous loop while TTS plays
  useEffect(() => {
    if (status === "listening" && !isMuted) {
      return;
    }
    if (!isWaveAnimating && status !== "thinking") {
      WAVEFORM_BAR_CONFIG.forEach((cfg, index) => {
        waveScales[index].setValue(cfg.restScale);
      });
      return;
    }

    const isThinkingPhase = status === "thinking" && !isMuted;
    const loops = WAVEFORM_BAR_CONFIG.map((cfg, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(waveScales[index], {
            toValue: isThinkingPhase ? 0.58 : 1,
            duration: isThinkingPhase ? 520 + index * 90 : cfg.duration,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(waveScales[index], {
            toValue: isThinkingPhase ? 0.24 : 0.25,
            duration: isThinkingPhase ? 520 + index * 90 : cfg.duration,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
          }),
        ]),
      ),
    );
    loops.forEach((loop) => loop.start());

    return () => {
      loops.forEach((loop) => loop.stop());
    };
  }, [isMuted, isWaveAnimating, status, waveScales]);

  useEffect(() => {
    if (status !== "listening" || isMuted) return;
    const weights = [0.6, 1.0, 0.78, 0.94, 0.55];
    const animations = WAVEFORM_BAR_CONFIG.map((_, index) => {
      const target = 0.22 + 0.78 * Math.min(1, micLevel * (weights[index] ?? 0.8));
      return Animated.timing(waveScales[index], {
        toValue: target,
        duration: 55,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      });
    });
    Animated.parallel(animations).start();
  }, [isMuted, micLevel, status, waveScales]);

  const barColor = isMuted
    ? colors.subtext
    : error
      ? colors.danger
      : status === "thinking"
        ? colors.warning
        : colors.primary;

  // Conversations to display (with initial greeting if conversation array is empty)
  const displayConversation: VoiceConversationEntry[] =
    conversation.length > 0
      ? conversation
      : [
        {
          id: "initial-greeting",
          speaker: "assistant",
          text: DEFAULT_LIBOT_GREETING,
        },
      ];

  const [showHistoryLog, setShowHistoryLog] = useState(false);
  const latestToolEntry = [...conversation].reverse().find((entry) => Boolean(entry.toolResult));
  const latestToolResult = latestToolEntry?.toolResult ?? null;
  const hasStageResult = Boolean(
    latestToolResult &&
      ((latestToolResult.kind === "books" && latestToolResult.books.length > 0) ||
        (latestToolResult.kind === "locations" && latestToolResult.locations.length > 0)),
  );

  useEffect(() => {
    if (latestToolResult) {
      setShowHistoryLog(false);
    }
  }, [latestToolEntry?.id]);

  useEffect(() => {
    if (hasStageResult && !isExpanded) {
      handleExpand();
    }
  }, [hasStageResult, isExpanded, handleExpand]);

  // =========================================================================
  // Compact Viewport (< 600dp, e.g. Phone portrait)
  // Fluid modal with 100% full-width horizontal sliding transition
  // =========================================================================
  if (layout.isCompact) {
    const compactTranslateX = expandProgress.interpolate({
      inputRange: [0, 1],
      outputRange: [0, -layout.cardMaxWidth],
    });

    return (
      <View
        style={styles.overlay}
        accessibilityViewIsModal
        accessibilityRole="none"
      >
        <Pressable
          style={styles.backdropPressable}
          onPress={handleClose}
          accessibilityRole="button"
          accessibilityLabel="Đóng hộp thoại giọng nói"
        />

        <View
          style={[
            styles.compactModalContainer,
            {
              width: layout.cardMaxWidth,
              height: layout.cardMaxHeight,
            },
          ]}
        >
          <Animated.View
            style={[
              styles.compactTrack,
              {
                width: layout.cardMaxWidth * 2,
                transform: [{ translateX: compactTranslateX }],
              },
            ]}
          >
            {/* Page 1: Live Voice Panel */}
            <View
              style={[
                styles.panelCard,
                { width: layout.cardMaxWidth, height: layout.cardMaxHeight },
              ]}
            >
              {/* Header */}
              <View style={styles.panelHeader}>
                <View style={styles.headerTitleGroup}>
                  <View
                    style={[
                      styles.liveIndicatorDot,
                      isMuted && styles.liveIndicatorDotMuted,
                    ]}
                  />
                  <AppText
                    variant="subtitle"
                    color={isMuted ? colors.subtext : colors.primary}
                    style={styles.panelHeading}
                  >
                    GIỌNG NÓI TRỰC TIẾP
                  </AppText>
                </View>
                <Pressable
                  onPress={handleClose}
                  style={styles.closeButton}
                  accessibilityRole="button"
                  accessibilityLabel="Đóng cuộc trò chuyện"
                  hitSlop={6}
                >
                  <X color={colors.textSecondary} size={20} />
                </Pressable>
              </View>

              {/* Voice Content */}
              <View style={styles.liveContent}>
                <WaveformBars
                  scales={waveScales}
                  maxBarHeight={maxBarHeight}
                  barColor={barColor}
                  canInterrupt={status === "speaking" && !isMuted}
                  onPressInterrupt={handleInterruptSpeaking}
                />

                <AppText
                  variant={layout.isNarrowHeight ? "subtitle" : "heading"}
                  style={styles.voiceTitle}
                  numberOfLines={1}
                >
                  {statusCopy.title}
                </AppText>
                <AppText
                  variant="body"
                  color={
                    isMuted
                      ? colors.warning
                      : error
                        ? colors.danger
                        : colors.textSecondary
                  }
                  style={styles.voiceDescription}
                  numberOfLines={2}
                >
                  {statusCopy.description}
                </AppText>

                <Pressable
                  onPress={handleToggleMute}
                  style={({ pressed }) => [
                    styles.mutePillButton,
                    isMuted
                      ? styles.mutePillButtonMuted
                      : styles.mutePillButtonActive,
                    pressed && styles.mutePillButtonPressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={
                    isMuted ? "Bật micro để nói" : "Tắt micro tạm thời"
                  }
                >
                  {isMuted ? (
                    <MicOff
                      color={colors.danger}
                      size={18}
                      strokeWidth={2.2}
                    />
                  ) : (
                    <Mic
                      color={colors.primary}
                      size={18}
                      strokeWidth={2.2}
                    />
                  )}
                  <AppText
                    variant="caption"
                    style={[
                      styles.mutePillText,
                      isMuted
                        ? styles.mutePillTextMuted
                        : styles.mutePillTextActive,
                    ]}
                  >
                    {isMuted
                      ? "Micro đang tắt"
                      : "Tạm dừng nghe"}
                  </AppText>
                </Pressable>
              </View>

              {/* Bottom Transcript */}
              <View style={styles.liveTranscript}>
                <AppText
                  variant="body"
                  style={styles.liveTranscriptText}
                  numberOfLines={2}
                >
                  <AppText style={styles.liveTranscriptPrefix}>Bạn: </AppText>
                  &quot;
                  {isMuted
                    ? "Micro đang tắt…"
                    : transcript || "Tôi muốn tìm sách…"}
                  &quot;
                  {status === "listening" && !isMuted ? (
                    <AppText color={colors.primary} style={styles.cursorText}>
                      {" "}
                      |
                    </AppText>
                  ) : null}
                </AppText>
              </View>

              {/* Expand tab at right edge */}
              <Pressable
                onPress={handleExpand}
                style={styles.compactExpandTab}
                accessibilityRole="button"
                accessibilityLabel="Mở nhật ký trò chuyện"
                hitSlop={{ top: 12, bottom: 12, left: 16, right: 16 }}
              >
                <ChevronRight
                  color={colors.textSecondary}
                  size={16}
                  strokeWidth={2.2}
                />
              </Pressable>
            </View>

            {/* Page 2: Conversation Log Panel */}
            <View
              style={[
                styles.panelCard,
                { width: layout.cardMaxWidth, height: layout.cardMaxHeight },
              ]}
            >
              {/* Header with back button and close button */}
              <View style={styles.panelHeader}>
                <View style={styles.headerTitleGroup}>
                  <Pressable
                    onPress={handleCollapse}
                    style={styles.headerIconButton}
                    accessibilityRole="button"
                    accessibilityLabel="Thu gọn nhật ký trò chuyện"
                    hitSlop={8}
                  >
                    <ChevronLeft
                      color={colors.textSecondary}
                      size={22}
                      strokeWidth={2.5}
                    />
                  </Pressable>
                  <MessageCircle color={colors.primary} size={20} />
                  <AppText
                    variant="subtitle"
                    style={styles.conversationHeading}
                  >
                    {hasStageResult && !showHistoryLog ? "VỊ TRÍ & BẢN ĐỒ" : "NHẬT KÝ TRÒ CHUYỆN"}
                  </AppText>
                </View>

                <View style={styles.headerActionsGroup}>
                  {hasStageResult ? (
                    <Pressable
                      onPress={() => setShowHistoryLog((v) => !v)}
                      style={styles.stageTogglePill}
                      accessibilityRole="button"
                    >
                      <AppText variant="caption" color={colors.primary} style={styles.stageToggleText}>
                        {showHistoryLog ? "Xem bản đồ" : "Lịch sử"}
                      </AppText>
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={handleClose}
                    style={styles.headerIconButton}
                    accessibilityRole="button"
                    accessibilityLabel="Đóng cuộc trò chuyện"
                    hitSlop={6}
                  >
                    <X color={colors.textSecondary} size={20} />
                  </Pressable>
                </View>
              </View>

              {hasStageResult && !showHistoryLog && latestToolResult ? (
                <VoiceResultStage
                  result={latestToolResult}
                  isLandscape={width > height}
                  onSelectBook={handleSelectBook}
                  onSelectLocation={handleSelectLocation}
                  onGuideBook={onGuideBook}
                  onGuideLocation={onGuideLocation}
                />
              ) : (
                <ScrollView
                  ref={conversationRef}
                  style={styles.conversationScroll}
                  contentContainerStyle={styles.conversationContent}
                  showsVerticalScrollIndicator={false}
                  onContentSizeChange={() =>
                    conversationRef.current?.scrollToEnd({ animated: true })
                  }
                  onTouchStart={recordInteraction}
                >
                  {displayConversation.map((entry) => (
                    <ConversationMessageEntry
                      key={entry.id}
                      entry={entry}
                      onSelectBook={handleSelectBook}
                      onSelectLocation={handleSelectLocation}
                      onGuideBook={onGuideBook}
                      onGuideLocation={onGuideLocation}
                    />
                  ))}
                </ScrollView>
              )}
            </View>
          </Animated.View>
        </View>
      </View>
    );
  }

  // =========================================================================
  // Medium (600–839dp) and Expanded (>= 840dp) Viewports
  // Fluid modal widening from single panel into two distinct panels (anh1 -> anh2)
  // =========================================================================
  const isMapStageExpanded = hasStageResult && !showHistoryLog;
  const targetExpandedWidth = isMapStageExpanded
    ? Math.max(layout.expandedWidth, width - Math.max(insets.left + insets.right, 24))
    : layout.expandedWidth;
  const targetModalHeight = isMapStageExpanded
    ? Math.max(layout.cardMaxHeight, height - Math.max(insets.top + insets.bottom, 24))
    : layout.cardMaxHeight;
  const targetLeftWidth = isMapStageExpanded ? 0 : layout.panelWidth;
  const targetRightWidth = isMapStageExpanded
    ? targetExpandedWidth
    : Math.max(layout.panelWidth, targetExpandedWidth - targetLeftWidth - layout.panelGap);

  const containerWidth = expandProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [layout.collapsedWidth, targetExpandedWidth],
  });

  const leftPanelWidth = expandProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [layout.collapsedWidth, targetLeftWidth],
  });

  const rightPanelWidth = expandProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, targetRightWidth],
  });

  const rightPanelOpacity = expandProgress.interpolate({
    inputRange: [0, 0.25, 1],
    outputRange: [0, 0.15, 1],
    extrapolate: "clamp",
  });

  const rightPanelTranslateX = expandProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [36, 0],
    extrapolate: "clamp",
  });

  const expandTabOpacity = expandProgress.interpolate({
    inputRange: [0, 0.3],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });

  const leftCloseOpacity = expandProgress.interpolate({
    inputRange: [0, 0.4],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });

  return (
    <View
      style={styles.overlay}
      accessibilityViewIsModal
      accessibilityRole="none"
    >
      <Pressable
        style={styles.backdropPressable}
        onPress={handleClose}
        accessibilityRole="button"
        accessibilityLabel="Đóng hộp thoại giọng nói"
      />

      <Animated.View
        style={[
          styles.twoPanelContainer,
          {
            width: containerWidth,
            height: targetModalHeight,
          },
        ]}
      >
        {/* Left Panel: Live Voice Panel (hidden when Map Stage is active) */}
        <Animated.View
          pointerEvents={isMapStageExpanded ? "none" : "auto"}
          style={[
            styles.panelCard,
            {
              width: leftPanelWidth,
              height: targetModalHeight,
              opacity: isMapStageExpanded ? 0 : 1,
              overflow: "hidden",
            },
          ]}
        >
          {/* Header */}
          <View style={styles.panelHeader}>
            <View style={styles.headerTitleGroup}>
              <View
                style={[
                  styles.liveIndicatorDot,
                  isMuted && styles.liveIndicatorDotMuted,
                ]}
              />
              <AppText
                variant="subtitle"
                color={isMuted ? colors.subtext : colors.primary}
                style={styles.panelHeading}
              >
                GIỌNG NÓI TRỰC TIẾP
              </AppText>
            </View>

            {/* Close button on left panel (visible when collapsed) */}
            <Animated.View
              style={{ opacity: leftCloseOpacity }}
              pointerEvents={isExpanded ? "none" : "auto"}
            >
              <Pressable
                onPress={handleClose}
                style={styles.closeButton}
                accessibilityRole="button"
                accessibilityLabel="Đóng cuộc trò chuyện"
                hitSlop={6}
              >
                <X color={colors.textSecondary} size={20} />
              </Pressable>
            </Animated.View>
          </View>

          {/* Voice Waveform and Status */}
          <View style={styles.liveContent}>
            <WaveformBars
              scales={waveScales}
              maxBarHeight={maxBarHeight}
              barColor={barColor}
              canInterrupt={status === "speaking" && !isMuted}
              onPressInterrupt={handleInterruptSpeaking}
            />

            <AppText
              variant={layout.isNarrowHeight ? "subtitle" : "heading"}
              style={styles.voiceTitle}
              numberOfLines={1}
            >
              {statusCopy.title}
            </AppText>
            <AppText
              variant="body"
              color={
                isMuted
                  ? colors.warning
                  : error
                    ? colors.danger
                    : colors.textSecondary
              }
              style={styles.voiceDescription}
              numberOfLines={2}
            >
              {statusCopy.description}
            </AppText>

            <Pressable
              onPress={handleToggleMute}
              style={({ pressed }) => [
                styles.mutePillButton,
                isMuted
                  ? styles.mutePillButtonMuted
                  : styles.mutePillButtonActive,
                pressed && styles.mutePillButtonPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                isMuted ? "Bật micro để nói" : "Tắt micro tạm thời"
              }
            >
              {isMuted ? (
                <MicOff
                  color={colors.danger}
                  size={18}
                  strokeWidth={2.2}
                />
              ) : (
                <Mic
                  color={colors.primary}
                  size={18}
                  strokeWidth={2.2}
                />
              )}
              <AppText
                variant="caption"
                style={[
                  styles.mutePillText,
                  isMuted
                    ? styles.mutePillTextMuted
                    : styles.mutePillTextActive,
                ]}
              >
                {isMuted
                  ? "Micro đang tắt"
                  : "Tạm dừng nghe"}
              </AppText>
            </Pressable>
          </View>

          {/* Bottom Transcript */}
          <View style={styles.liveTranscript}>
            <AppText
              variant="body"
              style={styles.liveTranscriptText}
              numberOfLines={2}
            >
              <AppText style={styles.liveTranscriptPrefix}>Bạn: </AppText>
              &quot;
              {isMuted
                ? "Micro đang tắt…"
                : transcript || "Tôi muốn tìm sách…"}
              &quot;
              {status === "listening" && !isMuted ? (
                <AppText color={colors.primary} style={styles.cursorText}>
                  {" "}
                  |
                </AppText>
              ) : null}
            </AppText>
          </View>

          {/* Expand tab at right edge of collapsed modal (anh1) */}
          <Animated.View
            style={[
              styles.expandTabWrapper,
              {
                opacity: expandTabOpacity,
              },
            ]}
            pointerEvents={isExpanded ? "none" : "auto"}
          >
            <Pressable
              onPress={handleExpand}
              style={styles.expandTab}
              accessibilityRole="button"
              accessibilityLabel="Mở nhật ký trò chuyện"
              hitSlop={{ top: 12, bottom: 12, left: 14, right: 18 }}
            >
              <ChevronRight
                color={colors.textSecondary}
                size={16}
                strokeWidth={2.2}
              />
            </Pressable>
          </Animated.View>
        </Animated.View>

        {/* Right Panel: Conversation Log / Full Map Stage */}
        <Animated.View
          style={[
            styles.panelCard,
            styles.rightPanelCard,
            {
              width: rightPanelWidth,
              height: targetModalHeight,
              marginLeft: isMapStageExpanded ? 0 : layout.panelGap,
              opacity: rightPanelOpacity,
              transform: [{ translateX: rightPanelTranslateX }],
            },
          ]}
          pointerEvents={isExpanded ? "auto" : "none"}
        >
          {/* Header */}
          <View style={styles.panelHeader}>
            <View style={styles.headerTitleGroup}>
              <MessageCircle color={colors.primary} size={20} />
              <AppText variant="subtitle" style={styles.conversationHeading}>
                {hasStageResult && !showHistoryLog ? "VỊ TRÍ & BẢN ĐỒ" : "NHẬT KÝ TRÒ CHUYỆN"}
              </AppText>
              {isMapStageExpanded ? (
                <Pressable
                  onPress={handleToggleMute}
                  style={[
                    styles.stageTogglePill,
                    {
                      borderColor: isMuted ? colors.danger : colors.primary,
                      backgroundColor: isMuted ? "#FEF2F2" : "#F0F6FF",
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 4,
                    },
                  ]}
                  accessibilityRole="button"
                >
                  {isMuted ? (
                    <MicOff color={colors.danger} size={13} />
                  ) : (
                    <Mic color={colors.primary} size={13} />
                  )}
                  <AppText
                    variant="caption"
                    color={isMuted ? colors.danger : colors.primary}
                    style={styles.stageToggleText}
                  >
                    {isMuted ? "Mic tắt" : statusCopy.title}
                  </AppText>
                </Pressable>
              ) : null}
            </View>

            <View style={styles.headerActionsGroup}>
              {hasStageResult ? (
                <Pressable
                  onPress={() => setShowHistoryLog((v) => !v)}
                  style={styles.stageTogglePill}
                  accessibilityRole="button"
                >
                  <AppText variant="caption" color={colors.primary} style={styles.stageToggleText}>
                    {showHistoryLog ? "Xem bản đồ" : "Lịch sử"}
                  </AppText>
                </Pressable>
              ) : null}
              {/* Close button X */}
              <Pressable
                onPress={handleClose}
                style={styles.headerIconButton}
                accessibilityRole="button"
                accessibilityLabel="Đóng cuộc trò chuyện"
                hitSlop={6}
              >
                <X color={colors.textSecondary} size={20} />
              </Pressable>
            </View>
          </View>

          {/* Divider collapse tab at the left edge of right panel */}
          {!isMapStageExpanded ? (
            <Pressable
              onPress={handleCollapse}
              style={styles.dividerCollapseTab}
              accessibilityRole="button"
              accessibilityLabel="Thu gọn nhật ký trò chuyện"
              hitSlop={{ top: 12, bottom: 12, left: 18, right: 14 }}
            >
              <ChevronLeft
                color={colors.textSecondary}
                size={16}
                strokeWidth={2.2}
              />
            </Pressable>
          ) : null}

          {hasStageResult && !showHistoryLog && latestToolResult ? (
            <VoiceResultStage
              result={latestToolResult}
              isLandscape={width > height}
              onSelectBook={handleSelectBook}
              onSelectLocation={handleSelectLocation}
              onGuideBook={onGuideBook}
              onGuideLocation={onGuideLocation}
            />
          ) : (
            <ScrollView
              ref={conversationRef}
              style={styles.conversationScroll}
              contentContainerStyle={styles.conversationContent}
              showsVerticalScrollIndicator={false}
              onContentSizeChange={() =>
                conversationRef.current?.scrollToEnd({ animated: true })
              }
              onTouchStart={recordInteraction}
            >
              {displayConversation.map((entry) => (
                <ConversationMessageEntry
                  key={entry.id}
                  entry={entry}
                  onSelectBook={handleSelectBook}
                  onSelectLocation={handleSelectLocation}
                  onGuideBook={onGuideBook}
                  onGuideLocation={onGuideLocation}
                />
              ))}
            </ScrollView>
          )}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

export function VoiceListeningModal({
  visible,
  activation,
  waitForMicRelease,
  onClose,
  onSelectBook,
  onSelectLocation,
  onGuideBook,
  onGuideLocation,
  onGuidanceStarted,
}: VoiceListeningModalProps): React.ReactElement | null {
  if (!visible) return null;
  return (
    <VoiceListeningModalInner
      key="voice-modal-active"
      activation={activation}
      waitForMicRelease={waitForMicRelease}
      onClose={onClose}
      onSelectBook={onSelectBook}
      onSelectLocation={onSelectLocation}
      onGuideBook={onGuideBook}
      onGuideLocation={onGuideLocation}
      onGuidanceStarted={onGuidanceStarted}
    />
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: IDLE_MENU_CONFIG.zIndex.modal,
    elevation: 20,
    justifyContent: "center",
    alignItems: "center",
  },
  backdropPressable: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(23, 24, 28, 0.55)",
  },

  // Two-panel layout container
  twoPanelContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },

  // Base card for panels (rounded white card matching anh1 & anh2)
  panelCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg + 4,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: spacing.lg,
    overflow: "visible",
    ...shadows.card,
    shadowColor: colors.text,
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 10,
  },
  rightPanelCard: {
    padding: 0,
    overflow: "visible",
  },

  // Header
  panelHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.xs,
  },
  headerTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  headerActionsGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  liveIndicatorDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  liveIndicatorDotMuted: {
    backgroundColor: colors.subtext,
  },
  panelHeading: {
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  conversationHeading: {
    color: colors.text,
    fontWeight: "700",
  },

  // Buttons
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  headerIconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  headerIconButtonMuted: {
    backgroundColor: "#FEE2E2",
  },

  // Live content
  liveContent: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: spacing.md,
  },
  waveBarsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 56,
    gap: 8,
    marginBottom: spacing.lg,
  },
  waveBar: {
    width: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  voiceTitle: {
    textAlign: "center",
    color: colors.text,
    marginBottom: spacing.xs,
    fontWeight: "700",
  },
  voiceDescription: {
    textAlign: "center",
    lineHeight: 20,
    maxWidth: 320,
  },
  mutePillButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 24,
    marginTop: spacing.md,
    borderWidth: 1.5,
  },
  mutePillButtonActive: {
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.primary,
  },
  mutePillButtonMuted: {
    backgroundColor: "#FEE2E2",
    borderColor: colors.danger,
  },
  mutePillButtonPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.98 }],
  },
  mutePillText: {
    fontWeight: "600",
    fontSize: 13,
  },
  mutePillTextActive: {
    color: colors.primary,
  },
  mutePillTextMuted: {
    color: colors.danger,
  },

  // Live Transcript
  liveTranscript: {
    minHeight: 56,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    justifyContent: "center",
  },
  liveTranscriptPrefix: {
    fontWeight: "700",
    color: colors.text,
  },
  liveTranscriptText: {
    color: colors.text,
  },
  cursorText: {
    fontWeight: "700",
  },

  // Expand tab protruding from right edge of collapsed card (matching anh1.jpeg)
  expandTabWrapper: {
    position: "absolute",
    right: -24,
    top: "50%",
    transform: [{ translateY: -27 }],
    zIndex: 10,
  },
  expandTab: {
    width: 26,
    height: 54,
    borderTopRightRadius: radius.md,
    borderBottomRightRadius: radius.md,
    borderTopLeftRadius: 0,
    borderBottomLeftRadius: 0,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderLeftWidth: 0,
    borderColor: colors.borderLight,
    alignItems: "center",
    justifyContent: "center",
    ...shadows.card,
    shadowColor: colors.text,
    shadowOffset: { width: 3, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 4,
  },

  // Divider collapse tab
  dividerCollapseTab: {
    position: "absolute",
    left: -26,
    top: "50%",
    transform: [{ translateY: -27 }],
    width: 26,
    height: 54,
    borderTopLeftRadius: radius.md,
    borderBottomLeftRadius: radius.md,
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderRightWidth: 0,
    borderColor: colors.borderLight,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 10,
    ...shadows.card,
    shadowColor: colors.text,
    shadowOffset: { width: -3, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 4,
  },

  // Compact layout expand tab
  compactExpandTab: {
    position: "absolute",
    right: 0,
    top: "50%",
    transform: [{ translateY: -27 }],
    width: 26,
    height: 54,
    borderTopLeftRadius: radius.md,
    borderBottomLeftRadius: radius.md,
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderRightWidth: 0,
    borderColor: colors.borderLight,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 10,
    ...shadows.card,
    elevation: 4,
  },

  // Conversation panel
  conversationScroll: {
    flex: 1,
  },
  conversationContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xl,
    gap: spacing.md,
  },
  messageRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  userMessageRow: {
    justifyContent: "flex-end",
  },
  assistantAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  assistantAvatarText: {
    color: colors.surface,
    fontWeight: "700",
    fontSize: 12,
  },
  messageColumn: {
    flexShrink: 1,
    maxWidth: "88%",
  },
  userMessageColumn: {
    alignItems: "flex-end",
  },
  messageBubble: {
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 40,
    justifyContent: "center",
  },
  assistantBubble: {
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  userBubble: {
    backgroundColor: colors.primary,
  },

  // Tool results
  resultList: {
    marginTop: spacing.xs,
    gap: spacing.xs,
    width: "100%",
  },
  miniMapBox: {
    flex: 1,
    minHeight: 180,
    width: "100%",
    borderRadius: radius.md,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surface,
  },
  stageContainer: {
    flex: 1,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  stageContainerRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  heroMapBox: {
    flex: 1,
    minHeight: 220,
    width: "100%",
  },
  heroMapBoxLandscape: {
    flex: 1.8,
    height: "100%",
  },
  stageSideColumn: {
    gap: spacing.xs,
  },
  stageSideColumnLandscape: {
    flex: 1,
    justifyContent: "space-between",
  },
  stageListScroll: {
    flexGrow: 0,
  },
  stageBadgeInline: {
    fontWeight: "600",
    marginTop: 2,
  },
  stageListContent: {
    gap: spacing.xs,
  },
  stageCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    minHeight: 48,
  },
  stageCardActive: {
    borderColor: colors.primary,
    backgroundColor: "#F0F6FF",
  },
  stageBadge: {
    fontWeight: "600",
    marginLeft: spacing.xs,
  },
  stageActionBar: {
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    gap: 4,
  },
  stageActionButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  stagePrimaryBtn: {
    flex: 1,
  },
  stageSecondaryBtn: {
    minWidth: 96,
  },
  stageVoiceHint: {
    textAlign: "center",
  },
  stageTogglePill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: "#F0F6FF",
  },
  stageToggleText: {
    fontWeight: "600",
  },
  resultActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  resultCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: radius.md,
    padding: spacing.sm,
    minHeight: 60,
  },
  resultCardMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    alignSelf: "stretch",
  },
  resultCardPressed: {
    backgroundColor: colors.primarySoft,
  },
  resultIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  resultCopy: {
    flex: 1,
    gap: 2,
  },
  detailButton: {
    marginRight: spacing.xs,
    minWidth: 84,
    minHeight: 44,
  },
  resultTitle: {
    color: colors.text,
    fontWeight: "700",
  },

  // Compact layout specifics
  compactModalContainer: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg + 4,
    borderWidth: 1,
    borderColor: colors.borderLight,
    overflow: "hidden",
    ...shadows.card,
    elevation: 10,
  },
  compactTrack: {
    flexDirection: "row",
    height: "100%",
  },
});

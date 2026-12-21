import React, { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { List as ListIcon, Map as MapIcon } from "lucide-react-native";
import { useMobileStore } from "@/core/state";
import { LibraryMap2D } from "@/features/guidance/components/LibraryMap2D";
import { useRobotMapOverlays } from "@/features/guidance/hooks/useRobotMapOverlays";
import { useRobotRuntimeTelemetry } from "@/features/guidance/hooks/useRobotRuntimeTelemetry";
import {
  AppButton,
  AppEmptyState,
  AppErrorState,
  AppHeader,
  AppInput,
  AppLoading,
  AppText,
} from "@/shared/ui";
import { useDebounce } from "@/shared/lib";
import { useResponsiveLayout } from "@/shared/layout";
import { colors, radius, spacing } from "@/shared/theme";
import { useInfiniteFacilities } from "../hooks/useFacilities";
import { FacilityCardItem } from "../components/FacilityCardItem";
import type { FacilitySearchItem } from "../types/facility.types";

export interface FacilitySearchScreenProps {
  onSelectFacility: (facilityId: string) => void;
  onStartGuidance?: (facilityId: string) => void;
  onBackToIdle: () => void;
}

export function FacilitySearchScreen({
  onSelectFacility,
  onStartGuidance,
  onBackToIdle,
}: FacilitySearchScreenProps): React.ReactElement {
  const { insets, isCompactWidth, isExpandedWidth, tokens, width, height } =
    useResponsiveLayout();
  const isLandscape = width > height;
  const recordInteraction = useMobileStore((state) => state.recordInteraction);
  const [searchInput, setSearchInput] = useState("");
  const [onlyCurrentFloor, setOnlyCurrentFloor] = useState(true);
  const [viewMode, setViewMode] = useState<"list" | "map">("list");
  const [selectedFacilityId, setSelectedFacilityId] = useState<string | null>(null);
  const query = useDebounce(searchInput, 300);
  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useInfiniteFacilities({ query, onlyCurrentFloor });
  const facilities = useMemo(
    () => data?.pages.flatMap((page) => page.items) ?? [],
    [data?.pages],
  );
  const { runtime, context } = useRobotRuntimeTelemetry();
  const activeMapId =
    runtime?.telemetry?.activeMapId ?? context?.activeMapId ?? null;
  const currentFloorFacilities = useMemo(
    () => facilities.filter((item) => item.isCurrentFloor !== false),
    [facilities],
  );
  const selectedMapFacility = useMemo(
    () =>
      currentFloorFacilities.find((item) => item.id === selectedFacilityId) ??
      currentFloorFacilities[0] ??
      null,
    [currentFloorFacilities, selectedFacilityId],
  );
  const { mapMetadata, mapEndpoints, mapZones } = useRobotMapOverlays(
    viewMode === "map" ? selectedMapFacility?.endpointId : undefined,
    viewMode === "map" ? (selectedMapFacility?.mapId ?? activeMapId) : undefined,
    {
      runtimeActiveMapId: activeMapId,
    },
  );
  const selectedEndpointPose = useMemo(() => {
    if (!selectedMapFacility) return null;
    const ep = mapEndpoints.find((item) => item.id === selectedMapFacility.endpointId);
    return ep ? { x: ep.x, y: ep.y, yaw: ep.theta } : null;
  }, [mapEndpoints, selectedMapFacility]);

  const renderFacility = ({ item }: { item: FacilitySearchItem }) => (
    <FacilityCardItem
      item={item}
      onPress={(id: string) => {
        recordInteraction();
        onSelectFacility(id);
      }}
      onQuickGuide={
        onStartGuidance
          ? (id: string) => {
              recordInteraction();
              onStartGuidance(id);
            }
          : undefined
      }
      isCompactWidth={isCompactWidth}
      isExpandedWidth={isExpandedWidth}
    />
  );

  return (
    <View style={styles.container}>
      <AppHeader
        title="Tìm địa điểm"
        subtitle="Tìm địa điểm và để robot dẫn đường"
        onBack={onBackToIdle}
        backLabel="Màn hình chờ"
      />

      <View
        style={[
          styles.searchSection,
          {
            paddingLeft: Math.max(insets.left, tokens.pagePaddingHorizontal),
            paddingRight: Math.max(insets.right, tokens.pagePaddingHorizontal),
          },
        ]}
      >
        <AppInput
          value={searchInput}
          onChangeText={(value) => {
            recordInteraction();
            setSearchInput(value);
          }}
          placeholder="Nhập tên địa điểm..."
          onClear={() => setSearchInput("")}
        />
        <View style={styles.filterToolbar}>
          <View style={styles.filterRow}>
            <Pressable
              onPress={() => {
                recordInteraction();
                setOnlyCurrentFloor(true);
              }}
              style={[
                styles.filterChip,
                onlyCurrentFloor && styles.filterChipActive,
              ]}
            >
              <AppText
                variant="caption"
                color={onlyCurrentFloor ? colors.surface : colors.textSecondary}
              >
                Trên tầng này
              </AppText>
            </Pressable>
            <Pressable
              onPress={() => {
                recordInteraction();
                setOnlyCurrentFloor(false);
              }}
              style={[
                styles.filterChip,
                !onlyCurrentFloor && styles.filterChipActive,
              ]}
            >
              <AppText
                variant="caption"
                color={!onlyCurrentFloor ? colors.surface : colors.textSecondary}
              >
                Tất cả các tầng
              </AppText>
            </Pressable>
          </View>

          <View style={styles.viewToggle}>
            <Pressable
              onPress={() => {
                recordInteraction();
                setViewMode("list");
              }}
              style={[
                styles.viewToggleBtn,
                viewMode === "list" && styles.viewToggleBtnActive,
              ]}
            >
              <ListIcon
                size={15}
                color={viewMode === "list" ? colors.surface : colors.textSecondary}
              />
              <AppText
                variant="caption"
                color={viewMode === "list" ? colors.surface : colors.textSecondary}
              >
                Danh sách
              </AppText>
            </Pressable>
            <Pressable
              onPress={() => {
                recordInteraction();
                setOnlyCurrentFloor(true);
                setViewMode("map");
              }}
              style={[
                styles.viewToggleBtn,
                viewMode === "map" && styles.viewToggleBtnActive,
              ]}
            >
              <MapIcon
                size={15}
                color={viewMode === "map" ? colors.surface : colors.textSecondary}
              />
              <AppText
                variant="caption"
                color={viewMode === "map" ? colors.surface : colors.textSecondary}
              >
                Bản đồ
              </AppText>
            </Pressable>
          </View>
        </View>
      </View>

      <View
        style={[
          styles.results,
          {
            paddingLeft: Math.max(insets.left, tokens.pagePaddingHorizontal),
            paddingRight: Math.max(insets.right, tokens.pagePaddingHorizontal),
          },
        ]}
      >
        {isLoading ? (
          <AppLoading message="Đang tìm địa điểm..." />
        ) : isError ? (
          <AppErrorState
            title="Không thể tải địa điểm"
            message={error?.message ?? "Đã xảy ra lỗi khi tìm địa điểm."}
            onRetry={refetch}
          />
        ) : viewMode === "map" ? (
          currentFloorFacilities.length === 0 || !activeMapId ? (
            <AppEmptyState
              title="Chưa có bản đồ tầng hiện tại"
              message="Robot chưa có bản đồ sẵn sàng hoặc không có khu vực trên tầng này."
              actionTitle="Xem danh sách"
              onAction={() => setViewMode("list")}
            />
          ) : (
            <View
              style={[
                styles.mapModeWrapper,
                isLandscape ? styles.mapModeRow : styles.mapModeCol,
                { paddingBottom: Math.max(insets.bottom, spacing.md) },
              ]}
            >
              <View style={styles.mapCanvasBox}>
                <LibraryMap2D
                  robot={runtime?.telemetry?.pose ?? null}
                  robotConnected={Boolean(runtime?.connected && !runtime.stale)}
                  destination={selectedEndpointPose}
                  destinationLabel={selectedMapFacility?.name}
                  mapEndpoints={mapEndpoints}
                  mapZones={mapZones}
                  selectedEndpointId={selectedMapFacility?.endpointId}
                  mapMetadata={mapMetadata ?? undefined}
                  fillContainer
                  showMapTag={false}
                  showScaleBar={false}
                  testID="facility-search-map"
                />
              </View>

              <View style={isLandscape ? styles.mapSidePanel : styles.mapBottomPanel}>
                <ScrollView
                  horizontal={!isLandscape}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.mapPointList}
                >
                  {currentFloorFacilities.map((facility) => {
                    const selected = facility.id === selectedMapFacility?.id;
                    return (
                      <Pressable
                        key={facility.id}
                        onPress={() => {
                          recordInteraction();
                          setSelectedFacilityId(facility.id);
                        }}
                        style={[
                          styles.mapPointChip,
                          selected && styles.mapPointChipActive,
                        ]}
                      >
                        <AppText
                          variant="caption"
                          color={selected ? colors.surface : colors.text}
                          style={styles.chipText}
                        >
                          {facility.name}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {selectedMapFacility ? (
                  <View style={styles.mapSelectedCard}>
                    <AppText variant="subtitle" numberOfLines={1}>
                      {selectedMapFacility.name}
                    </AppText>
                    <AppText variant="caption" color={colors.textSecondary}>
                      {selectedMapFacility.floorName ?? "Tầng hiện tại"}
                    </AppText>
                    <View style={styles.mapSelectedActions}>
                      <AppButton
                        title="Chi tiết"
                        variant="secondary"
                        size="md"
                        onPress={() => onSelectFacility(selectedMapFacility.id)}
                        style={styles.mapActionBtn}
                      />
                      {onStartGuidance && selectedMapFacility.canGuide !== false ? (
                        <AppButton
                          title="Dẫn đường"
                          size="md"
                          onPress={() => onStartGuidance(selectedMapFacility.id)}
                          style={styles.mapActionBtn}
                        />
                      ) : null}
                    </View>
                  </View>
                ) : null}
              </View>
            </View>
          )
        ) : facilities.length === 0 ? (
          <AppEmptyState
            title="Không tìm thấy địa điểm"
            message="Vui lòng thử từ khóa khác."
            actionTitle="Xóa tìm kiếm"
            onAction={() => {
              setSearchInput("");
            }}
          />
        ) : (
          <FlatList
            key={isExpandedWidth ? "facility-grid" : "facility-list"}
            data={facilities}
            keyExtractor={(item) => item.id}
            renderItem={renderFacility}
            numColumns={isExpandedWidth ? 2 : 1}
            columnWrapperStyle={isExpandedWidth ? styles.columns : undefined}
            onEndReached={() => {
              if (hasNextPage && !isFetchingNextPage) {
                void fetchNextPage();
              }
            }}
            onEndReachedThreshold={0.4}
            ListFooterComponent={
              isFetchingNextPage ? (
                <ActivityIndicator style={{ paddingVertical: spacing.md }} />
              ) : null
            }
            contentContainerStyle={[
              styles.list,
              {
                paddingBottom: Math.max(
                  insets.bottom + spacing.xl,
                  spacing.xxl,
                ),
              },
            ]}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  searchSection: {
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  filters: {
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  chip: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: 20,
    justifyContent: "center",
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  chipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontWeight: "600",
  },
  chipTextSelected: {
    fontWeight: "700",
  },
  results: {
    flex: 1,
  },
  list: {
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  columns: {
    gap: spacing.md,
  },
  filterToolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  filterRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  viewToggle: {
    flexDirection: "row",
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: 2,
    gap: 2,
  },
  viewToggleBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
  },
  viewToggleBtnActive: {
    backgroundColor: colors.primary,
  },
  mapModeWrapper: {
    flex: 1,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  mapModeRow: {
    flexDirection: "row",
  },
  mapModeCol: {
    flexDirection: "column",
  },
  mapCanvasBox: {
    flex: 1,
    minHeight: 240,
  },
  mapSidePanel: {
    width: 300,
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  mapBottomPanel: {
    gap: spacing.sm,
  },
  mapPointList: {
    gap: spacing.xs,
    flexWrap: "wrap",
    flexDirection: "row",
  },
  mapPointChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  mapPointChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  mapSelectedCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: spacing.md,
    gap: spacing.xs,
  },
  mapSelectedActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  mapActionBtn: {
    flex: 1,
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surfaceAlt,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
});

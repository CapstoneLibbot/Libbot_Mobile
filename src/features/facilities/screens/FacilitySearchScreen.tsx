import React, { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from "react-native";
import { useMobileStore } from "@/core/state";
import {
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
  const { insets, isCompactWidth, isExpandedWidth, tokens } =
    useResponsiveLayout();
  const recordInteraction = useMobileStore((state) => state.recordInteraction);
  const [searchInput, setSearchInput] = useState("");
  const [onlyCurrentFloor, setOnlyCurrentFloor] = useState(true);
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
  filterRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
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

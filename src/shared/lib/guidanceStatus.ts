import type { GuidanceEligibilityStatus } from "@/services/api/mobileApi";

export type GuidanceStatusTone = "success" | "warning" | "muted" | "danger";

export interface GuidanceStatusPresentation {
  canGuide: boolean;
  badgeLabel: string;
  tone: GuidanceStatusTone;
  reasonText: string;
}

export function getGuidanceStatusPresentation(
  status?: GuidanceEligibilityStatus | null,
  options?: {
    floorName?: string | null;
    available?: boolean;
  },
): GuidanceStatusPresentation {
  const floorSuffix = options?.floorName ? ` (${options.floorName})` : "";

  switch (status) {
    case "CAN_GUIDE":
      return {
        canGuide: true,
        badgeLabel: "Sẵn sàng dẫn đường",
        tone: "success",
        reasonText: "Robot có thể dẫn đường tới vị trí này",
      };
    case "DIFFERENT_FLOOR":
      return {
        canGuide: false,
        badgeLabel: options?.floorName ? `Ở ${options.floorName}` : "Ở tầng khác",
        tone: "warning",
        reasonText: "Sách nằm ở tầng khác với robot",
      };
    case "DIFFERENT_MAP":
      return {
        canGuide: false,
        badgeLabel: "Khác bản đồ robot",
        tone: "warning",
        reasonText: "Nằm ở bản đồ khác với robot",
      };
    case "SHELF_NOT_MAPPED":
      return {
        canGuide: false,
        badgeLabel: "Chưa hỗ trợ dẫn đường",
        tone: "warning",
        reasonText: "Robot chưa hỗ trợ dẫn tới kệ này — vui lòng tự đến theo vị trí trên",
      };
    case "OUT_OF_STOCK":
      return {
        canGuide: false,
        badgeLabel: "Hết sách",
        tone: "danger",
        reasonText: "Hiện sách đã được mượn hết",
      };
    case "ROBOT_UNAVAILABLE":
      return {
        canGuide: false,
        badgeLabel: "Robot chưa sẵn sàng",
        tone: "muted",
        reasonText: "Robot đang bận hoặc chưa sẵn sàng",
      };
    default: {
      const available = options?.available ?? false;
      return available
        ? {
            canGuide: true,
            badgeLabel: "Có sẵn",
            tone: "success",
            reasonText: "Có sẵn tại thư viện",
          }
        : {
            canGuide: false,
            badgeLabel: "Không khả dụng",
            tone: "muted",
            reasonText: "Chưa thể dẫn đường lúc này",
          };
    }
  }
}

export type RobotFaceMood =
  | "calm"
  | "focused"
  | "waiting"
  | "speaking"
  | "capturing"
  | "scanning"
  | "charging";

export type KioskMode =
  | "IDLE"
  | "VOICE_INTERACTION"
  | "GUIDING"
  | "BUSY_ON_MISSION";

export interface ExternalRobotActivity {
  jobId: string;
  status: string;
  stepName: string | null;
  stepType: string | null;
  lastMessage: string | null;
  updatedAt: number;
}

export interface RobotUIState {
  mode: KioskMode;
  mood: RobotFaceMood;
  title: string;
  subtitle: string;
  isSpeechBubble: boolean;
  badgeLabel: string;
}

type StepUIConfig = {
  mood: RobotFaceMood;
  title: string;
  defaultSubtitle: string;
  badgeLabel: string;
};

const STEP_UI_MAP: Record<string, StepUIConfig> = {
  MOVE: {
    mood: "focused",
    title: "Mình đang di chuyển...",
    defaultSubtitle: "Đang đi tới vị trí được giao",
    badgeLabel: "Đang di chuyển",
  },
  WAIT: {
    mood: "waiting",
    title: "Mình đang chờ tại điểm...",
    defaultSubtitle: "Tạm dừng theo lịch trình",
    badgeLabel: "Đang chờ",
  },
  NOTIFY: {
    mood: "speaking",
    title: "LibBot thông báo",
    defaultSubtitle: "Đang phát thông báo",
    badgeLabel: "Đang thông báo",
  },
  CAPTURE_IMAGE: {
    mood: "capturing",
    title: "Mình đang chụp ảnh...",
    defaultSubtitle: "Đang ghi nhận hình ảnh tại điểm",
    badgeLabel: "Chụp ảnh",
  },
  SCAN: {
    mood: "scanning",
    title: "Đang kiểm kê kệ sách...",
    defaultSubtitle: "Đang quét mã sách trên kệ",
    badgeLabel: "Đang quét kệ",
  },
  PROCESS_DATA: {
    mood: "focused",
    title: "Đang xử lý dữ liệu...",
    defaultSubtitle: "Đang đồng bộ thông tin với hệ thống",
    badgeLabel: "Xử lý dữ liệu",
  },
  EVALUATE: {
    mood: "focused",
    title: "Đang kiểm tra điều kiện...",
    defaultSubtitle: "Đang xác định bước tiếp theo",
    badgeLabel: "Đánh giá",
  },
  OPEN_CAMERA: {
    mood: "capturing",
    title: "Đang mở camera...",
    defaultSubtitle: "Chuẩn bị ghi nhận hình ảnh",
    badgeLabel: "Mở camera",
  },
  DISPLAY: {
    mood: "charging",
    title: "Đang về trạm sạc",
    defaultSubtitle: "Vui lòng nhường đường cho robot",
    badgeLabel: "Trạm sạc",
  },
  END: {
    mood: "calm",
    title: "Sắp hoàn thành nhiệm vụ",
    defaultSubtitle: "Đang hoàn tất bước cuối",
    badgeLabel: "Hoàn tất",
  },
};

export const DEFAULT_IDLE_ROBOT_UI: RobotUIState = {
  mode: "IDLE",
  mood: "calm",
  title: "Xin chào! Tôi là robot thư viện",
  subtitle: "Tôi có thể giúp bạn tìm sách hoặc dẫn đường trong thư viện",
  isSpeechBubble: false,
  badgeLabel: "Sẵn sàng",
};

export function mapStepToRobotUI(
  activity: ExternalRobotActivity | null,
): RobotUIState {
  if (!activity) {
    return DEFAULT_IDLE_ROBOT_UI;
  }

  const normalizedType = (activity.stepType ?? "").trim().toUpperCase();
  const config = STEP_UI_MAP[normalizedType];

  if (normalizedType === "NOTIFY") {
    return {
      mode: "BUSY_ON_MISSION",
      mood: "speaking",
      title: config.title,
      subtitle: activity.lastMessage || activity.stepName || config.defaultSubtitle,
      isSpeechBubble: Boolean(activity.lastMessage),
      badgeLabel: config.badgeLabel,
    };
  }

  if (
    !normalizedType &&
    (activity.status === "ACCEPTED" || activity.status === "QUEUED" || activity.status === "CREATING")
  ) {
    return {
      mode: "BUSY_ON_MISSION",
      mood: "focused",
      title: "Mình đang chuẩn bị nhiệm vụ...",
      subtitle: activity.stepName || "Đang khởi tạo và đồng bộ với robot",
      isSpeechBubble: false,
      badgeLabel: "Chuẩn bị",
    };
  }

  return {
    mode: "BUSY_ON_MISSION",
    mood: config?.mood ?? "focused",
    title: config?.title ?? "Mình đang thực hiện nhiệm vụ...",
    subtitle: activity.stepName || config?.defaultSubtitle || "Đang xử lý",
    isSpeechBubble: false,
    badgeLabel: config?.badgeLabel ?? "Đang làm nhiệm vụ",
  };
}

# Kế hoạch Quét sạch & Chuẩn hóa `Libbot_Mobile` (`P1 → P7`)

> **Mục tiêu**: Loại bỏ toàn bộ code cũ, `if/else` đoán contract, fallback chắp vá, API/SignalR trùng lặp và unit test lỗi thời trong `Libbot_Mobile`, đảm bảo **100% đồng bộ 1-1** với kiến trúc chuẩn tại [libbot_architecture_review.md](file:///Users/mac/Projects/captones/Libbot_BE/docs/libbot_architecture_review.md) và [mobile_adaptation_plan.md](file:///Users/mac/Projects/captones/Libbot_BE/docs/mobile_adaptation_plan.md).

## Nguyên tắc thực thi từng Phase
1. **Mỗi lần chỉ làm trọn vẹn 1 Phase nhỏ (`P1` → `P7`)** để tránh sót file hoặc bị context cũ chi phối.
2. **Không giữ `if/else` đoán contract**: BE trả đúng schema chuẩn nào thì Mobile parse đúng schema đó; lỗi là lỗi, không fallback âm thầm sang endpoint/field cũ.
3. **Xóa thẳng tay**: API cũ (`/robot-runtimes`, `/arm`, `/book-guidance/start`, `/facility-guidance/start`, `/executions`, `occupancy-grid-v1`), UI demo không dùng, và unit test gắn với contract cũ.
4. **Cập nhật bảng tiến độ** bên dưới và chạy `npx tsc --noEmit && npx vitest run` sau **mỗi Phase**.

---

## Bảng theo dõi tiến độ

| Phase | Phạm vi | Trạng thái | Ghi chú |
| :--- | :--- | :--- | :--- |
| **P1** | `src/platform/`, `src/services/`, `src/features/settings/` | **Hoàn thành** | Đã xóa `platform/http` & `services/realtime` trùng lặp, chặn SignalR reconnect khi chưa pair |
| **P2** | `src/features/guidance/` | **Hoàn thành** | Đã xóa `bookGuidance.api.ts`, demo UI/tests, `useGuidanceJob`, sửa prefetch Voice modal sang `mobileApi.getContext()` |
| **P3** | `src/features/books/` | **Hoàn thành** | Đã xóa `/book-guidance/search`, đổi `catalog.*` → `books.*`/`book.*`, dùng `mobileApi.getBooks` |
| **P4** | `src/features/facilities/` | **Hoàn thành** | Đã xóa `/facility-guidance/search|start|executions`, dùng `mobileApi.getFacilities` & `JobController` |
| **P5** | `src/features/idle/` & `modules/voice-audio/` | **Hoàn thành** | Đã đổi `useKioskVoiceCoordinator` → `useMobileVoiceCoordinator`, bỏ `activeVoiceKioskId` fallback |
| **P6** | `app/(mobile)/`, `src/core/`, `src/testing/` | **Hoàn thành** | Đã xóa `mockGuidanceRepository`, `useCreateGuidanceJob`, `GuidanceRepository` cũ, đổi `resetKioskSession` → `resetMobileSession` |
| **P7** | Quét tổng thể & Kiểm thử E2E trên Emulator + VM | **Hoàn thành (Code & Test)** | Grep 0 dư âm API cũ, `tsc` 0 lỗi, `vitest` 36/36 suites (260/260 tests); sẵn sàng E2E |

---

## P1 — Dọn tầng HTTP, Auth, SignalR & Settings

### Phạm vi file
- `src/platform/http/axiosClient.ts` vs `src/services/api/client.ts`
- `src/services/realtime/signalR.ts` vs `src/platform/realtime/signalRClient.ts`
- `src/services/auth/mobileAuthService.ts`
- `src/features/settings/services/connectionTestService.ts`
- `src/features/settings/services/settingsSyncService.ts`
- `src/features/settings/types/settings.types.ts` & `src/features/settings/__tests__/*`

### Việc cần quét & xử lý
1. Kiểm tra `src/platform/http/axiosClient.ts` và `src/services/realtime/signalR.ts`: nếu là bản cũ trùng lặp với `client.ts` / `signalRClient.ts` thì xóa và chuyển toàn bộ import về 1 nguồn duy nhất (`@/services/api/client`, `@/platform/realtime/signalRClient`).
2. Trong `connectionTestService.ts`: bỏ mọi test gọi endpoint cũ (`/robot-runtimes`, `/health` cũ nếu sai); chỉ test đúng kết nối BE (`/api/mobile/context` khi đã pair hoặc `/health`) và Voice WS.
3. Trong `settingsSyncService.ts`: chỉ reconnect SignalR khi `pairingStatus === "paired"` (tránh log lỗi 401 `/robotHub/negotiate` lúc app mới mở khi chưa pair).
4. Trong `settings.types.ts`: xóa `voiceKioskId` thừa nếu Voice đã lấy `deviceId` + `robotId` từ `mobileAuthService`.
5. Cập nhật/xóa các test trong `src/features/settings/__tests__/` và `src/services/realtime/__tests__/signalR.test.ts` nếu đang test module cũ.

### Điều kiện Done P1
- Không còn 2 HTTP client hoặc 2 SignalR client song song.
- Mở app khi chưa pair không phát sinh lỗi 401 `/robotHub/negotiate`.
- `npx tsc --noEmit` & `npx vitest run` pass.

---

## P2 — Dọn `features/guidance/` (Xóa hoàn toàn Runtime / Arm / Execution / Demo cũ)

### Phạm vi file
- `src/features/guidance/api/bookGuidance.api.ts` & `__tests__/bookGuidance.api.test.ts`
- `src/features/guidance/hooks/` (`useGuidanceJob.ts`, `useGuidanceExecutionTracking.ts`, `useRobotRuntimeTelemetry.ts`, `useRobotMapOverlays.ts`, `useGlobalRobotActivity.ts`)
- `src/features/guidance/domain/` (`robotActivityMapper.ts`, `guidanceJob.ts`, ...)
- `src/features/guidance/components/` (`GuidanceDemoSwitcher*`, `LibraryMap2D.tsx`)
- `src/features/guidance/utils/libraryMapCoordinates.ts`
- `src/features/guidance/__tests__/*`

### Việc cần quét & xử lý
1. Trong `bookGuidance.api.ts`: **xóa hoàn toàn** `getRuntimes`, `getRuntime`, `arm`, `disarm`, `start`, `getExecution`, `getMapById` (`occupancy-grid-v1`), `getLatestMap` và các DTO `RobotRuntime`, `RuntimeArmLease`, `BookGuidanceStartResponse`, `BookGuidanceExecution`. Chỉ giữ `submitFeedback` (hoặc chuyển sang `feedback.api.ts`) và type `NavigationEndpoint` nếu còn dùng.
2. Kiểm tra `useGuidanceJob.ts` và `GuidanceDemoSwitcher*`: nếu không còn screen nào dùng (đã chuyển sang `useGuidanceExecutionTracking` + `JobController`), xóa luôn file + test `guidanceDemoViewModel.test.ts` / `guidanceJob.test.ts` lỗi thời.
3. Trong `useGuidanceExecutionTracking.ts` & `useGlobalRobotActivity.ts`: rà kỹ các nhánh `if/else` đoán `status` viết thường (`"completed"`, `"running"`, `"succeeded"`...) hoặc đọc field cũ (`currentStep` kiểu number vs string, `runtimeId`, `execution_mode`); chỉ giữ đúng enum chuẩn viết hoa của `JobController` (`PENDING`, `RUNNING`, `CANCEL_REQUESTED`, `COMPLETED`, `FAILED`, `CANCELLED`, `STEP_STARTED`, `STEP_COMPLETED`, `STEP_FAILED`).
4. Trong `LibraryMap2D.tsx` & `libraryMapCoordinates.ts`: kiểm tra nhánh `cells` / `obstacles` cũ — giữ gọn theo `MapResponse` + `/maps/{id}/preview` PNG và tọa độ chuẩn.

### Điều kiện Done P2
- Grep `getRuntimes|armLeaseId|occupancy-grid-v1|/book-guidance/start|/executions` trong `src/features/guidance` ra **0 kết quả**.
- `npx tsc --noEmit` & `npx vitest run` pass.

---

## P3 — Dọn `features/books/` (Loại bỏ dư âm `catalog` & API tìm kiếm cũ)

### Phạm vi file
- `src/features/books/api/` (`catalog.api.ts`, `catalog.dto.ts`, `catalog.mapper.ts`, `__tests__/catalogApi.test.ts`, `__tests__/catalogMapper.test.ts`)
- `src/features/books/hooks/` (`useBookSearch.ts`, `useBookDetail.ts`, `useCategories.ts`)
- `src/features/books/screens/` (`BookSearchScreen.tsx`, `BookDetailScreen.tsx`)
- `src/features/books/types/catalog.types.ts`
- `src/features/books/components/` (`CatalogCategoryBar.tsx`, `CatalogFilterModal.tsx`, `CatalogSearchBar.tsx`)
- `src/features/books/__tests__/*`

### Việc cần quét & xử lý
1. Xóa `catalogApi.searchBooks` (`/book-guidance/search`) và `HttpCatalogRepository.search` / `searchPage` cũ; chuyển thành `books.api.ts` gọn nhẹ chỉ gồm:
   - `mobileApi.getBooks` (danh sách & tìm kiếm sách)
   - `GET /api/books/categories` (lấy `BookCategory`)
   - `GET /api/book-guidance/books/{bookId}` (chi tiết sách + bản sách + vị trí kệ)
2. Đổi tên `catalog.types.ts` → `book.types.ts`, `CatalogCategoryBar` → `BookCategoryBar`, `CatalogFilterModal` → `BookFilterModal`, `CatalogSearchBar` → `BookSearchBar`.
3. Kiểm tra `BookSearchScreen.tsx` & `BookDetailScreen.tsx`: bỏ các nhánh `if/else` đoán `actions` cũ, chỉ dùng `canGuide` & `guidanceStatus` chuẩn từ BE (`CAN_GUIDE`, `DIFFERENT_FLOOR`, `SHELF_NOT_MAPPED`, `OUT_OF_STOCK`, `ROBOT_UNAVAILABLE`).
4. Xóa/viết lại `catalogApi.test.ts`, `catalogSearch.test.ts` theo `books.api.ts` & `mobileApi.getBooks`.

### Điều kiện Done P3
- Không còn call tới `/book-guidance/search` hay file tên `catalog.*` trong `src/features/books/`.
- `npx tsc --noEmit` & `npx vitest run` pass.

---

## P4 — Dọn `features/facilities/` (Loại bỏ `/facility-guidance/search|start|executions`)

### Phạm vi file
- `src/features/facilities/api/facilityGuidance.api.ts` & `__tests__/facilityGuidance.api.test.ts`
- `src/features/facilities/screens/` (`FacilitySearchScreen.tsx`, `FacilityDetailScreen.tsx`, `FacilityGuidanceScreen.tsx`)
- `src/features/facilities/hooks/` (`useFacilities.ts`, `useFacility.ts`)
- `src/features/facilities/types/facility.types.ts`

### Việc cần quét & xử lý
1. Kiểm tra `FacilityGuidanceScreen.tsx` và `app/(mobile)/facilities/[facilityId]/guidance.tsx`: xem nó còn gọi `facilityGuidanceApi.start` (`/facility-guidance/start`) và `/executions` không! Nếu còn, **thay thế hoàn toàn** bằng luồng `GuidanceScreen` + `JobController` (`SEARCH_AND_GUIDE_TO_FACILITY`) hoặc xóa màn hình trùng lặp để cả Sách và Địa điểm dùng chung 1 luồng `JobController` duy nhất.
2. Trong `facilityGuidance.api.ts`: xóa `search`, `searchPage`, `start`, `getExecution`, `submitEvent`, `complete`, `HttpFacilitiesRepository`; chỉ giữ `getById` (`GET /api/facility-guidance/facilities/{id}`) cho màn chi tiết địa điểm.
3. Trong `FacilitySearchScreen.tsx`: hiển thị rõ badge `isCurrentFloor` (*Trên tầng này* / *Tầng khác*) và `guidanceStatus` theo response chuẩn của `/api/mobile/facilities`.
4. Cập nhật `facilityGuidance.api.test.ts` bỏ test `/facility-guidance/search|start|executions`.

### Điều kiện Done P4
- Grep `/facility-guidance/search|/facility-guidance/start|/facility-guidance/executions` toàn repo ra **0 kết quả**.
- `npx tsc --noEmit` & `npx vitest run` pass.

---

## P5 — Dọn `features/idle/` & `modules/voice-audio/`

### Phạm vi file
- `src/features/idle/hooks/useKioskVoiceCoordinator.ts` & `__tests__/useKioskVoiceCoordinator.test.ts`
- `src/features/idle/hooks/useVoiceAgentSession.ts`
- `src/features/idle/utils/voiceToolResult.ts`
- `src/features/idle/components/VoiceListeningModal.tsx`
- `modules/voice-audio/android/src/main/java/com/libot/voiceaudio/VoiceAudioModule.kt` & `modules/voice-audio/src/index.ts`

### Việc cần quét & xử lý
1. Đổi tên `useKioskVoiceCoordinator` → `useMobileVoiceCoordinator`, xóa tên biến/comment `kiosk`.
2. Trong `useVoiceAgentSession.ts` & `VoiceAudioModule.kt`:
   - Bỏ fallback `guidanceKind` / `execution_mode` / `runtimeId` cũ; chỉ đọc đúng contract mới từ `voice-agent` (`workflowCode`, `robotId`, `jobId`, `startStatus`, `destinationId`, `destinationName`).
   - Bỏ fallback `activeVoiceKioskId` cũ trong `connect()`, chỉ dùng `deviceId` & `robotId` từ `mobileAuthService.getStoredDevice()`.
3. Cập nhật `VoiceToolResult` & unit test tương ứng (`voiceToolResult.test.ts`, `voiceListeningModal.test.ts`).

### Điều kiện Done P5
- `npx tsc --noEmit` & `npx vitest run` pass.

---

## P6 — Dọn `app/(mobile)/`, `src/core/` & `src/testing/`

### Phạm vi file
- `app/(mobile)/**`
- `src/core/composition/repositories.ts`, `src/core/state/mobileStore.ts`, `src/core/state/queryKeys.ts`
- `src/testing/fakes/*`, `src/testing/fixtures/*`, `src/testing/__tests__/*`

### Việc cần quét & xử lý
1. Kiểm tra `src/core/composition/repositories.ts` và `queryKeys.ts`: xóa repository cũ không còn dùng (`CatalogRepository`, `FacilitiesRepository` nếu đã gọi thẳng `mobileApi` + `booksApi`/`facilityApi`); đổi key `catalog` → `books`.
2. Trong `mobileStore.ts`: đổi `resetKioskSession` → `resetMobileSession` và prefix `kiosk-...` → `mobile-...`.
3. Kiểm tra `src/testing/fakes/` & `src/testing/fixtures/`: xóa mock/fixture theo contract cũ (`mockCatalogRepository`, `mockFacilitiesRepository`, `mockGuidanceRepository` nếu chứa `execution_mode`/`armLeaseId`), giữ lại đúng các fake/fixture khớp với contract mới.

### Điều kiện Done P6
- `src/testing/` không còn fixture/mock mang trường cũ (`armLeaseId`, `execution_mode`, `runtimeId`).
- `npx tsc --noEmit` & `npx vitest run` pass.

---

## P7 — Quét tổng thể & Kiểm thử E2E

### Việc cần làm
1. Chạy `grep` toàn bộ `Libbot_Mobile/src` và `Libbot_Mobile/app` kiểm tra các từ khóa cấm:
   - `robot-runtimes`, `armLeaseId`, `execution_mode`, `runtimeId`, `occupancy-grid-v1`, `/book-guidance/start`, `/book-guidance/search`, `/facility-guidance/start`, `/facility-guidance/search`, `/executions`, `kiosk`.
2. Chạy `npx tsc --noEmit` và `npx vitest run` (100% pass, không skip).
3. Kiểm thử E2E trên Android Emulator + VM `103.72.96.219`:
   - Mở app chưa ghép nối → vào `/pairing` → nhập mã 6 số từ Web Admin → Web Admin tự chuyển **"Đã kết nối"**.
   - Tìm sách có dấu & không dấu, lọc danh mục, kiểm tra ISBN, mở chi tiết sách & bản đồ 2D.
   - Tìm địa điểm (*Trên tầng này* / *Tất cả các tầng*), mở chi tiết & bản đồ 2D, bấm dẫn đường với `sim_robot.py` tới hoàn thành & đánh giá.
   - Bấm **Ngắt kết nối** trên Web Admin → Mobile tự thoát về `/pairing`.

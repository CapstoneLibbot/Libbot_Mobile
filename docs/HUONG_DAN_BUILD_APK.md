# Hướng Dẫn Chi Tiết Build File APK Android Cho LiBot Mobile

Tài liệu này hướng dẫn cách đóng gói ứng dụng **LiBot Mobile** thành file cài đặt độc lập **APK (Android Application Package)** để cài đặt trực tiếp lên điện thoại hoặc máy tính bảng Android thực tế mà không cần chạy máy chủ dev (Expo Go / Metro Bundler).

---

## ⚡ 1. Tóm tắt nhanh (Quick Start)

Khi bạn đã code xong tính năng và muốn build ngay 1 file APK trên máy Mac:

```bash
# 1. Kiểm tra mã nguồn (Typecheck, Lint, Tests)
npm run validate

# 2. Chạy lệnh build APK trực tiếp trên máy Mac (đã cấu hình sẵn biến môi trường)
npm run build:apk:local
```

Sau khi build xong (~8 - 12 phút), file APK sẽ xuất hiện ngay tại thư mục gốc dự án:
👉 `build-<timestamp>.apk` (Dung lượng khoảng **~97 MB**).

---

## 📋 2. Các bước chuẩn bị trước khi build (Pre-flight Checklist)

Trước khi bấm build, hãy luôn kiểm tra 4 điểm cốt lõi sau để tránh build xong app bị lỗi:

### A. Cấu hình địa chỉ Backend (`.env`)
File APK chạy độc lập trên điện thoại, do đó **tuyệt đối không dùng `localhost` hay `127.0.0.1`** vì điện thoại sẽ hiểu là localhost của chính nó:
1. Mở Terminal trên máy tính, gõ `ifconfig | grep "inet "` để lấy địa chỉ IP LAN của máy Mac (ví dụ: `192.168.1.50`).
2. Mở file `.env` và cập nhật:
   ```env
   EXPO_PUBLIC_API_BASE_URL=http://192.168.1.50:5205/api
   EXPO_PUBLIC_SIGNALR_URL=http://192.168.1.50:5205/robotHub
   EXPO_PUBLIC_MAP_PROVIDER=google
   EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=AIzaSy...
   EXPO_PUBLIC_VOICE_WS_URL=ws://192.168.1.50:8000/ws/voice
   EXPO_PUBLIC_VOICE_KIOSK_ID=libot-kiosk-01
   ```
> ⚠️ **Lưu ý:** Điện thoại Android và máy Mac chạy backend phải kết nối **chung một mạng Wi-Fi**.

Với voice, dịch vụ **FastAPI Voice Agent** cũng phải đang chạy và URL WebSocket phải dùng IP LAN của
máy chạy Docker. Không dùng `localhost`. Hướng dẫn đầy đủ để dựng Backend,
SQL Server và Voice Agent nằm tại [Team setup và voice](TEAM_SETUP_VOICE.md).

### B. Kiểm tra cấu hình Google Maps
Trong [app.config.ts](file:///Users/mac/Projects/captones/Libbot_Mobile/app.config.ts), mục `android.config.googleMaps.apiKey` phải có giá trị API Key hợp lệ (hoặc ít nhất một chuỗi placeholder không rỗng) để thư viện native `react-native-maps` không gây crash ứng dụng khi khởi động.

### C. Quy tắc cấu trúc thư mục Expo Router
- Tuyệt đối **không** tạo thư mục có tên `src/app/`.
- Mọi mã nguồn nền tảng (stores, providers, configs, query keys) phải nằm trong [`src/core/`](file:///Users/mac/Projects/captones/Libbot_Mobile/src/core/).
- Chỉ có thư mục [`app/`](file:///Users/mac/Projects/captones/Libbot_Mobile/app/) ở thư mục gốc được dùng làm route tree cho Expo Router.

### D. Kiểm tra chất lượng mã nguồn
Chạy lệnh kiểm tra toàn diện trước khi build:
```bash
npm run validate
```
Lệnh này sẽ tự động chạy:
- `npm run typecheck` (Kiểm tra kiểu dữ liệu TypeScript)
- `npm run lint` (Kiểm tra quy chuẩn code ESLint)
- `npm test` (Chạy 126 unit tests)
- `npx expo-doctor` (Chẩn đoán tương thích gói thư viện)

---

## 🛠️ 3. Phương pháp build

### Cách 1: Build Local trên máy Mac (Khuyên dùng - Nhanh & Miễn phí)
Máy Mac của bạn đã được cài đặt đầy đủ môi trường Android SDK và OpenJDK 21.

Chỉ cần chạy lệnh:
```bash
npx expo prebuild --platform android # chỉ cần nếu clone mới chưa có android/
npm run build:apk:local




## 📱 4. Cách cài đặt file APK lên điện thoại / máy tính bảng Android

### Cách 1: Cài siêu tốc qua cáp USB (Dành cho Developer)
1. Trên điện thoại Android: Vào **Cài đặt** -> **Tùy chọn cho nhà phát triển (Developer Options)** -> Bật **Gỡ lỗi qua USB (USB Debugging)**.
2. Cắm cáp kết nối điện thoại với máy Mac.
3. Mở Terminal và kiểm tra thiết bị:
   ```bash
   adb devices
   # Nếu máy hiện danh sách thiết bị kèm chữ "device" là đã kết nối thành công.
   ```
4. Cài đặt file APK trực tiếp vào máy:
   ```bash
   adb install -r <tên-file-build>.apk
   # Ví dụ:
   adb install -r build-1790960351994.apk
   ```

---

### Cách 2: Cài thủ công trên điện thoại
1. Gửi file APK sang điện thoại qua một trong các cách:
   - Tải lên Google Drive rồi mở trên điện thoại tải về.
   - Gửi qua Zalo, Telegram (gửi dưới dạng File tài liệu).
   - Hoặc chép trực tiếp vào bộ nhớ máy qua cáp sạc.
2. Trên điện thoại, mở ứng dụng **Quản lý file (Files)** -> Tìm đến file APK vừa nhận -> Nhấn vào file để cài đặt.
3. Khi Android hiển thị cảnh báo bảo mật:
   - Chọn **Cài đặt (Install)**.
   - Nếu máy hỏi *“Cho phép cài đặt ứng dụng từ nguồn này”*, gạt nút **Cho phép (Allow)**.

---





adb -s emulator-5554 uninstall com.yourorg.libot
npm run android


voice-agent

cd Libbot_Mobile/docker/voice-agent
docker compose --env-file .env -f docker-compose.yaml up -d --build


adb reverse tcp:8081 tcp:8081
npx expo start --dev-client --localhost

killall node 2>/dev/null || true


python3 scripts/mock_robot.py --step
# Kiến trúc FastAPI Voice Agent (DeepSeek + MCP Client) cho LiBot

Tài liệu này mô tả kiến trúc thay thế hoàn toàn **Xiaozhi server** bằng một dịch vụ **FastAPI Voice Agent** gọn nhẹ chạy trong Docker, kết nối **DeepSeek API** và **Libbot_BE MCP Server**.

---

## 1. Tổng quan kiến trúc

```text
Android Kiosk (modules/voice-audio)
  ├─ STT: Android SpeechRecognizer (vi-VN) ── final text ──┐
  ├─ TTS: Android TextToSpeech (vi-VN)   ◀─ sentence text ──┤ WebSocket (:8000/ws/voice)
  └─ Wake Word: Vosk offline ("Hey LiBot")                  ▼
                                                FastAPI Voice Agent (Docker)
                                                  ├─ DeepSeek API (deepseek-chat, stream=True)
                                                  └─ MCP Client (Bearer Token)
                                                        ▼
                                              Libbot_BE /mcp/voice-tools
                                                        ▼
                                                    SQL Server
```

### Nguyên tắc cốt lõi
* **Mobile giữ nguyên STT & TTS cục bộ:** Android tự nhận diện tiếng Việt (`SpeechRecognizer`) và tự đọc phản hồi (`TextToSpeech`). Không truyền audio thô qua mạng (0 byte binary uplink/downlink).
* **Tách sạch khỏi tên gọi Xiaozhi cũ:** Toàn bộ module native (`modules/voice-audio`), hook (`useVoiceAgentSession`), provider (`VoiceWarmConnection`), biến môi trường (`EXPO_PUBLIC_VOICE_WS_URL`) và endpoint WebSocket (`/ws/voice`) được chuẩn hóa theo tên **Voice Agent**.
* **Half-duplex an toàn:** `listening -> thinking -> speaking -> listening`. Mic chỉ mở lại sau khi Android đọc xong câu trả lời (`tts` `state: "stop"`).
* **Cách ly phiên giữa các độc giả:** Mỗi kết nối WebSocket là một session độc lập (conversation history riêng trong RAM). Khi độc giả đóng modal hoặc im lặng quá thời gian chờ, app gọi `abort` + đóng socket, sau đó mở sẵn một warm socket mới cho người tiếp theo.

---

## 2. Giao thức WebSocket (Contract chuẩn)

* **Endpoint:** `ws://<LAN_IP>:8000/ws/voice`
* **Headers từ Mobile:**
  * `device-id`: mã kiosk (vd: `libot-kiosk-01`)
  * `client-id`: `libot-mobile`

### A. Message từ Mobile $\rightarrow$ FastAPI

| `type` | Payload mẫu | Ý nghĩa |
| --- | --- | --- |
| `hello` | `{"type":"hello","version":1,"transport":"websocket","audio_params":{"format":"opus","sample_rate":16000,"channels":1,"frame_duration":60},"features":{"aec":false}}` | Handshake mở kết nối (có thể là warm connection chưa mở mic). |
| `listen` | `{"type":"listen","state":"detect","text":"tìm sách lập trình python"}` | Kết quả STT final của một lượt nói từ độc giả. |
| `abort` | `{"type":"abort"}` | Độc giả đóng modal hoặc ngắt lời $\rightarrow$ Server phải hủy ngay tác vụ DeepSeek/MCP đang chạy cho session này. |

### B. Message từ FastAPI $\rightarrow$ Mobile

| `type` | Payload mẫu | Hành vi trên Mobile |
| --- | --- | --- |
| `hello` | `{"type":"hello","transport":"websocket","session_id":"..."}` | Xác nhận handshake thành công; Mobile emit `connected` và bắt đầu mở mic (nếu modal đang mở). |
| `tool_result` | `{"type":"tool_result","tool":"search_books","query":"python","totalMatches":3,"books":[{"bookId":"...","title":"...","author":"...","canGuide":true}]}` | Hiển thị thẻ kết quả sách/khu vực ngay trên UI nhật ký hội thoại. Hỗ trợ `tool`: `"search_books"` hoặc `"search_locations"`. |
| `guidance_started` | `{"type":"guidance_started","jobId":"...","executionId":"...","guidanceKind":"BOOK_GUIDANCE","startStatus":"ACCEPTED","destinationId":"...","destinationName":"...","execution_mode":"..."}` | Kích hoạt điều hướng sang màn hình dẫn đường khi robot nhận lệnh từ MCP. `guidanceKind`: `"BOOK_GUIDANCE" \| "LOCATION_GUIDANCE"`, `startStatus`: `"ACCEPTED" \| "FAILED"`. |
| `tts` | `{"type":"tts","state":"sentence_start","text":"Tôi tìm thấy 3 cuốn sách về Python."}` | Đẩy từng câu đã hoàn chỉnh xuống Android `TextToSpeech` đọc ngay lập tức (không cần đợi cả đoạn). |
| `tts` (stop) | `{"type":"tts","state":"stop"}` | Báo kết thúc lượt nói. Khi Android đọc hết hàng đợi, mic tự động mở lại cho câu hỏi tiếp theo. |
| `error` | `{"type":"error","message":"Không thể kết nối máy chủ AI."}` | Hiển thị thông báo lỗi thân thiện trên modal. |

---

## 3. Thiết kế chi tiết FastAPI Voice Agent (`docker/voice-agent/`)

### Cấu trúc thư mục dự kiến

```text
docker/voice-agent/
├── Dockerfile
├── docker-compose.yaml
├── .env.example
├── requirements.txt
└── app/
    ├── main.py          # FastAPI app, /health endpoint, WebSocket /ws/voice
    ├── config.py        # Load env (DEEPSEEK_API_KEY, DEEPSEEK_MODEL, LIBBOT_BE_MCP_URL, LIBBOT_VOICE_TOOLS_TOKEN)
    ├── protocol.py      # Pydantic/dataclass builders & parsers cho các message WebSocket
    ├── mcp_client.py    # Kết nối MCP Server của Libbot_BE (Bearer Auth), list_tools & call_tool
    ├── stream_chunker.py# Tách token stream thành từng câu hoàn chỉnh (. ? ! \n) để gửi TTS tức thì
    └── agent.py         # Điều phối DeepSeek (deepseek-chat, stream=True, tool calling) + lịch sử hội thoại
```

### Luồng xử lý 1 lượt hội thoại (`listen/detect`)
1. Nhận `listen` (`state == "detect"`), lấy `text`. Nếu đang có task xử lý cũ trong session, hủy task cũ trước.
2. Thêm `{"role": "user", "content": text}` vào lịch sử hội thoại của session.
3. Gọi **DeepSeek API** (`model="deepseek-chat"`, `stream=True`, `tools=<danh sách MCP tools>`).
4. Nếu DeepSeek yêu cầu **Tool Call**:
   * Thực thi qua `mcp_client.call_tool(name, args)`.
   * Nếu tool là `search_books` hoặc `search_locations`: lập tức gửi message `tool_result` xuống WebSocket để UI render card trước khi đọc.
   * Nếu tool là `start_book_guidance` hoặc `start_location_guidance`: gửi `guidance_started` xuống WebSocket.
   * Đưa kết quả tool vào context và gọi tiếp DeepSeek để sinh câu trả lời tự nhiên bằng tiếng Việt (giới hạn ngắn gọn, tối đa 3 kết quả).
5. Khi DeepSeek stream text:
   * `SentenceChunker` gom token và **emit ngay** `{"type":"tts","state":"sentence_start","text":sentence}` mỗi khi gặp dấu kết câu (`.`, `?`, `!`, `\n`).
   * Kết thúc stream $\rightarrow$ gửi phần text còn lại (nếu có) và gửi `{"type":"tts","state":"stop"}`.
6. Nếu nhận `abort` hoặc WebSocket đóng giữa chừng: hủy `asyncio.Task` ngay lập tức để dừng stream DeepSeek và không gửi dữ liệu thừa.

---

## 4. Phạm vi MCP Tools (v1)

| Tool | Input | Kết quả |
| --- | --- | --- |
| `search_books` | `query` | Tối đa 3 sách (`bookId`, `title`, `author`, `canGuide`, `totalMatches`) |
| `start_book_guidance` | `bookId`, `query?` | Bắt đầu job dẫn đường cho sách người dùng đã xác nhận |
| `search_locations` | `query` | Tối đa 3 Endpoint (`endpointId`, `name`, `canGuide`, `totalMatches`) |
| `start_location_guidance` | `endpointId`, `query?` | Bắt đầu job dẫn đường tới Endpoint người dùng đã xác nhận |

*Prompt hệ thống bắt buộc:* Chỉ trả lời dựa trên dữ liệu tool trả về, đọc tối đa 3 kết quả, nói rõ "không tìm thấy" nếu không có kết quả, không bịa thông tin.

---

## 5. Bảo mật & Vận hành

* **Secrets chỉ nằm trên server:** `DEEPSEEK_API_KEY` và `LIBBOT_VOICE_TOOLS_TOKEN` chỉ nằm trong `docker/voice-agent/.env` (đã gitignore). Tuyệt đối không đưa vào `EXPO_PUBLIC_*` hoặc APK.
* **Mạng LAN:** Container expose cổng `8000` (`0.0.0.0:8000`). Khi `Libbot_BE` chạy trên cùng máy Mac với Docker Desktop, dùng `http://host.docker.internal:5205/mcp/voice-tools`.
* **Healthcheck:** Endpoint `GET /health` trả về trạng thái service và kết nối MCP để dễ kiểm tra khi triển khai.

---

## 6. Tiêu chí nghiệm thu khi phát triển

1. **Docker:** `docker compose up -d --build` khởi động nhanh, image nhẹ, `GET /health` trả `200 OK`.
2. **MCP:** `mcp_client` gọi được `search_books` / `search_locations` kèm Bearer token; thiếu token backend trả `401`.
3. **Streaming Latency:** Câu đầu tiên (`sentence_start`) được đẩy xuống Mobile ngay khi DeepSeek hoàn thành câu đầu, không đợi hết toàn bộ phản hồi.
4. **Abort & Isolation:** Đóng modal giữa lúc AI đang trả lời $\rightarrow$ server hủy task ngay; mở lại modal $\rightarrow$ session mới sạch sẽ, không dính ngữ cảnh người trước.
5. **E2E Mobile:** App Android (`modules/voice-audio`) kết nối thành công qua `EXPO_PUBLIC_VOICE_WS_URL`, hiển thị card sách/khu vực và chuyển sang dẫn đường mượt mà.

---

## 7. Chuẩn hóa đặt tên bên phía Mobile (`Libbot_Mobile`)

Để đồng bộ hoàn toàn với FastAPI Voice Agent, toàn bộ các thành phần mang tên `xiaozhi` cũ trên Mobile được chuẩn hóa như sau:

| Thành phần | Tên cũ | Tên chuẩn mới |
| --- | --- | --- |
| Biến môi trường | `EXPO_PUBLIC_XIAOZHI_WS_URL` | `EXPO_PUBLIC_VOICE_WS_URL` |
| WebSocket path | `/xiaozhi/v1/` | `/ws/voice` |
| Settings field | `xiaozhiWsUrl` | `voiceWsUrl` |
| Warm connection | `XiaozhiWarmConnection.tsx` | `VoiceWarmConnection.tsx` |
| Voice session hook | `useXiaozhiVoiceSession.ts` | `useVoiceAgentSession.ts` |
| Native Android module | `modules/xiaozhi-audio` (`XiaozhiAudioModule.kt`) | `modules/voice-audio` (`VoiceAudioModule.kt`) |

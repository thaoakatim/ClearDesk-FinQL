# Hướng dẫn chạy Local — ClearDesk FinQL

## 1. Yêu cầu trước khi chạy

- **Node.js `>= 22.0.0`** (theo `engines.node` trong `package.json`).
- Cài đặt dependencies (bỏ qua nếu đã có `node_modules/`):
  ```bash
  npm install
  ```
- Chuẩn bị file `.env` ở thư mục gốc nếu chưa có:
  ```bash
  cp .env.example .env
  ```
- **Không cần chạy migrate hay seed DB thủ công:** Khi server khởi động, `initDb()` (`src/server/db/client.ts`) tự tạo thư mục cha cho `SQLITE_DB_PATH` (mặc định `./data/cleardesk.db`), chạy `src/server/db/schema.sql` và khởi động background worker.

---

## 2. Chạy chế độ Development

> **Lưu ý về `.env`:** Project không cài `dotenv`, nên lệnh `npm run dev:server` (`tsx watch src/server/index.ts`) **không tự nạp** file `.env`. Nếu không nạp `.env`, server vẫn chạy bình thường nhưng mọi lời gọi AI sẽ dùng chế độ deterministic fallback (`[AI] provider=fallback configured=false chain=fallback`).

### Cách 1: Chạy 2 terminal riêng (có nạp `.env` cho Bedrock / Gemini)

**Terminal 1 — Backend API (cổng `3000`):**

Dùng flag `--env-file=.env` của Node qua `tsx watch`:
```bash
npx tsx watch --env-file=.env src/server/index.ts
```

Hoặc nạp biến môi trường vào shell (`zsh`/`bash`) trước khi chạy `npm run dev:server`:
```bash
set -a && source .env && set +a && npm run dev:server
```

Khi nạp `.env` thành công (với `AI_PROVIDER=bedrock` và đủ `BEDROCK_PROXY_URL`, `BEDROCK_PROXY_SECRET`), log sẽ hiển thị:
```text
[AI] provider=bedrock configured=true chain=bedrock>gemini>fallback
[ClearDesk FinQL] Listening on http://localhost:3000 (development)
```

**Terminal 2 — Frontend Vite (cổng `5173`):**
```bash
npm run dev:client
```

---

### Cách 2: Chạy 1 lệnh gộp cả Backend + Frontend

Chạy ở chế độ fallback (không nạp `.env`):
```bash
npm run dev
```

Chạy 1 lệnh nhưng vẫn nạp `.env` (`zsh`/`bash`):
```bash
set -a && source .env && set +a && npm run dev
```

Hoặc mở 2 terminal chạy trực tiếp `npm run dev:server` và `npm run dev:client` nếu chỉ cần test luồng UI/logic ở chế độ fallback.

---

## 3. Truy cập & Kiểm tra

- **Giao diện Web (Vite dev server):** mở `http://localhost:5173`
  - `vite.config.ts` tự proxy toàn bộ request `/api/*` sang `http://localhost:3000`.
  - Ở chế độ `development`, **không** truy cập trực tiếp `http://localhost:3000` để mở UI vì `src/server/app.ts` chỉ serve `dist/client` khi `NODE_ENV=production`.
- **Healthcheck API:** mở `http://localhost:5173/api/health` hoặc `http://localhost:3000/api/health` (`src/server/http/routes/health.routes.ts`) để kiểm tra trạng thái SQLite, worker heartbeat và `aiProviderChain`.

---

## 4. Chạy thử bản Production Build tại local

```bash
# 1. Build frontend vào dist/client
npm run build

# 2. Chạy server phục vụ cả static SPA lẫn API trên cổng 3000 (có nạp .env)
NODE_ENV=production npx tsx --env-file=.env src/server/index.ts
```
*(Nếu không cần nạp `.env`, có thể dùng trực tiếp `npm start`.)*

Sau đó mở trình duyệt tại `http://localhost:3000`.

---

## 5. Tham chiếu nhanh biến môi trường

Xem mẫu tại `.env.example` và schema validation tại `src/server/config/env.ts`:

| Biến | Mặc định | Mô tả |
| :--- | :--- | :--- |
| `PORT` | `3000` | Cổng HTTP của Express API |
| `SQLITE_DB_PATH` | `./data/cleardesk.db` | Đường dẫn file SQLite WAL |
| `SESSION_TTL_HOURS` | `24` | Thời gian giữ phiên demo trước khi Session Janitor dọn |
| `AI_PROVIDER` | `bedrock` | Chuỗi ưu tiên AI: `bedrock` \| `gemini` \| `fallback` |
| `BEDROCK_PROXY_URL` | *(trống)* | URL AWS Lambda proxy cho Bedrock |
| `BEDROCK_PROXY_SECRET` | *(trống)* | Secret gửi qua header `X-Proxy-Secret` |
| `BEDROCK_MODEL_ID` | `apac.amazon.nova-lite-v1:0` | Model ID Bedrock |
| `GEMINI_API_KEY` | *(trống)* | API key dự phòng cho Google Gemini |
| `GEMINI_MODEL_ID` | `gemini-2.5-flash` | Model ID Gemini |

---

## 6. Lệnh kiểm tra khác

```bash
npm run typecheck   # Kiểm tra TypeScript (client + server)
npm run lint        # Chạy ESLint trên src và tests
npm test            # Chạy toàn bộ Vitest suite
npm run build       # Build SPA ra dist/client
```

# Kiểm chứng OCR Vision với Amazon Bedrock (O9)

> **Trạng thái: CHƯA CHẠY.** Đây là bản mẫu, chưa có số liệu thật. Chủ dự án chạy lệnh bên dưới sau khi
> cập nhật Lambda (HM-10); lệnh sẽ **ghi đè** file này bằng kết quả thật. Không điền số tay.

## Cách chạy

Điều kiện: Lambda `cleardesk-bedrock-proxy` đã cập nhật theo `deploy/lambda-bedrock-proxy/README.md`
(bộ nhớ 256–512MB), và `HM-8` (duyệt 5 ảnh mẫu) đã xong.

```bash
read -rs BEDROCK_PROXY_SECRET && export BEDROCK_PROXY_SECRET   # dán secret rồi Enter
export BEDROCK_PROXY_URL='https://<function-url>.lambda-url.ap-southeast-1.on.aws/'

npx tsx scripts/verify-bedrock.mjs --dry-run                         # kiểm payload, không gọi mạng
npx tsx scripts/verify-bedrock.mjs --out docs/ocr-verification.md    # gọi thật 5 ảnh và ghi báo cáo
```

Script chỉ đọc biến môi trường (không đọc `.env`), không in secret, và thoát với mã `1` khi dưới ngưỡng.

## Tiêu chí nghiệm thu

| Tiêu chí | Ngưỡng | Kết quả |
| :--- | :--- | :--- |
| Trường khớp ground truth (`src/server/ai/sample-registry.ts`) | ≥ 90% | _chưa chạy_ |
| Độ trễ trung vị | < 10 000 ms | _chưa chạy_ |
| Ảnh lớn nhất qua Lambda | không timeout; `Max Memory Used` < ~70% bộ nhớ đã cấp (xem dòng `REPORT` trong CloudWatch) | _chưa chạy_ |
| Gọi proxy không có hoặc sai secret | `401` | _chưa chạy_ |

Nếu không đạt: ghi rõ lý do ở mục "Ghi chú" bên dưới, chỉnh prompt, độ phân giải hoặc bố cục ảnh mẫu (`O7`),
hoặc đặt chế độ nhập tay (`requiresManualEntry`) mặc định cho ảnh tải lên. Ứng dụng vẫn chạy ở chế độ
`fallback` nên mất kết quả OCR thật không làm hỏng demo.

## Theo ảnh mẫu

| Ảnh mẫu | Loại | Trạng thái | Độ trễ (ms) | Trường khớp | Trường bị loại khi kiểm tra |
| --- | --- | --- | ---: | ---: | --- |
| `fake-bill-edited` | PB2_BILL | _chưa chạy_ | — | — | — |
| `napas-timeout-bill` | PB2_BILL | _chưa chạy_ | — | — | — |
| `death-certificate-sample` | PB4_DEATH_CERT | _chưa chạy_ | — | — | — |
| `notarized-estate-sample` | PB4_NOTARIZED | _chưa chạy_ | — | — | — |
| `notarized-estate-short-notice` | PB4_NOTARIZED | _chưa chạy_ | — | — | — |

## Ghi chú

_(điền sau khi chạy: ngày giờ, phiên bản Lambda, cấu hình bộ nhớ, trường đọc sai và cách xử lý.)_

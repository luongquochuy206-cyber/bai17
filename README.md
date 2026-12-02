# Ride Booking System

## Cấu hình

1. Cài PostgreSQL và tạo database phát triển.
2. Sao chép `.env.example` thành `.env` và thay `DATABASE_URL` bằng thông tin local của bạn. Không commit `.env`.
3. Cài dependency: `npm install`.

## Migration và seed

```bash
npx prisma generate
npx prisma migrate deploy
npm run db:seed
```

Khi phát triển schema mới, dùng `npm run db:migrate -- --name ten-thay-doi`. Seed chỉ tạo dữ liệu development định danh bằng giá trị `.invalid`, không chứa mật khẩu, token hoặc khóa bí mật.

## Chạy Trip API

```bash
npm run dev
```

Các endpoint chính:

- `POST /trips`
- `GET /trips/:id`
- `GET /users/:userId/trips`
- `PATCH /trips/:id`
- `GET /drivers/available`

Môi trường phát triển dùng hai header giả lập xác thực: `X-User-Id` và `X-User-Role`. Role hợp lệ là `passenger`, `driver`, `system`, `admin`; đây không phải cơ chế xác thực production và chưa có JWT/session.

Ví dụ tạo chuyến:

```bash
curl -X POST http://localhost:3000/trips \
  -H "Content-Type: application/json" \
  -H "X-User-Id: <passenger-id>" \
  -H "X-User-Role: passenger" \
  -d '{"passengerId":"<passenger-id>","pickupAddress":"Điểm đón","destinationAddress":"Điểm đến"}'
```

`PATCH /trips/:id` nhận `{ "status": "Matched", "driverId": "<driver-id>" }` khi ghép tài xế. Các chuyển trạng thái hợp lệ là `Requested → Matched/Cancelled`, `Matched → InProgress/Cancelled`, `InProgress → Completed`. Mỗi chuyển trạng thái được ghi vào `TripStatusHistory` trong cùng transaction với cập nhật chuyến.

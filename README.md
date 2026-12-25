# Ride Booking System

## Thông báo trạng thái realtime

Do backend hiện tại là Node.js/Express/TypeScript, Socket.IO được dùng thay cho SignalR để chạy chung trên HTTP server và tích hợp tự nhiên với RabbitMQ. Khi trạng thái chuyển sang `Matched`, `InProgress`, `Completed` hoặc `Cancelled`, API và Matching Worker đều đi qua `updateTrip`; service này phát notification qua RabbitMQ, API consumer chuyển tiếp vào room riêng của passenger.

Client kết nối Socket.IO với `passengerId` trong auth/query (cơ chế xác thực hiện tại là development-only):

```ts
const socket = io("http://localhost:3000", {
  auth: { passengerId: "<passenger-uuid>" }
});

socket.on("trip.status.updated", (event) => {
  // event: tripId, passengerId, status, updatedAt, driver
});
```

Payload chỉ gồm `driver.id` và `driver.fullName`, không gửi số điện thoại, license hoặc dữ liệu nhạy cảm. Khi reconnect, client gọi lại `GET /trips/:id` để lấy trạng thái hiện tại; realtime event không được xem là nguồn dữ liệu duy nhất.

## Cấu hình

1. Cài PostgreSQL và tạo database phát triển.
2. Sao chép `.env.example` thành `.env` và thay `DATABASE_URL` bằng thông tin local của bạn. Không commit `.env`.
3. Cài dependency: `npm install`.

## Chạy PostgreSQL và RabbitMQ

```bash
docker compose up -d postgres rabbitmq
copy .env.example .env
npm install
npm run db:generate
npm run db:deploy
```

`docker-compose.yml` chỉ dùng thông tin mặc định cho môi trường phát triển. Hãy thay đổi các giá trị trong `.env` khi chạy môi trường khác; không commit `.env`.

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

Quyền cập nhật: `system`/`admin` được điều phối trạng thái; passenger chỉ được hủy chuyến của mình; driver chỉ được cập nhật `InProgress`, `Completed` hoặc hủy chuyến đã được gán cho chính mình. Driver không tự ghép vào chuyến `Requested`; việc ghép do Matching Worker thực hiện.

## RabbitMQ và Matching Worker

Chạy API và worker ở hai terminal riêng:

```bash
npm run dev
npm run worker
```

Sau khi tạo Trip, API ghi một `MatchRequest` trong cùng transaction với Trip rồi phát message durable vào RabbitMQ. Nếu RabbitMQ tạm thời unavailable, bản ghi outbox vẫn ở trạng thái chưa phát; worker sẽ phát lại định kỳ.

Message matching chứa `tripId`, `passengerId`, `pickupAddress`, `destinationAddress` và `requestedAt`. Worker chỉ xử lý chuyến còn `Requested`, chọn tài xế `AVAILABLE` theo thứ tự đăng ký và dùng transaction/điều kiện cập nhật availability để tránh gán một tài xế cho nhiều chuyến. Message lặp được bỏ qua khi chuyến đã chuyển trạng thái.

RabbitMQ dùng queue chính, retry queue có TTL 5 giây và dead-letter queue. Lỗi tạm thời hoặc chưa có tài xế sẽ được retry tối đa theo `MATCHING_MAX_RETRIES`; sau đó message vào DLQ để điều tra, còn `Trip` và outbox vẫn được lưu trong PostgreSQL.

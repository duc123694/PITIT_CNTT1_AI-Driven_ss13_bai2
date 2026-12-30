# Báo cáo giải quyết sự cố Múi giờ Việt Nam (Bài 05)

## 1. Triệu chứng và tái hiện lỗi trên máy cá nhân

### Triệu chứng ghi nhận (`docs/incident.md`)
- Chị Linh phản ánh: *"Lịch `09:00–10:00` sáng nay họp xong rồi, mà lúc `10:30` tôi vẫn bấm hủy được."*
- Nam thử trên máy cá nhân (đang dùng múi giờ Việt Nam `UTC+7`) thì ứng dụng chặn đúng (`HTTP 409`).
- Log thời gian trên máy chủ triển khai đúng lúc chị Linh bấm hủy (`10:30` giờ Việt Nam):
  ```text
  Fri Dec 11 2026 03:30:00 GMT+0000
  ```

### Tự tái hiện với `$env:TZ='UTC'; npm run server`
Chạy máy chủ với múi giờ `UTC` tại thời điểm `10:15` giờ Việt Nam (`03:15 UTC`) và tạo lịch họp `09:00–10:00` cùng ngày (đã kết thúc theo giờ Việt Nam):
- Gọi `PATCH /api/bookings/:id/reschedule` -> trả về `HTTP 200` (cho phép đổi giờ sai quy tắc).
- Gọi `PATCH /api/bookings/:id/cancel` -> trả về `HTTP 200` (cho phép hủy lịch sai quy tắc).
- Chi tiết log tái hiện được lưu tại `evidence/01-reproduce-utc-bug.txt`.

---

## 2. Nguyên nhân gốc rễ (Root Cause) và bằng chứng

### Nguyên nhân
Trong `src/date.js`, hàm `getCurrentLocalDateTime(now = new Date())` trước khi sửa dùng các phương thức lấy ngày/giờ theo **múi giờ cục bộ của tiến trình máy chủ (`TZ`)**:

```js
// Mã cũ gây lỗi trong src/date.js
export function getCurrentLocalDateTime(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return {
    date: `${year}-${month}-${day}`,
    time: `${hours}:${minutes}`,
  };
}
```

Trong `server/index.js`, cả hai nghiệp vụ **hủy lịch** (`PATCH|POST /api/bookings/:id/cancel`, gồm cả `scope = 'single'` và `scope = 'following'`) lẫn **đổi giờ** (`PATCH /api/bookings/:id/reschedule`) đều gọi `getCurrentLocalDateTime()` rồi truyền vào `isBookingNotStarted(booking, current)` để so với `booking.date` và `booking.startTime` (vốn luôn là ngày/giờ Việt Nam `UTC+7`):

1. **Khi máy chủ chạy ở `UTC` (`GMT+0000`):** Lúc `10:30` giờ Việt Nam (`Fri Dec 11 2026 03:30:00 GMT+0000`), `getCurrentLocalDateTime()` trả về `{ date: '2026-12-11', time: '03:30' }`. Khi kiểm tra lịch `09:00`, biểu thức `'09:00' > '03:30'` cho kết quả `true`, khiến máy chủ hiểu nhầm lịch chưa bắt đầu trong suốt khoảng lệch 7 tiếng (thậm chí lệch cả ngày trong khung `00:00–06:59` giờ Việt Nam, tức `17:00–23:59 UTC` hôm trước).
2. **Khi máy chủ chạy ở múi giờ đi trước Việt Nam (ví dụ `UTC+14`):** Máy chủ lại chặn nhầm (`HTTP 409`) cả những lịch vẫn chưa bắt đầu theo giờ Việt Nam.

### Bảng đối chiếu hành vi theo múi giờ máy chủ

| Kịch bản kiểm tra (tính theo giờ Việt Nam `UTC+7`) | Múi giờ máy chủ (`TZ`) | Kết quả trước khi sửa | Kết quả sau khi sửa | Quy tắc nghiệp vụ đúng |
|---|---|---|---|---|
| Lịch `09:00–10:00` ngày `11/12/2026`, thao tác lúc `10:30` VN (`03:30 UTC`) | `Asia/Ho_Chi_Minh` (`UTC+7`) | `409` (chặn) | `409` (chặn) | Chặn vì lịch đã bắt đầu |
| Lịch `09:00–10:00` ngày `11/12/2026`, thao tác lúc `10:30` VN (`03:30 UTC`) | `UTC` (`UTC+0`) | **`200` (lọt lỗi)** | `409` (chặn) | Chặn vì lịch đã bắt đầu |
| Hủy chuỗi lặp (`scope: 'following'`) từ buổi đã bắt đầu 1 giờ trước theo giờ VN | `UTC` (`UTC+0`) | **Hủy nhầm cả buổi đã bắt đầu** | Giữ buổi đã bắt đầu, chỉ hủy buổi tương lai | Chỉ hủy các buổi chưa bắt đầu |
| Lịch bắt đầu sau 1 giờ nữa theo giờ VN, nhưng đã qua theo giờ `UTC+14` | `Pacific/Kiritimati` (`UTC+14`) | **`409` (chặn nhầm)** | `200` (cho phép) | Cho phép hủy / đổi giờ |

---

## 3. Hai commit thực hiện (TDD: Test trượt -> Bản sửa)

| Thứ tự | Mã commit | Nội dung thay đổi | Trạng thái test tại commit | Bằng chứng |
|---|---|---|---|---|
| Commit 1 (Test trượt) | `77d9385` | Thêm unit test cho `getCurrentLocalDateTime` với nhiều `TZ` (`tests/date.test.js`) và API test khởi chạy server thật với `TZ=UTC` & `TZ=Pacific/Kiritimati` cho cả `cancel` (`single`, `following`) và `reschedule` (`tests/booking.api.test.js`). | **26 pass / 3 fail** (`Exit code: 1`) | `evidence/02-failing-test-before-fix.txt` |
| Commit 2 (Bản sửa) | `49e4e0a` | Cập nhật `getCurrentLocalDateTime` trong `src/date.js`: cộng độ lệch cố định của Việt Nam `VIETNAM_UTC_OFFSET_MS = 7 * 60 * 60 * 1000` vào mốc epoch UTC (`now.getTime()`) và trích xuất qua `getUTCFullYear/Month/Date/Hours/Minutes` (Việt Nam cố định `UTC+7`, không có DST). | **29 pass / 0 fail** ở cả chế độ thường và `TZ=UTC` (`Exit code: 0`) | `evidence/03-test-normal-after-fix.txt`, `evidence/04-test-tz-utc-after-fix.txt` |

---

## 4. Bảng tổng hợp kết quả kiểm chứng

| Lệnh / Kịch bản kiểm chứng | Kết quả | Tệp bằng chứng |
|---|---|---|
| Tái hiện lỗi thủ công trước khi sửa (`$env:TZ='UTC'; npm run server`) | Tái hiện đúng lỗi `HTTP 200` khi hủy và đổi giờ lịch `09:00–10:00` lúc `10:15` giờ VN | `evidence/01-reproduce-utc-bug.txt` |
| Chạy `npm test` tại Commit 1 (trước khi sửa) | 3 test mới trượt đúng nguyên nhân (`200 !== 409`, `409 !== 200`, `'03:30' !== '10:30'`) | `evidence/02-failing-test-before-fix.txt` |
| Chạy `npm test` bình thường sau khi sửa (Commit 2) | **29/29 pass**, 0 fail | `evidence/03-test-normal-after-fix.txt` |
| Chạy `TZ=UTC npm test` (`$env:TZ='UTC'; npm test`) sau khi sửa | **29/29 pass**, 0 fail | `evidence/04-test-tz-utc-after-fix.txt` |
| Kiểm chứng lại server chạy `$env:TZ='UTC'; npm run server` sau khi sửa | Cả `reschedule` và `cancel` lịch `09:00–10:00` đều trả về `HTTP 409` kèm thông báo tiếng Việt | `evidence/05-verify-utc-server-after-fix.txt` |
| Lịch sử Git 2 commit tách biệt (`test` -> `fix`) | Đúng thứ tự yêu cầu | `evidence/06-git-commits.txt` |

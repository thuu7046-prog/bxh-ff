# DK Studio

Website trưng bày hình ảnh với bảng quản trị để thêm ảnh bằng URL hoặc tải ảnh từ thiết bị.

## Yêu cầu

- Node.js 18 trở lên
- npm

## Cài đặt và chạy

```bash
npm install
npm start
```

Mở `http://localhost:3000` để xem website hoặc `http://localhost:3000/admin` để vào trang quản trị.

## Tài khoản quản trị

Mặc định của dự án hiện tại:

- Tên đăng nhập: `admin@gmail`
- Mật khẩu: `dkdev@`

Admin có thể up ảnh ngay trên trang key (`/key` hoặc link `/k/...`), mục **Admin • Up ảnh bảng**.

Nên đổi thông tin mặc định trước khi đưa website lên internet. Máy chủ hỗ trợ cấu hình biến môi trường `ADMIN_USER`, `ADMIN_PASS` và `PORT`.

## Lưu trữ hình ảnh

- Danh sách hình ảnh được lưu trong `data/images.json`.
- Ảnh tải trực tiếp được lưu trong `uploads/`.
- API quản trị yêu cầu đăng nhập trước khi thêm hoặc xoá ảnh.

## Giao diện và hạn chế sao chép

- Có nút chuyển giữa giao diện sáng và tối ở trang chính và trang quản trị. Lựa chọn được lưu trong trình duyệt đang sử dụng.
- Watermark NDKHOI STUDIO được phủ trực tiếp lên ảnh thư viện, ảnh xem lớn và ảnh xem trước; chữ trắng/đỏ/vàng có viền tối, trượt một chiều chéo lên-phải liên tục (không đảo chiều), các dòng chữ lặp nối tiếp để không bị mất chữ khi vòng lặp chạy lại, và rõ hơn khi mở ảnh lớn. Không còn lớp chữ DK STUDIO mờ chạy tràn nền trang. Mã ảnh tự dùng lại mã nhỏ nhất còn trống (ví dụ xoá hết ảnh thì ảnh mới sẽ bắt đầu lại từ DK0001).
- Watermark thương hiệu phủ nhẹ toàn trang cũng chuyển động chậm. Các hiệu ứng này không làm thay đổi file ảnh gốc đã tải lên.
- Website chặn một số phím tắt DevTools, menu chuột phải và kéo ảnh; phím Print Screen phổ biến sẽ bật màn che tạm thời.
- Đây chỉ là biện pháp răn đe phía trình duyệt. Không website nào có thể chặn tuyệt đối công cụ chụp màn hình của hệ điều hành, thiết bị khác chụp lại màn hình, hoặc người dùng đã mở DevTools trước khi tải trang. Không dùng các biện pháp này thay cho xác thực và bảo vệ API ở máy chủ.


### Lưu ý về chống chụp màn hình
Website chạy trong trình duyệt không thể chặn tuyệt đối ảnh chụp từ Snipping Tool, Xbox Game Bar, phím hệ điều hành hoặc thiết bị khác. Các phím tắt trình duyệt chỉ được hạn chế ở mức cơ bản. Bản này thêm watermark NDKHOI STUDIO có chuyển động trên ảnh thư viện, watermark đậm hơn khi xem ảnh lớn và watermark nhẹ trên toàn bộ vùng trang để ảnh chụp khó bị chia sẻ lại như ảnh không nguồn gốc; watermark không phải cơ chế DRM và không ngăn được việc sao chép nội dung.

## Tạo / sửa Key qua bot Zalo

Luồng: `.taokey <ten>` hoặc `.suakey <ten>` trên Zalo → bot xin link từ web → gửi link vào nhóm → người dùng mở link, điền tên custom / viết tắt / ID bảng / logo → web xếp thay đổi vào hàng đợi → **bot tự kéo về và lưu vào `keys.json` + thư mục logo của bot**, lưu xong mới báo web xoá khỏi hàng đợi.

Bot là nơi giữ dữ liệu chính. Web chỉ giữ bản làm việc và hàng đợi (`data/outbox.json`), nên bot tắt hay web khởi động lại cũng không mất thay đổi: bot bật lại sẽ kéo tiếp. Web và bot **không cần chung máy**, bot chỉ cần gọi được tới web.

- Ai mở link đầu tiên thì link khoá vào IP + thiết bị đó (cookie + user-agent), người khác mở không được. Link chưa mở hết hạn sau 30 phút, đã mở dùng được 24 giờ.
- Gõ lại `.suakey` sẽ cấp link mới và vô hiệu link cũ. Trước khi cấp link, bot kéo hết thay đổi cũ về rồi gửi trạng thái hiện tại của key lên web.
- Token link chỉ lưu dạng hash (`data/keylinks.json`).

Biến môi trường của **web**:

- `BOT_SECRET` (bắt buộc) — khoá bí mật dùng chung với bot
- `PUBLIC_URL` — địa chỉ web công khai (vd `https://web.cua.ban`), dùng dựng link gửi người dùng
- `TRUST_PROXY=1` — đặt khi web chạy sau proxy/Cloudflare/Render để lấy đúng IP
- `KEY_LAYOUT_DIR` — tuỳ chọn, thư mục `layouts` chứa ảnh nền để xem trước từng bảng
- `KEYS_FILE`, `KEY_LOGO_DIR` — tuỳ chọn, chỗ lưu bản làm việc của web (mặc định trong `data/`). **Không** trỏ vào file của bot.

Biến môi trường của **bot**: `KEY_WEB_URL` (địa chỉ web), `KEY_WEB_SECRET` (trùng `BOT_SECRET`), `KEY_SYNC_SECONDS` (tuỳ chọn, chu kỳ kéo dữ liệu, mặc định 5 giây).

Hai file lệnh bot nằm ở `bot-commands/` (`taokey.js`, `suakey.js`), đặt cạnh `key.js`. `taokey.js` chứa bộ đồng bộ chạy nền, `suakey.js` dùng chung bộ này nên phải cùng thư mục.

### ID bảng và test local không cần bot

- Web nhận ID bảng 1–200 (đổi bằng `KEY_MAX_BOARD`). Web chỉ nhập hộ, **bot mới quyết định bảng nào hợp lệ**: khi lưu, bot kiểm tra theo dữ liệu của bot (số 1–`KEY_MAX_BOARD`, và nếu có thư mục `data/FREEFIRE/layouts` thì bảng phải có thư mục tương ứng). Bảng không có thì bot giữ bảng cũ và ghi log `[KEYSYNC]`.
- Trong `key.js`, bảng `BangThuong` đang chỉ tới 150 (`Array(150)`); muốn `.key edit` trên bot cũng nhận tới 200 thì đổi thành `Array(200)`.
- Lấy link test khi chưa có bot: `BOT_SECRET=xxx node tools/make-link.js create tenkey` (đặt cùng `BOT_SECRET` đã dùng khi chạy web).

# Lân Xuân

Game múa lân ngày Tết trên trình duyệt. Mỗi con lân cần hai người: một người múa đầu, một người múa đuôi. Cả hai thay phiên nhảy qua mai hoa thung, theo nhịp trống, để hái lộc trước các đội khác. Chỗ nào thiếu người thì máy múa thay.

- Máy chủ: Rust (axum, tokio), giữ toàn bộ luật chơi và trạng thái.
- Giao diện: TypeScript, three.js. Hình và tiếng đều tạo bằng code, theo phong cách tranh Đông Hồ.

## Chạy

Cách nhanh nhất, cần Docker:

```bash
docker build -t lan-xuan . && docker run --rm -p 8080:8080 lan-xuan
```

Hoặc cài Rust và Node 22 rồi chạy:

```bash
(cd web && npm ci && npm run build) && cargo run --release
```

Mở <http://localhost:8080>. Điện thoại cùng Wi-Fi mở `http://<IP máy tính>:8080`.

## Điều khiển

| | Máy tính | Điện thoại |
|---|---|---|
| Nhảy | Giữ rồi thả phím cách | Chạm giữ rồi thả |
| Đổi hướng | A / D hoặc ← / → | Vuốt ngang khi đang giữ, hoặc nút mũi tên |

## Phát triển

```bash
cargo run
```

```bash
cd web && npm run dev
```

Trang Vite tự chuyển `/ws` sang máy chủ ở cổng 8080.

```bash
cargo test
```

Lệnh này kiểm tra luật chơi, cho máy đấu 1.000 trận, thử kết nối WebSocket, và sinh lại kiểu TypeScript trong `web/src/bindings`. Đừng sửa tay thư mục đó.

| Muốn chỉnh | Xem ở |
|---|---|
| Nhịp, lực nhảy, điểm | `crates/sim/src/lib.rs` |
| Đường đua | `crates/sim/src/track.rs` |
| Độ khó của máy | `crates/sim/src/bot.rs` |
| Màu sắc, nét vẽ | `web/src/scene/dongho.ts` |

Biến môi trường: `PORT` (8080), `WEB_DIR` (`web/dist`), `ROWS` (số hàng cọc, mặc định 36).

## Đưa lên mạng

Cần nơi chạy được tiến trình liên tục và WebSocket (VPS, Fly.io...). Hosting tĩnh như GitHub Pages không đủ. Mọi phòng nằm trong bộ nhớ của một máy chủ, nên chỉ chạy một bản và khởi động lại là mất phòng đang chơi.

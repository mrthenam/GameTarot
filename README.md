# Tarot Ánh Trăng

Game web 3D (three.js + Vite + TypeScript). Người chơi bước qua cánh cửa ma thuật vào phòng của cô phù thủy, chọn 1 trong 11 lá bài đang bay lơ lửng (theo số lượt còn lại), phá 3 tầng phong ấn để mở lá bài và nhận **thông điệp** từ 22 lá Ẩn Chính kèm **một món quà thật/voucher** do cửa hàng cấu hình.

## Chạy

```bash
npm install
npm run dev        # http://localhost:5173: game + máy chủ quà, admin ở /admin.html
npm run build      # bản phát hành → dist/
npm start          # chạy bản phát hành kèm máy chủ quà: http://localhost:8787, admin ở /admin.html
```

- Cần Node 22.13 trở lên, vì máy chủ dùng SQLite có sẵn trong Node (`node:sqlite`).
- `npm start` đọc biến môi trường `PORT` (mặc định 8787), `ADMIN_USER` và `ADMIN_PASSWORD` (không bắt buộc) và `BOT_GUARD` (xem [Chặn bot, công cụ và AI](#chặn-bot-công-cụ-và-ai)).
- Có thể đưa riêng `dist/` lên hosting tĩnh, không chạy máy chủ: thêm `"offline": true` vào `public/config.json` rồi build lại. Khi đó game tự bốc quà theo `public/config.json`, không có số giải, không có trang admin, và mã quà không được lưu ở đâu. Không bật cờ này thì mất máy chủ, game báo lỗi và cho thử lại chứ không phát quà.

Tham số thử nghiệm, chỉ có tác dụng khi chạy `npm run dev` (bản build sẽ bỏ qua): `?turns=99` để đặt số lượt, `?reset` để xóa dữ liệu đã lưu.

### Sửa lời phù thủy

Lời đọc lá bài nằm trong `src/data/tarot.ts` (trường `message`), các câu thoại nằm trong `src/data/lines.ts`. Sau khi sửa, chạy:

```bash
npm run voice      # chỉ thu lại những câu mới hoặc đã đổi chữ (cần GOOGLE_API_KEY và ffmpeg)
python scripts/voice_check.py --all   # cho Whisper nghe lại để soát lời đọc
```

Câu nào đã đổi chữ mà chưa thu lại thì game vẫn hiện chữ, miệng vẫn mấp máy, nhưng không phát giọng cũ (sai lời). `npm run dev` và `npm run build` liệt kê những câu này, nên đừng build khi đang thu dở. Mỗi file giọng được tải kèm mã băm nội dung (`?v=`), nên bản thu mới không bao giờ bị trình duyệt lấy nhầm bản cũ trong bộ nhớ đệm. Đổi giọng: `TTS_VOICE=Aoede python scripts/voice_gen.py --force --best 3` (thu lại tất cả, mỗi câu giữ bản Whisper nghe rõ nhất).

## Quà, số giải và tỉ lệ trúng: trang admin

Mở `/admin.html`.
- **Đăng nhập:** bằng tài khoản và mật khẩu. Lần chạy đầu tiên, máy chủ tạo tài khoản `admin` với mật khẩu ngẫu nhiên, in ra console và lưu ở `server/data/admin-password.txt`. Đổi tên tài khoản và mật khẩu trong *Cài đặt* (mật khẩu mới ít nhất 8 ký tự); đổi xong thì các máy khác bị đăng xuất.
- **Đặt trước, hoặc quên mật khẩu:** đặt biến môi trường `ADMIN_USER` và `ADMIN_PASSWORD` rồi khởi động lại máy chủ. Mỗi giá trị mới được áp dụng đúng một lần, sau đó vẫn đổi được trong *Cài đặt*.
- **Phiên đăng nhập:** 12 giờ, hoặc 30 ngày nếu chọn *Ghi nhớ trên máy này*. Sai 8 lần trong 5 phút thì địa chỉ đó phải chờ; cả máy chủ chỉ nhận 60 lần sai mỗi 5 phút.
- **Dữ liệu:** nằm trong `server/data/tarot.db` (SQLite, không đưa vào git); trên Railway nằm trong volume `/data`. Lần đầu chạy, máy chủ chép quà và cài đặt từ `public/config.json`; từ đó sửa quà trên trang admin.
- **Bộ quà theo kế hoạch (`prizePlan`):** khi `public/config.json` có giá trị `prizePlan` mới (khác lần trước), máy chủ thay toàn bộ danh sách quà bằng danh sách trong file và áp dụng `pityEvery` của file, đúng một lần lúc khởi động. Số đã trúng được giữ theo mã món. Đây là cách đưa một bảng phân bổ quà mới lên mọi máy chủ khi deploy. Sau đó, chỉnh sửa trên trang admin được giữ cho đến khi đổi `prizePlan` lần nữa.
- **Đổi tên game theo kế hoạch (`brandPlan`):** tương tự, một giá trị `brandPlan` mới sẽ áp dụng `gameTitle`, `shopName`, `subtitle` của file đúng một lần. Hiện tại là "Tarot Ánh Trăng", tên quán "Thịnh Thế Vinh Hoa". Muốn đổi tiếp thì sửa trong admin, mục **Cài đặt**.

Trên máy tính, bốn trang nằm trên thanh trên cùng, cạnh ô *Kiểm tra mã quà* dùng được ở mọi trang; nút ba gạch mở menu trượt từ bên trái. Trên điện thoại và máy tính bảng, menu là thanh bốn mục ở dưới. Góc phải có nút sáng/tối, chuông báo món hết hoặc sắp hết, và tài khoản (đổi mật khẩu, đăng xuất).

| Trang | Làm được gì |
|---|---|
| Tổng quan | Bốn thẻ số liệu hôm nay: lượt bốc (so với cùng giờ hôm qua), khách chơi, mã đã phát, quà đã đổi. Biểu đồ lượt bốc 7, 14 hoặc 30 ngày kèm đường trung bình (TB), xem được dạng bảng; bên cạnh là món hết hoặc sắp hết (còn từ 10% trở xuống), bấm *Thêm số giải* là mở đúng món đó. Ô đổi quà. Bảng kho quà: lọc, tìm không cần dấu, món còn ít lên trước. Dưới cùng: quà trúng nhiều nhất, tình trạng mã quà, mã vừa phát. Tự cập nhật mỗi 30 giây mà không xóa mã đang gõ. |
| Đổi quà | Nhập mã khách đưa (chỉ cần 6 ký tự cuối, không phân biệt hoa thường) để biết món quà và mã còn dùng được không, giao quà rồi bấm *Xác nhận đã giao quà*. Mã đã đổi, hết hạn hoặc không có đều báo rõ lý do. Gõ hoặc quét tiếp thì mã mới thay mã cũ. Bên dưới là mọi mã đã phát, lọc *Tất cả / Chưa đổi / Đã đổi / Hết hạn* kèm số lượng. |
| Quà & tỉ lệ | Một câu tóm tắt "cứ 1.000 lượt bốc thì khoảng … lượt trúng quà". Bảng quà với tỉ lệ trúng, số còn lại, số trúng hôm nay, công tắc bật/tắt. Bấm *Sửa* hoặc *Thêm món quà* để mở khung bên phải: tên, **tổng số giải**, **tối đa mỗi ngày**, **tỉ lệ trúng (%)** kèm quy đổi "khoảng 1 trong … lượt" và bảng xem trước các món còn lại tự đổi, mô tả, hình, độ hiếm, cộng thêm lượt, phát mã, quà dự phòng. *Bắt đầu đợt mới* đưa số đã trúng về 0. *Đặt lại cấu hình gốc* đưa danh sách quà về đúng `prizes` trong `public/config.json` (tên, hình, tỉ lệ, số giải, giới hạn, bật/tắt; món thêm sau bị xóa, món đã xóa trở lại), hoặc chỉ đưa tỉ lệ trúng về. Số đã trúng, lịch sử, mã quà, quà sưu tầm và trang Cài đặt không đổi. Bên dưới là bảng **Quà sưu tầm**: phần thưởng mốc 7, 14 và 22 lá, sửa tên, số phần, mô tả, hình, độ hiếm, bật/tắt từng mốc. |
| Cài đặt | Cửa hàng, lượt chơi, mã quà; đổi tài khoản và mật khẩu đăng nhập. |

Rời trang hoặc đóng khung khi chưa lưu thì trang admin hỏi lại trước.

**Cách máy chủ bốc quà:**
- Mỗi lượt, mỗi món có đúng xác suất bằng tỉ lệ đặt cho nó. Tổng tỉ lệ các món đang phát không được vượt 100%.
- **Trang admin tự giữ tổng 100%** (`src/admin/rates.ts`): đổi tỉ lệ một món thì mọi món đang phát còn lại tăng hoặc giảm theo đúng tỉ lệ giữa chúng, kể cả quà dự phòng. Bật lại một món đang tạm ngừng mà tổng vượt 100% thì các món kia nhường chỗ; xóa một món thì phần của nó sang quà dự phòng. Tỉ lệ làm tròn 4 chữ số thập phân, nên sau khi thử với số lớn hãy bấm *Đặt lại cấu hình gốc* thay vì sửa tay.
- Phần còn lại (nếu tổng chưa đủ 100%) thuộc về **quà dự phòng**. Quà dự phòng là đúng một món, luôn bật và không giới hạn số lượng, ví dụ *Lời chúc may mắn*.
- Món đã hết số giải, đã đủ số trong ngày hoặc đang tạm ngừng sẽ nhường phần tỉ lệ của nó cho quà dự phòng, nên tỉ lệ của các món khác không bị đội lên.
- Khách trúng quà *Thường* liên tiếp đủ số lần trong Cài đặt thì lượt sau chỉ bốc trong các món Hiếm trở lên còn quà, theo tỉ lệ tương đối giữa chúng. Máy chủ đếm chuỗi này theo mã người chơi.
- Mã quà do máy chủ phát, không trùng, có hạn dùng, và được lưu lại để nhân viên kiểm tra.

> **Lưu ý:**
> - Số lượt mỗi ngày vẫn được đếm trên máy người chơi (`localStorage`), nên người rành kỹ thuật có thể xóa dữ liệu để có lượt mới.
> - Máy chủ chặn bốc quá nhanh từ một địa chỉ IP (tối đa 300 lượt mỗi 10 phút; sau proxy của nơi đặt máy chủ thì tính theo địa chỉ thật của khách, cần `TRUST_PROXY=1` nếu không phải Railway), và quà không bao giờ phát vượt số giải.
> - Muốn giới hạn lượt chắc chắn theo từng khách thì cần đăng nhập, ví dụ bằng số điện thoại Zalo, như trong sơ đồ quy trình.

### Bộ quà hiện tại: `phan-bo-qua-2m-v2`

Theo bảng *Draft phân bổ quà tặng*, tính cho 2.000.000 lượt bốc. Tỉ lệ trúng của mỗi món bằng đúng số giải ÷ 2.000.000. Bảng gốc làm tròn tới 2 chữ số, nên tổng các số đã làm tròn là 100,03%.

| Món quà | Số giải | Tỉ lệ trúng | Độ hiếm |
|---|---:|---:|---|
| Bình Nước Gấu Trượt Tuyết | 100 | 0,005% | Huyền Thoại |
| Túi nhựa đan nhiều màu | 500 | 0,025% | Huyền Thoại |
| Gấu bông 12 chòm sao/Túi Gấm | 750 | 0,0375% | Sử Thi |
| Sổ tay nhật ký Manifest | 1.500 | 0,075% | Sử Thi |
| Móc khoá baby three CHĐ | 2.500 | 0,125% | Sử Thi |
| Vòng tay | 5.000 | 0,25% | Hiếm |
| Free Topping dưới 10k | 7.500 | 0,375% | Hiếm |
| Free Upsize | 10.000 | 0,5% | Hiếm |
| Giảm 20% tối đa 50.000đ | 5.000 | 0,25% | Hiếm |
| Mua 2 tặng 1 | 5.000 | 0,25% | Hiếm |
| BOGO: Mua 1 bill 49k tặng 1 ly M | 5.000 | 0,25% | Hiếm |
| Thẻ câu chúc (quà dự phòng, không phát mã) | 1.957.150 | 97,8575% | Thường |

- 11 món đầu phát mã quà để đổi tại quầy. Mỗi lượt có 2,1425% cơ hội trúng một trong các món này.
- Bảo đảm quà Hiếm đã tắt (`pityEvery: 0`). Nếu bật, khách sẽ trúng quà Hiếm trở lên khoảng 1 trong 6 lượt, quà hết nhanh hơn nhiều so với kế hoạch.
- Thẻ câu chúc là quà dự phòng nên không giới hạn số lượng. Số 1.957.150 trong bảng chỉ là phần còn lại của 2.000.000 lượt.

### Quà sưu tầm: đủ 7, 14 và 22 lá

Khách có đủ 7, 14 hoặc trọn bộ 22 lá khác nhau thì mở **Túi quà** và bấm *Nhận quà*. Mỗi khách nhận mỗi mốc một lần, mã đổi tại quầy như mã thường (trang *Đổi quà* ghi "Quà sưu tầm … lá").

- **Phần thưởng hiện tại là tạm, chờ cửa hàng chốt:** 7 lá: Free Topping dưới 10k (1.000 phần); 14 lá: Giảm 20% tối đa 50.000đ (500 phần); 22 lá: Gấu bông 12 chòm sao/Túi Gấm (100 phần). Sửa ở trang *Quà & tỉ lệ*. `milestones` trong `public/config.json` chỉ được chép vào lần đầu, khi máy chủ chưa có mốc nào.
- **Nằm ngoài kế hoạch 2.000.000 lượt:** có kho riêng, không làm đổi tỉ lệ trúng, không tính là lượt bốc trong thống kê. *Bắt đầu đợt mới* cũng đưa số phần đã phát về 0; khách đã nhận thì không nhận lại.
- **Cần bao nhiêu lượt** (lá chưa có dễ ra gấp 2,5 lần; mô phỏng 396 khách, 17.942 lượt bằng chính mã máy chủ): 7 lá trung bình 7,5 lượt, 14 lá 17 lượt, 22 lá 45 lượt. Với 3 lượt mỗi ngày là khoảng 3, 6 và 16 ngày. Hầu như khách chơi đều nào cũng đạt mốc 7, nên hãy đặt số phần có giới hạn.
- **Máy chủ chọn và ghi lá bài** (bảng `player_cards`), máy khách chỉ được báo trước lá kế tiếp để tải sẵn hình, nên khách không tự khai đủ lá được. Khách đã chơi từ trước được giữ bộ sưu tập cũ, tối đa bằng số lượt máy chủ đã ghi cho họ.
- **Số lượt mỗi ngày vẫn do máy khách đếm** (xem *Còn lại*), nên người cố tình gian lận có thể đủ lá nhanh hơn. Giới hạn số phần là chốt chặn.
- API: `POST /api/player {player, cards}` trả bộ sưu tập, lá kế tiếp, các mốc đã nhận; `POST /api/claim {player, milestone}` phát mã, gọi lại thì trả đúng mã cũ; `PUT /api/admin/milestones` để sửa.

### Các trường của `public/config.json`

Các trường cài đặt giống tab *Cài đặt*. Mỗi món trong `prizes[]` có:
- `rate`: tỉ lệ trúng (%), dùng tối đa 4 chữ số thập phân.
- `quantity`: tổng số giải; bỏ trống nghĩa là không giới hạn.
- `fallback: true`: đánh dấu quà dự phòng.
- `weight`: tỉ lệ tương đối, chỉ dùng khi chạy bản tĩnh không có máy chủ. Khi đó không có số giải.
- `rarity`: `common` (Thường) · `rare` (Hiếm) · `epic` (Sử Thi) · `legendary` (Huyền Thoại). Độ hiếm quyết định màu phong ấn khi mở bài và độ hoành tráng của hiệu ứng.
- `icon`: `star`, `hourglass`, `ticket`, `giftbox`, `tea`, `envelope`, `crown`, `cake`, `crystal`.
- `milestones[]`: phần thưởng sưu tầm, gồm `cards` (7, 14, 22), `name`, `desc`, `icon`, `rarity`, `quantity`.
- `voucher: true` sẽ sinh mã quà và lưu vào **Túi quà**. Đặt `extraTurns: 1` để món quà cộng thêm lượt bốc.

## Chặn bot, công cụ và AI

Máy chủ (`server/botguard.mjs`) và game (`src/core/guard.ts`) chặn bot, công cụ và AI (Claude, ChatGPT, Perplexity…) vào xem hay thao tác trên game, theo 3 lớp. Bật sẵn khi chạy `npm start`; tắt khi chạy `npm run dev` để các script quay video (Playwright) vẫn chạy.

| Lớp | Chặn gì | Cách làm |
|---|---|---|
| Cửa vào | Bot tìm kiếm và bot AI (GPTBot, ClaudeBot, ChatGPT-User, PerplexityBot, Bytespider, CCBot…), trình duyệt của ứng dụng AI, công cụ (curl, wget, Python, Postman…), trình duyệt headless | Xét User-Agent, header `From`, chữ ký `Signature-Agent` mà AI agent (như ChatGPT agent) gửi kèm. Trả 403 ngay. |
| Trang thử thách | Công cụ không chạy JavaScript. Playwright, Puppeteer, Selenium và AI điều khiển Chrome qua DevTools Protocol, kể cả khi đã giấu cờ `webdriver` và giả User-Agent | Trình duyệt chưa có vé nhận trang "Đang mở cánh cửa…": trang dò dấu hiệu tự động hóa và giải một bài proof-of-work (khoảng 0,1 giây). Qua thì nhận cookie `tg_pass` (HttpOnly, ký HMAC, gắn với trình duyệt, hạn 12 giờ). Không có vé thì mọi file và API đều trả 403. |
| Trong game | Click giả bằng JavaScript, click "dịch chuyển" (con trỏ nhảy thẳng vào nút, kiểu AI agent bấm), công cụ gắn vào giữa phiên | Bỏ qua các cú click đó. Sau 3 lần, hoặc khi phát hiện DevTools Protocol, game khóa phiên; máy chủ hủy vé và chặn trình duyệt đó 15 phút. Chạm (điện thoại) và bút không bị xét. |

**Khi nhúng trong Zalo Mini App** (web nằm trong khung của trang khác), điện thoại có thể không giữ cookie. Trang thử thách tự nhận ra: trình duyệt không trả cookie dò `tg_try` thì vé đi theo địa chỉ, dạng `/~<vé>/`, dùng 7 ngày và được nhớ lại cho lần mở sau. Mọi đường dẫn trong game là tương đối nên tự mang theo vé; đừng đổi sang đường dẫn bắt đầu bằng `/`. Trước 30/12/2026 vé chỉ có cookie nên trang cứ tải lại rồi báo "Quá nhiều lượt thử".

- `robots.txt` cấm mọi bot. Trang có thẻ `noindex, noai, noimageai` và header `X-Robots-Tag`.
- Bản phát hành không còn `window.__game` hay `window.__voice` (chỉ có trong dev cho script quay video), nên script không gọi thẳng được hàm của game.
- Biến môi trường: `BOT_GUARD=off` để tắt; `BOT_GUARD=on npm run dev` để thử trong dev; `TRUST_PROXY=1` khi chạy sau một proxy khác Railway, để máy chủ đọc đúng IP khách.
- Log máy chủ ghi `[guard] chặn <lý do>` khi chặn ở cửa hoặc ở trang thử thách, và `[guard] khóa phiên` khi game khóa một phiên.

**Đã thử:** curl, wget, Python, GPTBot, ClaudeBot, Googlebot, HeadlessChrome và chữ ký ChatGPT agent đều bị chặn ở cửa. Trình duyệt tích hợp của Claude cũng bị chặn ở cửa. Playwright trên Chrome thật, kể cả khi đã giấu dấu vết, bị trang thử thách chặn. Bot có sẵn vé: bị khóa khi gắn DevTools Protocol, khi click giả và khi click "dịch chuyển"; rê chuột từng bước như người thì vẫn chơi được. Chrome thường, iPhone Safari, Zalo trên Android và máy CUBOT (có chữ "BOT" trong tên) đều qua.

**Giới hạn:**
- Không chặn được 100%. Người cố tình viết bot riêng cho trang này (giả tín hiệu, tự giải proof-of-work, rê chuột giả như người) vẫn có thể vượt qua. Ba lớp trên chặn các bot, công cụ và AI agent phổ biến.
- AI điều khiển bằng thao tác chạm giả lập trên điện thoại khó phát hiện hơn, vì luật "click dịch chuyển" chỉ xét chuột.
- Người chơi mở DevTools sẽ bị khóa phiên, vì DevTools dùng cùng giao thức với AI agent.
- Google, Facebook và Zalo không đọc được trang: game không lên kết quả tìm kiếm, link chia sẻ có thể không có ảnh xem trước.
- Muốn chặn mạnh hơn (theo dải IP của trung tâm dữ liệu, chấm điểm hành vi trên lượng truy cập lớn), có thể đặt trang sau Cloudflare (Bot Fight Mode hoặc Turnstile).

## Đã làm

- Cảnh mở đầu: cánh cửa khắc rune có đuốc hai bên, bấm "Bước vào phòng" thì cửa mở và camera lướt vào phòng.
  - Cánh cửa dựng 2.5D: hai cánh gỗ có độ dày thật (thấy mép khi cửa mở).
  - Hoa văn vàng nổi khối, bắt ánh hai ngọn đuốc chập chờn; phần vàng bóng hơn phần gỗ.
  - Rune tím phát sáng nhấp nháy, khe giữa hai cánh hắt ra vệt sáng ấm.
  - Các bản đồ nổi khối dựng lại bằng `python scripts/door_maps.py`.
- Căn phòng 3D: tranh nền (cửa sổ trăng tròn), bàn khăn nhung, nến lập lòe có ánh sáng, quả cầu pha lê, bụi ma thuật, bloom.
  - Khăn trải bàn buông tới sàn, có nếp gấp và sẫm dần về phía mép.
  - Dưới bàn có sàn gỗ và bóng đổ. Sàn vẽ trong tranh nền được làm tối để hai lớp sàn nối nhau trong bóng tối.
  - Sương mờ trôi sát mặt sàn che chỗ khăn chạm sàn, nên lúc đi qua cửa bàn không còn trông như khối trụ lơ lửng.
  - Camera trôi nhẹ và lệch theo con trỏ, nên thấy được chiều sâu của phòng và phù thủy.
- Phù thủy: một ảnh vẽ được dựng như con rối 2.5D (`src/scene/witch.ts`).
  - **Khối:** bản đồ chiều sâu `src/assets/img/witch_depth.png` (dựng bằng `python scripts/witch_depth.py`) đẩy mặt, hai bàn tay và phần giữa thân về phía người xem.
  - **Ánh sáng:** ánh nến ấm đổ theo hướng bề mặt (chập chờn theo ngọn nến), mép dáng người có viền ánh trăng, và có bóng mờ phía sau tách cô ấy khỏi tranh nền.
  - **Đầu:** quay và gật thật quanh cổ, nên mũi dịch nhiều hơn mũ trùm.
  - **Chuyển động:** đầu nghiêng, gật, quay, kèm thở, đung đưa và tóc lay theo. Hai tay nâng lên, xòe ra, ngón tay múa khi làm phép, run khi hồi hộp.
  - **Khuôn mặt:** chớp mắt (đôi khi chớp hai lần), nháy mắt, mắt liếc, nhướn hoặc nhíu mày, cười, buồn, há miệng ngạc nhiên. Miệng mở theo giọng nói (xem phần Giọng phù thủy bên dưới).
  - **Theo diễn biến game:**
    - cúi chào khi khách bước vào;
    - nhắm mắt tập trung khi xáo bài;
    - mắt dõi theo lá bài đang được rê chuột tới hoặc đang bay;
    - nghiêng người theo dõi khi phá phong ấn, giật mình ở mỗi tầng vỡ, há miệng khi màu được nâng cấp;
    - khi lật bài: gật đầu với quà thường, ngỡ ngàng rồi bật cười với quà hiếm hoặc huyền thoại, xòe tay đón món quà;
    - buồn và lắc đầu khi hết lượt.
  - **Lúc chờ:** tự liếc bộ bài hoặc quả cầu, nghiêng đầu, mỉm cười, thở dài, thỉnh thoảng nháy mắt.
  - **Chạm vào phù thủy:** cô ấy khúc khích, nháy mắt và trêu khách.
  - Khi làm phép, mắt và tay phát sáng. Bong bóng thoại tiếng Việt thay đổi theo từng tình huống.
- Giọng phù thủy (lồng tiếng sẵn bằng Gemini TTS, giọng **Erinome**: cô gái trẻ giọng Bắc, trong, bí ẩn, nói nhanh):
  - 22 lời đọc lá bài, mỗi lá 3 câu ngắn (30–37 chữ) đọc trong 8–11 giây, và 25 câu thoại ngắn (1–3 giây) theo tình huống: chào khách, chờ, chọn bài, phá phong ấn, nâng cấp, lật bài, xáo bài, hết lượt, bị chọc.
  - Câu thoại không được quá cụt: TTS hay đọc méo câu 2–3 chữ (ví dụ "Phá ba phong ấn đi!" thành "Pháp ba phong ấm nê"), nên các câu này có thêm vài chữ cho đủ ngữ cảnh.
  - Miệng mở theo âm lượng thật của câu đang đọc. Khi đọc dài, cô ấy thỉnh thoảng gật, nghiêng đầu, rướn người.
  - Nhạc nền nhỏ lại khi cô ấy nói. Chữ trong bong bóng thoại chạy cùng giọng.
  - Trên bảng kết quả, lời đọc hiện đủ ngay từ đầu, từng chữ sáng lên theo giọng (kiểu karaoke), không cần cuộn. Bấm "Bốc tiếp" là dừng đọc.
  - Lúc chờ, cô ấy chỉ nhắc khéo tối đa 2 lần, mỗi lần cách nhau 20 giây; câu "xáo bài" chỉ thỉnh thoảng mới nói.
  - File giọng tải khi cần: các câu ngắn tải lúc cửa mở, lời đọc lá bài tải ngay khi biết lá bốc được.
  - Chọn giọng: thử 8 giọng nữ trẻ trên hai model, rồi 5 giọng tốt nhất với ba câu khác nhau, cho Whisper nghe lại để chấm độ rõ tiếng Việt và đo cao độ, tốc độ. Erinome có giọng cao nhất (trẻ nhất), nói nhanh nhất và đọc lời dài rõ nhất (99–100%). Các bản thử nằm trong `asset_src/voice/` (`aud2_*`, `aud4_*`).
  - Mỗi câu được thu tối đa 3 bản, giữ bản Whisper nghe đúng nhất. Đợt rút gọn tháng 12/2026 thu trên máy chưa cài Whisper, nên Gemini nghe lại từng câu thay; cả 47 câu đạt 0,75–1,00 (lời đọc lá bài 0,91–1,00).
  - Nếu file giọng chưa tải xong đúng lúc cần (mạng chậm), game chờ tối đa 0,8 giây với câu ngắn và 2 giây với lời đọc lá bài, thay vì đọc im lặng.
- Quạt 11 lá bài bay lơ lửng: nâng lên khi rê chuột. Trên điện thoại, chạm lần 1 để nâng (kèm gợi ý "Chạm lần nữa để chọn lá này"), lần 2 để chọn; chạm ra ngoài để hạ lá xuống. Lá bài chỉ chọn được bằng chuột hoặc chạm (không bằng bàn phím), để lớp chặn bot xét được con trỏ đã tới đó thế nào. Hoạt ảnh xáo và chia bài từ tay phù thủy; từ lượt thứ hai trở đi xáo nhanh hơn (khoảng 1,5 giây thay vì 2,5 giây).
- Chuỗi mở bài hồi hộp (`src/game/game.ts`, `src/scene/clues.ts`), khoảng 8 giây với quà thường, 10–11 giây với quà lớn:
  1. Lá bài bay tới trước mặt người chơi theo một trong ba kiểu bay, vòng tròn ma thuật hiện ra, nhịp tim dồn dập.
  2. **3 tầng phong ấn, nhấn giữ để phá** (chuột, ngón tay, hoặc phím Space/Enter). Vòng sáng khép dần, lá bài rung, tiếng ngân cao dần, điện thoại Android rung theo. Chạm liên tiếp cũng phá được; buông tay một lúc thì vòng sáng lùi chậm.
  3. **Mỗi tầng vỡ hé lộ một điều về lá bài:** nguyên tố (Lửa, Nước, Gió, Đất; màu và hạt sáng theo nguyên tố), rồi bóng hình mờ của tranh, rồi con số La Mã. Vì vậy lượt trúng quà thường cũng có cái để đoán.
  4. Màu độ hiếm (Tím, Hồng, Vàng) chỉ hiện khi món quà thật sự Hiếm trở lên; tầng cuối của quà Sử Thi và Huyền Thoại có màu chập chờn trước khi chốt. Không có kiểu "suýt trúng" giả.
  5. Lá bài lật kèm chớp sáng, tia sáng và pháo hạt; món quà trồi lên từ sau lá bài.
- **Bốn nhịp mở bài** (`src/game/rhythm.ts`): đều tay, dây chuyền (giữ một lần, hai tầng sau tự vỡ), cứng đầu (tầng cuối bật lại một lần), và lặng (tối và im hẳn rồi mới lật). Chọn ngẫu nhiên, không lặp kiểu vừa dùng, không liên quan tới quà nên không đoán được quà qua nhịp. Tỉ lệ quà không đổi.
- **Cảnh riêng cho quà lớn:**
  - Sử Thi: nến lụi xuống, phù thủy đứng dậy, ba sao chổi hồng xoáy vào lá bài.
  - Huyền Thoại: từng ngọn nến tắt, im lặng, ba tia sét vàng đánh xuống lá bài, nến bùng cháy lại và mưa vàng rơi.
  - Máy bật "giảm chuyển động" thì bớt chớp sáng, rung màn hình và không rung máy.
- **Chuyển động của giao diện** (22/12/2026, theo Impeccable; `src/ui/motion.ts`, `src/ui/ui.ts`, `src/style.css`). Ý chính: thứ gì người chơi nhận được đều có chỗ để về, thứ gì hiện ra cũng có nơi đi ra. Không thêm giây chờ nào: mọi thứ chạy trong thời gian đã có sẵn, nút luôn bấm được ngay.
  - Ở cửa: trăng mọc, chữ hiện theo, ánh trăng lướt qua tên game một lần. Khi cửa mở, hai cánh mang theo hai nửa hàng chữ.
  - Quạt bài chưa ai chạm thì thỉnh thoảng gợn từ đầu này sang đầu kia. Nâng một lá thì các lá bên cạnh nhường chỗ.
  - Chọn lá: một đèn lượt tắt đi, ánh sáng của nó bay vào lá bài (`Game.spendTurn`).
  - Bảng kết quả: hộp quà mở ra từ giữa, mã hiện từng ký tự; quà Hiếm trở lên có một vệt sáng lướt qua.
  - Bấm "Bốc tiếp": lá bài bay vào nút Bộ sưu tập, quà có mã bay vào nút Túi quà, tới nơi thì số trên nút mới tăng (`Game.clearReveal`). Thẻ câu chúc không có gì để cất nên đi cùng lá bài.
  - Túi quà và Bộ sưu tập mở ra từ đúng nút vừa bấm, đóng nhanh hơn lúc mở. Lá đã có chỉ vẽ mặt và lật khi cuộn tới, lá vừa trúng thì tự cuộn vào tầm nhìn. Chạm một lá thì chính tấm hình đó phóng to, quay lại thì bay về đúng ô. Nút đóng luôn đứng yên ở góc khi cuộn.
  - Máy bật "giảm chuyển động": giao diện chỉ hiện và mờ dần, không gì bay, trượt hay lặp.
  - Chỉ đổi độ mờ và vị trí, vì các cách khác làm khựng: kéo một dải màu qua chữ mất 120 ms ở khung đầu tiên. Đo ngày 22/12/2026, chip giả lập chậm gấp 4 lần: 58–60 khung hình/giây, bằng bản trước; từ lúc chọn lá tới lúc thấy quà vẫn 8,7 giây. Nặng nhất vẫn là lần đầu mở bộ sưu tập nhiều lá: 43–54 hình/giây tùy lúc máy rảnh hay bận, ngang bản trước.
- Bảng kết quả: độ hiếm và nhãn "Lá mới" cùng một hàng, tên lá bài (Việt/Anh), từ khóa, lời đọc của phù thủy (sáng dần theo giọng), rồi thẻ quà gồm món quà, mã voucher (chạm để sao chép, có dấu xác nhận) và hạn dùng.
- Vòng lặp giữ chân người chơi: lượt theo ngày với đồng hồ đếm ngược, quà "+1 lượt", thanh *Năng lượng vũ trụ* (bảo đảm quà Hiếm), *Bộ sưu tập* 22 lá (ưu tiên ra lá chưa có), *Túi quà* với quà sưu tầm ở mốc 7, 14, 22 lá: vòng tròn quanh món quà đầy dần, ghi còn mấy lá và kho còn mấy phần. Lá bài vừa đủ mốc thì bảng kết quả báo ngay, nút Túi quà sáng viền vàng cho đến khi nhận.
- Âm thanh tự tổng hợp bằng WebAudio: nhạc nền huyền bí (Rê thứ, harp/pad/celesta), tiếng vỡ phong ấn, nhịp tim, riser, lật bài, quà. Có nút tắt tiếng.
- Bố cục dọc cho điện thoại và bố cục ngang cho máy tính. Trên điện thoại, lúc phá phong ấn camera tiến lại gần: gương mặt phù thủy ở nửa trên, lá bài ở nửa dưới, nên thấy được cô ấy phản ứng. Khi bảng kết quả trồi lên, lá bài (cùng món quà và vầng sáng) lướt lên góc trái, phù thủy ngồi bên phải đọc lời bài.
- Tải theo thứ tự (`src/core/assets.ts`, `src/main.ts`): cánh cửa trước, rồi phòng và phù thủy. Bấm "Bước vào phòng" khi phòng chưa tải xong thì nút hiện phần trăm, và cửa chỉ mở khi phòng đã đủ hình. Ảnh mặt lá bài tải khi cần (đỡ khoảng 3 MB mỗi lần vào). Máy chủ nén JS, CSS và JSON. Đo ngày 21/12/2026 trên bản build: mỗi lần vào tải 2,4 MB (trước là 6,3 MB); phòng sẵn sàng sau 2,3 giây với 4G tốt (12 Mbps) và 7,8 giây với 4G yếu (2,5 Mbps).
- Không khựng: shader, hình và âm thanh được chuẩn bị sẵn sau màn chờ, trước khi người chơi thấy chúng (`stage.prewarm`, `stage.rehearse`, `audio.prepare`). Đo ngày 21/12/2026 trên Chrome giả lập chip chậm gấp 4 lần: 60 khung hình/giây ở mọi đoạn, kể cả cảnh Huyền Thoại. Giả lập chậm gấp 8 lần: 55–57, khựng lâu nhất 90 ms. Chưa đo trên điện thoại thật.
- Máy yếu: nếu khung hình chậm kéo dài (dưới khoảng 50 khung hình/giây), game tự giảm độ phân giải vẽ, và trả lại nếu giảm mà không nhanh hơn.
- Máy chủ quà (`server/`, Node + SQLite) và trang admin (`admin.html`):
  - quà có tỉ lệ trúng, tổng số giải và giới hạn mỗi ngày;
  - quà dự phòng khi hết quà;
  - bốc quà và phát mã ngay trên máy chủ;
  - nhân viên tra và xác nhận đổi mã;
  - thống kê lượt bốc. Ngày đã qua chỉ đếm một lần rồi nhớ lại, vì máy chủ xử lý lần lượt từng việc và trang Tổng quan mở là đếm mỗi 30 giây. Đo ngày 21/12/2026 với 2 triệu lượt bốc: một lần cập nhật từ khoảng 1,8 giây còn khoảng 0,1 giây, nên người chơi không phải chờ;
  - giao diện admin (`src/admin/`), làm lại ngày 22/12/2026 theo bố cục mẫu Paces CRM (bản "luxe") mà cửa hàng chọn: thanh trên và dải nền tím mận đậm, bốn thẻ số liệu nằm vắt qua mép dải, thẻ trắng có đường gạch đứt dưới tiêu đề, một màu nhấn đỏ san hô. Mẫu là giao diện bán có bản quyền, nên toàn bộ mã được viết riêng cho game, không lấy mã, phông chữ hay hình của mẫu. Chữ Be Vietnam Pro, Cormorant Garamond chỉ ở tên game và trang đăng nhập. Trang đăng nhập giữ lá bài phù thủy viền vàng. Màu, cỡ chữ, khoảng cách nằm trong `tokens.css` (nền sáng và tối), phần nền chung trong `base.css`, `admin.css` chỉ dùng các biến đó. Chữ đạt độ tương phản 4,5:1, ba màu của biểu đồ tròn phân biệt được với người mù màu, dùng được bằng bàn phím, nút trên màn hình cảm ứng cao ít nhất 44 px;
  - chuyển động trong trang quản trị (22/12/2026, theo Impeccable): khi nhập đúng một mã còn dùng được, món quà hiện ra từ trên xuống sau một vệt sáng vàng, như lật một lá bài; mã sai, đã đổi hoặc hết hạn chỉ hiện mờ dần. Lá bài ở trang đăng nhập lật mở một lần khi tải trang. Còn lại là chuyển động ngắn, dưới 0,3 giây: thanh đánh dấu trên menu trượt tới trang vừa chọn, trang mới hiện nhẹ, khung sửa và hộp hỏi đóng nhanh hơn lúc mở, cột biểu đồ mọc lên khi đổi 7, 14 hay 30 ngày (không mọc lại khi tự cập nhật), số liệu hôm nay tự thay đổi thì ửng đỏ một lúc. Máy bật chế độ giảm chuyển động thì không có gì di chuyển, quà chỉ hiện mờ dần và số đổi vẫn ửng màu;
  - chuyển nhà: `SEED_DATA` (từ `scripts/export_seed.mjs`) gộp lượt bốc, người chơi và số giải đã phát của máy chủ cũ vào máy chủ mới một lần duy nhất, giữ nguyên các lượt đã có ở đó.

## Còn lại / gợi ý

- Nhạc nền và hiệu ứng vẫn tổng hợp bằng code. Khóa `GOOGLE_API_KEY` nay có liệt kê model nhạc Lyria nhưng chưa thử.
- Phù thủy 3D thật: ảnh tham chiếu và prompt đã có, đang chờ mô hình GLB tạo trên web Tripo. Bản 2.5D hiện tại sẽ là phương án dự phòng.
- Tích hợp với iPOS: `docs/api-ipos-can-cung-cap.html` (và `.pdf` để gửi) liệt kê 10 API phía iPOS cần chia sẻ hoặc làm thêm. Đây là bản đề xuất 0.2 ngày 21/12/2026, theo hướng game gọi sang iPOS và iPOS tạo mã voucher; phía game chưa lập trình phần gọi này, còn chờ iPOS trả lời và MKT chốt cách tính lượt. Bản 0.1 (`tai-lieu-api-tich-hop-ipos`, hai chiều, game tự tạo mã) là bản cũ, không gửi nữa.
- Đếm lượt chơi trên máy chủ theo từng khách. Cần khách đăng nhập (số điện thoại Zalo) mới chống được việc xóa dữ liệu để có lượt mới.
- Chờ cửa hàng và MKT chốt món quà, số phần của ba mốc sưu tầm 7, 14, 22 lá (phần chạy đã xong, đang dùng quà tạm).
- Chờ MKT duyệt: thưởng chuỗi ngày chơi, thêm quà nhỏ dễ trúng (hiện khoảng 98% lượt chỉ được thẻ câu chúc), màn thể lệ và danh sách quà. Có thể thêm chia sẻ lá bài lên mạng xã hội để nhận thêm lượt.
- Chạy thử trên điện thoại thật (Android tầm thấp, iPhone) để xác nhận độ mượt và độ rung.
- **Tạm hoãn, chờ lệnh (13/11/2026): sửa theo [chính sách kiểm duyệt Zalo Mini App](https://miniapp.zaloplatforms.com/documents/zalo-mini-app-censorship-policy/?lang=vi).** Zalo không cho mở web bên ngoài qua webview, nên game phải được đóng vào chính gói Mini App (giới hạn 10 MB mỗi gói, 3 MB mỗi file; bản build hiện tại khoảng 7 MB). Việc cần làm khi bắt đầu:
  - Sơ đồ swimlane (`.archify/workflow-tich-luot-choi-20261112-110518/`): ở Bước 1, chỉ xin số điện thoại khi khách bấm chơi hoặc xem lượt, không xin ngay lúc mở; khách từ chối vẫn xem được thể lệ và danh sách quà.
  - Bộ slide quy trình mới: thêm slide "Đưa game vào Mini App", sửa Bước 1, thêm các lưu ý về chữ "trả thưởng" (chỉ dùng quà voucher), Checkout SDK nếu màn hết lượt hiện giá, và ghi ngày bắt đầu, kết thúc chương trình.
  - Bộ slide cũ: bỏ phương án dự phòng "Web riêng (openWebview)".
  - Game: bỏ bộ font `.woff` trùng (0,49 MB), (tải ảnh mặt bài sau khi căn phòng đã hiện: đã xong), chạy thử trên điện thoại thật trong Zalo.
  - Giọng đọc (`public/voice`, 3,1 MB) làm gói vượt 10 MB: tải file giọng từ máy chủ game thay vì đóng vào gói, hoặc giảm bitrate.

## Quay video kiểm tra

Khi `npm run dev` đang chạy:

```bash
node scripts/capture.mjs shots              # ảnh các khoảnh khắc chính → screenshots/shots
node scripts/capture.mjs video --rarity legendary --rhythm stubborn   # video có tiếng → screenshots/proof.mp4
node scripts/capture.mjs video --w 390 --h 844 --dpr 2 --rarity epic --rhythm chain --out proof-phone
node scripts/capture.mjs video --after --w 390 --h 844 --dpr 1.5   # quay tiếp: lá bài và quà bay về chỗ, mở bộ sưu tập
node scripts/capture.mjs shots --calm       # xem bản "giảm chuyển động"
node scripts/capture.mjs witch --w 1600 --h 900     # video phù thủy diễn, có khung phóng to mặt → screenshots/witch.mp4
node scripts/capture.mjs voice --card 19            # video có tiếng: lời chào, chọc, phong ấn, đọc lá → screenshots/voice.mp4
node scripts/witchlab.mjs face                      # chụp từng biểu cảm (face|body) → screenshots/witchlab
```

Trang `witchlab.html` (chỉ dùng khi phát triển) hiện riêng phù thủy ở cự ly gần để chỉnh khung rối. Thêm `&orbit=30` để nhìn lệch góc kiểm tra chiều sâu (với script: `ORBIT=30 node scripts/witchlab.mjs body`). Trong console, `window.__ov = { uLid: [1, 1, 0, 0] }` ép một biểu cảm cụ thể.

Script dùng Chrome thật có GPU, bước thời gian cố định 1/30 s (`?capture=1`). Ở chế độ `video`, script ghi lại thời điểm từng âm thanh rồi phát lại trong một trang chạy thật để thu tiếng.

## Tài nguyên

Ảnh gốc độ phân giải cao nằm trong `asset_src/` (không đưa vào git). Bản WebP dùng trong game nằm trong `src/assets/`.

| Tên | Mô tả | Kích thước trong game | Đường dẫn | Chi phí |
|---|---|---|---|---|
| 22 lá Ẩn Chính | Gouache + vàng lá, khung vàng thống nhất (tạo từ lá The Fool làm mẫu). Tên tiếng Việt vẽ đè lúc chạy | Lá 0.30×0.447 m; khi mở cao ~60% màn hình | `src/assets/cards/00–21.webp` (720×1073) | 22 × 7¢ = 1,54 $ |
| Mặt sau lá bài | Con mắt trong trăng và mặt trời | như trên | `src/assets/cards/back.webp` | 7¢ |
| Phù thủy | Áo choàng tím, nửa người, đã tách nền | Billboard cao 1,62 m | `src/assets/img/witch.webp` (1020×1300) | 10¢ |
| Căn phòng | Tranh nền cửa sổ trăng, kệ sách, nến | 2048×1143, phủ kín khung nhìn, đặt ở z = −3,4 m | `src/assets/img/room.webp` | 10¢ |
| Cánh cửa | Cửa đôi gỗ mun khắc rune | 2,0×3,0 m, chia 2 cánh | `src/assets/img/door.webp` (848×1264) | 7¢ |
| Nổi khối cánh cửa | Normal map (hoa văn vàng nổi, rune chìm), bản đồ vật liệu (vàng bóng, gỗ nhám), mặt nạ rune phát sáng | như cánh cửa | `src/assets/img/door_normal.webp`, `door_orm.webp`, `door_runes.webp` (từ `scripts/door_maps.py`) | 0 |
| Icon quà (9) | star, hourglass, ticket, giftbox, tea, envelope, crown, cake, crystal (đã tách nền) | 72 px trong bảng; ~0,14 m trong cảnh | `src/assets/icons/*.webp` (384×384) | 10¢ |
| Ảnh quà theo bộ phân bổ (12) | bottle, woven-bag, teddy, notebook, keychain, bracelet, topping, upsize, discount, buy2get1, bogo, wishcard (đã tách nền, cùng phong cách bộ icon cũ) | 72 px trong bảng; ~0,14 m trong cảnh | `src/assets/icons/*.webp` (384×384); bảng gốc `asset_src/misc/gifts_kit_a.png`, `gifts_kit_b.png` | 2 × 10¢ |
| Chiều sâu phù thủy | Bản đồ độ sâu (trắng = gần): phồng theo dáng người, mặt hình bầu dục, hai bàn tay nhô ra | 510×650, đọc trong shader | `src/assets/img/witch_depth.png` (từ `scripts/witch_depth.py`) | 0 |
| Phù thủy tư thế chữ T | Ảnh tham chiếu toàn thân để tạo mô hình 3D trên Tripo | — (chưa dùng trong game) | `asset_src/witch3d/witch_tpose_clean.png` | 10¢ |
| Âm thanh | Nhạc nền và hiệu ứng tổng hợp bằng WebAudio | vòng lặp 8 ô nhịp, 72 BPM | `src/audio/audio.ts` | 0 |
| Giọng phù thủy (47 câu) | Gemini TTS `gemini-2.5-flash-preview-tts`, giọng Erinome (cô gái trẻ giọng Bắc, nói nhanh): 22 lời đọc lá bài và 25 câu thoại. Lời lấy từ `src/data/tarot.ts` và `src/data/lines.ts` | MP3 mono 24 kHz, 48 kbps, tổng 4,3 phút, 1,7 MB; tải khi cần | `public/voice/*.mp3` và `manifest.json` (từ `npm run voice`); các bản thử giọng trong `asset_src/voice/` | ≈ 0,35 $ cho bản đầu (ước tính), ≈ 0,46 $ cho bản giọng Vindemiatrix thu trước đó, dưới 0,2 $ cho bản rút gọn tháng 12/2026 (ước tính) |
| Ảnh trang đăng nhập quản trị | Chụp từ chính game: phù thủy, quạt bài, cửa sổ trăng | 1200×1296, cắt thành lá bài 2:3 viền vàng (dải ngang trên cùng ở điện thoại) | `src/assets/img/admin_login.webp` | 0 |
| Texture thủ tục | Phong ấn, vòng ma thuật, tia sáng, dấu bốn nguyên tố, con số La Mã, khăn nhung, tường đá | — | `src/scene/textures.ts` | 0 |

**Tổng chi phí tạo tài nguyên: ≈ 3,09 $.**

# xdev-draw

[English](README.md) · **Tiếng Việt**

Trình vẽ sơ đồ thiết kế hệ thống: canvas SVG tự dựng, AI vẽ qua Claude Code CLI hoặc Codex CLI
(dùng gói subscription đã đăng nhập trên máy, không cần API key), xuất PNG 4K / 8K và SVG.

## Chạy

```
npm install
npm run dev        # web: http://127.0.0.1:5317, server local: 127.0.0.1:4317
```

Bản build: `npm run build` rồi `npm start`, mở http://127.0.0.1:4317.

Cần có lệnh `claude` và/hoặc `codex` trên PATH và đã đăng nhập. Không có CLI thì vẫn vẽ tay và xuất ảnh được.

## Bản web công khai: https://draw.xdev.asia

GitHub Pages, build lại mỗi lần push lên `main` bằng [.github/workflows/pages.yml](.github/workflows/pages.yml)
(script [scripts/build-pages.mjs](scripts/build-pages.mjs)).

- Editor chạy hoàn toàn trong trình duyệt: vẽ tay, thư viện node và icon, Run flow với giọng của trình duyệt, mở
  `.xdraw.json` / `.drawio`, xuất PNG / SVG.
- AI, thư mục làm việc và giọng Piper bị ẩn (cờ build `VITE_XDRAW_STATIC=1`, xem [src/env.ts](src/env.ts)). AI chạy bằng
  CLI đã đăng nhập trên máy người dùng, nên trang công khai không có AI; tab AI vẽ chỉ cách cài bản chạy trên máy.
- Trang có sẵn bộ cài, tải bản local từ chính trang (`download/xdev-draw-local.tar.gz`):
  `irm https://draw.xdev.asia/install.ps1 | iex` (Windows) hoặc `curl -fsSL https://draw.xdev.asia/install.sh | bash`.
- Tên miền: bản ghi DNS `CNAME draw → xdev-asia.github.io`, custom domain đặt ở Settings → Pages của repo.
- Build thử trên máy: `SITE_URL=https://draw.xdev.asia npm run build:pages`, kết quả ở `dist/`.

## Cách hoạt động

- AI không vẽ pixel và không đặt tọa độ. Nó trả về một JSON mô tả nội dung và cấu trúc
  (node, nhóm, kết nối, mức nhấn). App tự đo chữ, sắp xếp bằng ELK và vẽ ra SVG. Hợp đồng nằm ở `server/prompt.ts`.
- Server local (`server/`) chỉ nghe trên 127.0.0.1, chạy CLI trong một thư mục tạm trống, tắt hết tool của CLI.
  Chỉ trang do chính server đó phục vụ (và Vite dev, cổng 5317) được gọi API; trang trên cổng localhost khác bị từ chối.
- CLI chạy ở chế độ khoá ([server/ai.ts](server/ai.ts)):
  - Claude: `--tools ""`, `--strict-mcp-config`, `--disable-slash-commands`, `disableAllHooks`.
  - Codex: tắt `shell_tool`, `unified_exec`, `view_image`, hook, plugin, app, browser, computer use, web search, và mọi MCP
    server khai báo trong `~/.codex/config.toml` (MCP chạy ngoài sandbox nên đọc ghi được mọi thứ).
  - Server hỏi `codex features list` để chỉ tắt cờ mà bản Codex đó có.
  - Nhờ vậy người dùng bản hub không thể bảo Codex đọc file trên máy chạy agent.
- Mọi thứ nạp từ ngoài vào (file `.xdraw.json`, clipboard, localStorage, mẫu) đi qua [src/clean.ts](src/clean.ts):
  - icon AI vẽ chỉ còn hình cơ bản;
  - ảnh chỉ nhận `data:image/…`;
  - trường lạ bị bỏ.

  Bản build còn có Content-Security-Policy chặn script lạ.
- Ảnh xuất được dựng lại từ vector ở đúng kích thước đích, font IBM Plex (có tiếng Việt) nhúng sẵn.

## Claude, Codex và Mix

- **Claude / Codex**: một model vẽ.
- **Mix**: một model vẽ nháp, model kia nhận ảnh render của bản nháp cùng JSON, liệt kê điểm sai rồi trả bản đã sửa.
  Bấm dòng phân vai để đổi ai vẽ, ai review. Mỗi bước là một lần hoàn tác.
- **AI review**: chỉ chạy bước review trên sơ đồ đang có trên canvas (kể cả sơ đồ vẽ tay). Ô yêu cầu có thể để trống.

Tài khoản, model và effort được đọc từ CLI trên máy (`GET /api/providers`):

- Claude: `claude auth status` cho tài khoản và gói, `settings.json` trong `CLAUDE_CONFIG_DIR` (hoặc `~/.claude`) cho model mặc định.
  Claude CLI không có lệnh liệt kê model, nên app đưa ra các alias `opus`, `sonnet`, `haiku`.
- Codex: `codex login status`, `config.toml` cho model và effort mặc định, `models_cache.json` cho danh sách model mà
  Codex đã tải về cho tài khoản này. Thư mục là `CODEX_HOME` hoặc `~/.codex`.

Để "CLI · …" thì app không truyền model, CLI dùng đúng cấu hình của bạn.

## Tự host một hub dùng chung

Một nhóm có thể dùng chung một server: ở chế độ hub (`XDRAW_MODE=hub`) server phục vụ giao diện và chuyển việc AI cho
một **agent**. Agent chạy trên một máy đã đăng nhập `claude` / `codex`, tự kết nối ra hub qua WebSocket (máy đó không
cần mở cổng). Hub không có đăng nhập, nên chỉ đặt trong mạng riêng.

```
docker build -t xdev-draw .
docker run -d -p 8080:8080 -e XDRAW_AGENT_TOKEN=<ít nhất 24 ký tự ngẫu nhiên> -v xdraw-tts:/tts xdev-draw
```

- Chỉ chạy một bản: agent giữ một WebSocket tới một server.
- Đặt sau proxy TLS của bạn; script cài mà hub phát (`/install.ps1`, `/install.sh`) tải gói từ chính địa chỉ của hub.
- Token không đưa vào repo (biến môi trường hoặc secret); agent đọc cùng token đó.

Trên máy agent:

```
npm run agent      # đọc XDRAW_HUB và XDRAW_AGENT_TOKEN từ .env.agent
```

Cho agent tự chạy khi đăng nhập Windows, chạy ẩn, tự khởi động lại nếu bị crash:

```
npm run agent:autostart          # thêm "xdev-draw agent.vbs" vào thư mục Startup và chạy luôn
npm run agent:autostart:remove   # gỡ và dừng agent
```

- Agent chạy `node server/agent.ts` (cần Node 22.18+) qua `scripts/agent-loop.ps1`.
- Log ở `%LOCALAPPDATA%\xdev-draw-agent\agent.log`; quá 5 MB thì đổi tên thành `agent.log.old` và ghi file mới.
- Vòng lặp dừng khi agent thoát có chủ ý: mã 0 là máy khác đã thay chỗ, mã 2 là thiếu `.env.agent`.

- Agent tắt (máy ngủ, mất mạng) thì trang báo "Máy chạy AI đang offline"; vẽ tay và xuất ảnh vẫn dùng được.
- Mỗi lúc chỉ một agent. Agent mới kết nối thì agent cũ bị ngắt và dừng hẳn.
- Mọi người dùng hub đều chạy AI bằng tài khoản CLI của máy agent (kiểm tra gói của bạn có cho phép không). Hub không
  hiện email của tài khoản đó.
- Skills lấy theo hub (thư mục `skills/` trong image), không theo máy agent.
- `.env.agent` (và mọi cấu hình deploy) không đưa vào git; lộ token thì tạo token mới (32 byte ngẫu nhiên) cho cả hub
  và agent.

## Skills

Mỗi skill là một thư mục trong `skills/` chứa `SKILL.md`. Nội dung được ghép vào system prompt khi skill được bật
trong khung AI. Sửa file là có hiệu lực ngay ở lần vẽ kế tiếp, không cần khởi động lại.

Các skill có sẵn phủ những loại sơ đồ solution architect vẽ nhiều nhất:

| Skill | Vẽ gì |
|---|---|
| C4 Context | hệ thống của mình ở giữa, người dùng và các hệ thống xung quanh |
| Kiến trúc hệ thống | container: client, cổng vào, service, dữ liệu, hệ thống ngoài |
| Triển khai & hạ tầng | region, VPC, subnet, cluster, dịch vụ managed, đường mạng |
| Luồng dữ liệu | từ nguồn qua ingest, xử lý tới lưu trữ và nơi dùng |
| Luồng tương tác | một kịch bản thành các bước đánh số (C4 dynamic); "Tạo flow từ nhãn đánh số" biến nó thành Run flow |
| Kiến trúc hướng sự kiện | producer, topic, consumer, DLQ, outbox, saga, thứ tự |
| Bản đồ tích hợp | mỗi hệ thống một ô và cách từng cặp tích hợp (API, sự kiện, file, ETL) |
| Mạng & vùng bảo mật | Internet, DMZ, vùng ứng dụng, dữ liệu, quản trị; firewall, dải IP, cổng mở |
| HA & DR | các site cạnh nhau, năng lực dự phòng, nhân bản và độ trễ, failover, RTO/RPO |
| Lộ trình chuyển đổi | một trạng thái chuyển tiếp: hệ cũ và mục tiêu, chia traffic, đồng bộ dữ liệu, rollback |
| Mô hình mối đe dọa | DFD với ranh giới tin cậy nét đứt và các mối đe dọa STRIDE chính thành ghi chú |
| Nét người vẽ, Sẵn sàng review, Bố cục gọn | cách vẽ: không lộ dấu AI, điều reviewer hỏi, thứ tự để bố cục tự động đẹp |

Khi AI gợi ý flow, các skill loại sơ đồ đang bật cho nó biết kiểu bài hướng dẫn nào hợp.

```
---
title: Tên hiện trong app
description: Một dòng mô tả
kind: diagram        # diagram = loại sơ đồ, craft = cách vẽ
default: false       # true = bật sẵn
---
Hướng dẫn cho model (nên viết tiếng Anh, ngắn, dạng quy tắc).
```

Phong cách hiển thị (màu, nét) nằm ở `src/themes.ts`; hình dạng node ở `src/render/SceneView.tsx`.

## Editor kiểu Figma

- Thanh công cụ dưới canvas: Move (V), Hand (H), Frame (F), Rectangle (R), Ellipse (O), Line (L), Arrow (Shift+L),
  Text (T), Note (N). Kéo để vẽ theo cỡ, nhấp để vẽ cỡ mặc định, Shift giữ tỷ lệ. Frame vẽ quanh các thành phần thì
  nhận chúng vào trong. Nhấp đúp vào chỗ trống để viết chữ.
- Line/Arrow: đầu dây thả lên một thành phần thì gắn vào nó, thả ra chỗ trống thì tự do. Chọn dây rồi kéo chấm tròn ở đầu
  để nối lại.
- Smart guides khi kéo (giữ Ctrl để đặt tự do). Căn và giãn đều ở tab Thuộc tính khi chọn nhiều, hoặc Alt+A/D/W/S/H/V.
- Ctrl+C / X / V / D, Ctrl+G và Ctrl+Shift+G, Ctrl+] / Ctrl+[ (Shift: lên trên cùng / xuống dưới cùng),
  Ctrl+Shift+L khóa, Ctrl+Shift+H ẩn. Chuột phải mở menu.
- Thêm node bằng chuột phải: ở chỗ trống chọn "Thêm node…" (node đặt đúng chỗ bấm, bấm trong một nhóm thì vào nhóm đó);
  trên một node chọn "Thêm node nối tiếp…" (node mới đặt sau nó theo chiều đọc của trang, nối sẵn mũi tên, các node thêm
  sau toả ra không chồng nhau). Phím Tab khi đang chọn một node mở thẳng bảng này. Gõ để tìm, Enter thêm kết quả đầu
  tiên, mũi tên để đi giữa các ô; sau khi thêm, tên node mở sẵn để gõ. Mẫu dùng gần đây hiện trên cùng.
- Cột trái: Layers (trang, cây layer, ẩn/khóa, đổi tên) và Thư viện. Tab Thuộc tính có X/Y/W/H, cỡ chữ, căn chữ, độ đậm.
- Nhiều trang trong một tài liệu; Lưu ghi cả tài liệu vào một file `.xdraw.json`.
- Tiếng Việt và tiếng Anh: chọn ở thanh trên cùng. Thông báo của server theo ngôn ngữ của giao diện.

## Kéo thả và nhập

- Thả lên canvas (hoặc nút Mở): `.xdraw.json` và `.drawio` thành các trang mới, ảnh thành node ảnh, PDF vào khung AI.
  Ctrl+V dán ảnh chụp màn hình hoặc chữ.
- Khung AI, mục "Review sơ đồ có sẵn": thả ảnh hoặc PDF sơ đồ vẽ ở chỗ khác. AI liệt kê lỗi thiết kế rồi vẽ lại thành sơ đồ
  chỉnh sửa được ở một trang mới.

## Đọc sơ đồ: số bước, chú giải, phụ đề

Những gì sơ đồ tham chiếu của AWS, Azure, Google và sơ đồ C4 làm để một bức hình tự đọc được, kể cả ảnh xuất:
- **Số bước:** nút # cạnh một flow (tab Thuộc tính khi không chọn gì) đặt một vòng tròn đánh số lên từng kết nối của flow
  và liệt kê các bước dưới sơ đồ ("3 Kong → Checkout API · kiểm tra token"). Bấm # ở flow "Tự động" thì flow được lưu
  thành bản riêng trước. Nhãn mũi tên bắt đầu bằng số ("1 · POST /orders", "2, 4 · reserve, commit", "3a · …") thành
  flow bằng nút **Tạo flow từ nhãn đánh số**.
- **Chú giải:** "Hiện chú giải các ký hiệu đang dùng" chỉ liệt kê những gì trang có dùng: mũi tên gọi trực tiếp và bất
  đồng bộ, hệ thống bên ngoài, ranh giới nét đứt, trọng tâm, rủi ro, bối cảnh, ghi chú.
- **Phụ đề:** loại sơ đồ và phạm vi dưới tiêu đề ("Container view · Checkout"). AI tự điền.
- **Ranh giới tin cậy:** AI có thể vẽ nhóm nét đứt cho ranh giới tin cậy hoặc phần dự kiến; skill mô hình mối đe dọa dùng
  cách này.
- **Không chỉ dựa vào màu:** rủi ro có viền dày hơn và dấu "!"; màu cảnh báo của theme Paper là đỏ sẫm, vẫn tách khỏi màu
  cam nhấn với người mù màu đỏ-lục; viền nhóm đạt tương phản 3:1 ở mọi theme. Nhóm ngoài cùng có nền nhạt để các vùng
  của trang nổi rõ.

## Run flow

Nút **Run flow** (phím P) ở thanh công cụ: một chấm chạy dọc các mũi tên, từng bước một. Phần đã qua sáng, phần chưa tới
mờ đi, có chú thích "A → B · nhãn · ghi chú". Enter chạy/dừng, ← → từng bước, Esc đóng, chọn tốc độ 0.5–2×.
Không chọn gì thì flow "Tự động" đi từ client theo chiều mũi tên. Tab Thuộc tính (khi không chọn gì) có mục Flow: "AI gợi ý
flow" đặt tên và chú thích từng bước, hoặc Shift + nhấp các kết nối theo thứ tự rồi "Lưu thành flow". Flow lưu trong file.

**Camera dẫn đường** (nút tiêu điểm trên trình phát, bật sẵn và được nhớ): flow chạy như một bài hướng dẫn. Mở đầu là toàn
cảnh sơ đồ, rồi camera bay vào từng bước sao cho hai đầu và mũi tên lấp đầy khoảng giữa thanh trình phát và phụ đề; bước
kế tiếp ở xa thì lùi ra trên đường đi rồi mới tiến vào (smooth zoom của van Wijk & Nuij). Chấm chạy, lời đọc và bộ đếm giờ
chờ camera tới nơi. Hết bước cuối thì lùi ra toàn cảnh; đóng trình phát thì trở về góc nhìn trước đó. Lăn chuột hoặc kéo
canvas khi camera đang bay thì trả quyền điều khiển cho bạn; máy bật chế độ giảm chuyển động thì camera nhảy thẳng.

**Trình chiếu** (nút cạnh Run flow, Shift+P, hoặc nút phóng to trên trình phát): flow thành một bài thuyết trình toàn màn hình.
- Editor lui vào sau: ẩn panel, thanh công cụ và lưới, trang chuyển sang toàn màn hình, canvas chỉ còn kéo để xem.
- Mở đầu là thẻ tiêu đề với tên sơ đồ và số bước, trong lúc sơ đồ dựng dần lên: node hiện từ trái sang phải, rồi mũi tên
  tự vẽ ra.
- Mỗi bước được rọi đèn: hai đầu và mũi tên sáng rõ, bước trước sáng một nửa, phần còn lại mờ hẳn. Một vệt sao chổi phát
  sáng chạy dọc mũi tên, node đích nháy một vòng khi tới. Camera luôn dẫn đường.
- Thanh tiến độ ở trên cùng có một đoạn cho mỗi bước. Bộ điều khiển ẩn đi, chỉ hiện khi rê chuột.
- Hết bước cuối là thẻ kết thúc với Xem lại và Thoát. Esc (hoặc thoát toàn màn hình) kết thúc trình chiếu, trả lại editor
  và góc nhìn trước đó.
- Màu theo theme của sơ đồ. Theme **Midnight** (nền xanh đêm, card và mũi tên phát sáng nhẹ) hợp với máy chiếu và phòng
  tối.

Khi AI vẽ xong cũng có hiệu ứng dựng dần này, nên sơ đồ mới hiện ra từ từ thay vì bật ra một lần.

Phụ đề và giọng đọc:
- Nút **CC** hiện lời thuyết minh của từng bước thành phụ đề dưới canvas. Nút loa đọc thành tiếng; khi bật giọng, bước sau
  chờ đọc xong câu trước.
- "AI gợi ý flow" viết sẵn lời cho mỗi bước; nút bút chì cạnh một flow mở chỗ sửa lời từng bước. Bước chưa có lời thì dùng
  câu tự sinh ("Kong gửi tới Checkout API: …").

**Ngôn ngữ và giọng đọc** (hàng thứ hai của trình phát khi bật loa):
- **Ngôn ngữ đọc**:
  - "theo chữ của từng câu": nhận ra tiếng Việt, tiếng Anh, Trung, Nhật, Hàn, Nga… theo chữ viết.
  - Hoặc chọn hẳn một ngôn ngữ. Câu tự sinh có sẵn bản tiếng Việt và tiếng Anh. Lời đang ở ngôn ngữ khác thì hiện nút
    **"AI dịch lời đọc sang …"**: AI dịch cả flow, bản dịch lưu trong file (`steps[].says.<mã>`), bản gốc giữ nguyên.
    Sửa lời một bước thì bản dịch của bước đó bị bỏ.
- **Giọng**: hai loại.
  - Giọng [Piper](https://github.com/rhasspy/piper) (neural, MIT, chạy offline) do chính server xdev-draw đọc:
    - 63 giọng cho 36 ngôn ngữ, có tiếng Việt (`vi_VN-vais1000-medium`). Danh mục ở `server/tts-voices.json`.
    - Chọn một giọng là tải về (~63 MB, một lần, kiểm tra md5). Engine ~25 MB tải lần đầu, kiểm tra SHA-256.
    - Lưu ở `%LOCALAPPDATA%\xdev-draw\tts` hoặc `~/.cache/xdev-draw/tts` (đổi bằng `XDRAW_TTS_DIR`).
    - Có cho Windows và Linux; macOS dùng giọng hệ thống, vốn đã tốt.
  - Giọng của hệ thống/trình duyệt. Edge có HoaiMy và NamMinh, macOS có Linh.
- Không chọn giọng thì app tự lấy, theo thứ tự:
  1. giọng hệ thống loại "natural";
  2. giọng Piper đã tải;
  3. giọng hệ thống bất kỳ;
  4. tải giọng Piper mặc định của ngôn ngữ đó (lần đầu bật loa với lời tiếng Việt trên máy không có giọng Việt là tự tải).
- Trên hub:
  - Máy agent đọc giúp hub (trên laptop khoảng 0,5 giây một câu). CPU server không có AVX2 thì Piper chạy chậm hơn câu
    đọc vài lần.
  - Agent offline thì hub tự đọc bằng giọng Việt và Anh có sẵn trong image: vẫn có tiếng, nhưng mỗi câu có thể chờ vài giây.
  - Ngôn ngữ khác tải về hub khi có người chọn (tối đa 12 giọng, vào `XDRAW_TTS_DIR`), và tải về máy agent ở lần đọc đầu.
- Câu kế tiếp được tải trước trong lúc đọc câu hiện tại.

## Nhập từ draw.io

Nút Mở (thanh trên cùng) › "Nhập từ draw.io", hoặc thả file vào canvas: `.drawio`, `.dio`, `.xml` (nén hay không), `.drawio.png`
và `.drawio.svg` (bản export có kèm sơ đồ). Mỗi trang draw.io thành một trang mới. Copy hình trong draw.io (Ctrl+C) rồi Ctrl+V
vào canvas để chèn vào trang đang mở. Icon AWS, Azure, GCP, Kubernetes được nhận ra theo tên (Lambda, S3, DynamoDB, SQS,
CloudFront, ALB, EKS, Cosmos DB, Pub/Sub…) và đổi sang loại node và icon tương ứng; nhóm AWS/VPC/swimlane thành nhóm; ảnh nhúng
được giữ. Các hình khác về hình gần nhất (chữ nhật, tròn, trụ, lục giác, tài liệu), giữ màu nền, nét đứt và nhãn dây.

## Terminal

Khi AI chạy, khung AI hiện terminal theo thời gian thực: lệnh CLI đã chạy, model, phần suy nghĩ, câu trả lời đang được viết,
rồi thời gian và số token. Server trả `/api/generate` dạng NDJSON (`log` rồi `result`); hub chuyển log từ agent qua
WebSocket. Mỗi lần chạy trong lịch sử có nút mở lại terminal của nó.

## Cài bản chạy trên máy

Nút màn hình ở thanh trên cùng mở hướng dẫn. Bản web công khai (và mọi hub) đều phát script cài và gói app
(`/install.ps1`, `/install.sh`, `/download/xdev-draw-local.tar.gz`):

- Windows (PowerShell): `irm https://draw.xdev.asia/install.ps1 | iex`. Cài vào `%LOCALAPPDATA%\xdev-draw`,
  tự chạy khi đăng nhập (Startup), shortcut trên Desktop. Gỡ: `$env:XDRAW_UNINSTALL=1; irm …/install.ps1 | iex`.
- macOS / Linux: `curl -fsSL https://draw.xdev.asia/install.sh | bash`. launchd (macOS) hoặc `systemd --user` (Linux).
  Gỡ: `… | bash -s -- --uninstall`.

Cần Node.js 22.18 trở lên. App chạy ở http://127.0.0.1:4318 (đổi bằng `XDRAW_PORT`), dùng Claude/Codex CLI đã đăng nhập trên
máy đó.

**Phiên bản và cập nhật.** Mỗi bản build có số phiên bản: version trong `package.json` cộng số build là số commit của nhánh
(giống nhau dù build trên GitHub Actions, trong image của hub hay trên laptop; dev server hiện "dev"), kèm commit và ngày
build. Bản build ghi các thông tin này vào `version.json` cạnh app; nút màn hình ở thanh trên cùng hiện chúng.

Bản cài trên máy tự cập nhật ([server/update.ts](server/update.ts)):
- Bộ cài ghi nguồn cài vào `install.json`. App kiểm tra `version.json` của nguồn đó lúc khởi động (sau 20 giây) và mỗi 6 giờ.
- Có bản build mới hơn thì chạy lại bộ cài của nguồn đó ở chế độ cập nhật: không mở trình duyệt, gói tải về được đối chiếu
  sha256 trong `version.json` (không khớp thì không đổi gì), rồi khởi động lại app. Trên Windows chạy qua `wscript` như
  launcher trong Startup; dưới systemd qua `systemd-run`, để dừng service không dừng luôn bản cập nhật. Log ở `update.log`
  cạnh app.
- **Tự động** (mặc định): cập nhật khi không có lượt AI nào đang chạy, rồi trang báo "Đã cập nhật lên …" kèm nút tải lại.
  Tắt (Phiên bản và cập nhật → "Tự động cập nhật"): trang báo có bản mới, có nút **Cập nhật ngay** và chấm báo trên nút
  màn hình.
- Thiết lập nằm ở `settings.json` cạnh thư mục app nên giữ nguyên qua các lần cập nhật. Chạy lại lệnh cài cũng là cập nhật;
  bản cài từ trước khi có tính năng này cần chạy lại lệnh cài một lần.

## Thư mục làm việc

Tab **Thư mục** ở cột trái (chỉ khi chạy app trên máy hoặc trong VS Code): mở một repo code hoặc thư mục tài liệu.
- **Chọn chỗ lưu** (bản chạy trên máy): lần Ctrl+S đầu tiên của sơ đồ chưa có file, "Lưu thành…" (Ctrl+Shift+S) và
  "Sơ đồ mới…" (menu Lưu ở thanh trên cùng, hoặc nút + ở tab Thư mục) mở hộp thoại lưu:
  - đi tới thư mục bất kỳ trên máy (gõ đường dẫn, nút thư mục làm việc, thư mục nhà, ổ đĩa, hoặc lên xuống từng cấp),
    tạo thư mục mới ngay tại đó, đặt tên file (tự thêm `.xdraw.json`; bấm vào sơ đồ có sẵn để dùng lại tên);
  - đường dẫn đầy đủ hiện ra trước khi lưu;
  - thư mục nằm ngoài thư mục làm việc sẽ thành thư mục làm việc (server chỉ ghi bên trong nó), hộp thoại báo trước;
  - sau đó Ctrl+S lưu thẳng vào file đó; vẫn có nút "Tải file về thay vì lưu vào thư mục".
- Mở `.drawio` từ thư mục thì lưu thành `.xdraw.json` cạnh nó. Xuất › "Vào thư mục làm việc" ghi SVG/PNG cạnh file sơ đồ
  để nhúng vào Markdown.
- Không bao giờ ghi đè file khác mà không hỏi:
  - Lưu đè lên sơ đồ có sẵn thì hỏi trước; chọn Không thì file giữ nguyên.
  - Sơ đồ chưa phải là file đó (bản sao từ draw.io, sơ đồ mới) thì hộp thoại gợi ý tên trống (`ten-2.xdraw.json`) nếu
    tên đã có.
  - "Sơ đồ mới" trùng tên thì báo lỗi, không ghi gì.
  - Các lần lưu xếp hàng lần lượt. Lần lưu nào xong muộn sau khi đã mở file khác thì không đụng vào file mới.
- Trong VS Code thư mục làm việc cố định: hộp thoại chỉ đi trong workspace.
- Khung AI có ô **"Đọc code và tài liệu trong …"**:
  - Claude chạy với `Read`, `Grep`, `Glob`, chỉ nạp cài đặt của người dùng, không chạy hook nào.
  - Codex chỉ giữ shell trong sandbox `read-only`; MCP server, plugin và hook đều tắt.
  - Terminal hiện từng file AI đọc. Mất 1 đến 4 phút.
- Server chỉ ghi `.xdraw.json`, `.svg`, `.png` vào thư mục. Nó không cho đọc/ghi ra ngoài thư mục, kể cả qua symlink/junction hay
  tên file có `:` (NTFS stream).
- Mỗi lần gọi gửi kèm thư mục mà cửa sổ đang mở. Một cửa sổ khác đã đổi thư mục thì server trả 409 thay vì ghi nhầm chỗ.
- Hub và bản web công khai không có thư mục.

## Tài khoản và đồng bộ cloud

Đăng nhập bằng **xDev ID** (nút ở cuối thanh trên cùng) để lưu sơ đồ lên cloud và mở lại ở máy khác. Dùng được trên
bản web công khai và app cài trên máy; VS Code và hub chưa có.
- **Ai đăng nhập được:** tài khoản đã được cấp quyền dùng xdev draw ở id.xdev.asia (quản trị viên cấp ở trang Ứng dụng).
  Cứ 14 ngày xDev ID xác nhận lại quyền một lần: đăng nhập lại, mất vài giây nếu phiên xDev ID còn sống. Trong lúc đó
  thay đổi vẫn chờ trên máy.
- **Lưu:** trên bản web, Ctrl+S đưa sơ đồ đang mở lên cloud với tên là tiêu đề; trong app, menu Lưu có "Lưu sơ đồ này lên
  cloud". Từ đó sơ đồ tự lưu lên cloud ngay sau mỗi thay đổi. Nhãn cạnh tiêu đề cho biết Đã lưu / Đang lưu… / Chờ đồng bộ
  / Mất mạng.
- **Không bao giờ ghi đè:** mỗi lần lưu nêu phiên bản nó bắt đầu từ đó. Nếu máy khác đã lưu chen vào giữa, bản của bạn được
  giữ thành một sơ đồ mới ("tên (bản sửa lúc 14:33 2/12)") và có thông báo.
- **Mất mạng:** thay đổi nằm trong trình duyệt, có mạng lại thì tự đẩy lên.
- **Tab Thư mục › Cloud:** các sơ đồ của tài khoản (mở, tạo mới, đổi tên, xóa) và dung lượng đã dùng (500 sơ đồ, mỗi sơ đồ
  10 MB, tổng 200 MB).
- **Thư viện:** các mẫu trong "Của tôi" cũng đi theo tài khoản.
- **App cài trên máy:** "Đăng nhập" mở trang web trong trình duyệt, trang này hỏi "Liên kết app trên máy" trước. Sau đó
  trang trao cho app một mã dùng một lần ngay trên địa chỉ của app (`http://127.0.0.1:<port>`, có PKCE). App giữ token
  trong `%LOCALAPPDATA%\xdev-draw\cloud.json` (`~/.config/xdev-draw/cloud.json`), chỉ bạn đọc được; trang editor không
  bao giờ thấy token. Đăng xuất thì token cũng hết hiệu lực trên cloud.

**Cách chạy** (`cloud/`): một Cloudflare Worker trên `draw.xdev.asia/api/*`, đứng trước bản web tĩnh, cùng D1 (tài khoản,
phiên, sơ đồ). Nội dung sơ đồ vào R2 khi có bucket `BLOBS`, không thì nằm trong D1, chia thành từng phần dưới giới hạn
2 MB mỗi dòng. Đăng nhập theo OpenID Connect với xDev ID: authorization code có PKCE, là
client có secret, secret để trong Wrangler secret. Phiên là cookie `HttpOnly`, `SameSite=Lax`, và mọi thao tác ghi bằng
cookie phải đến từ chính trang web.

Tự chạy một bản riêng:
1. Ở id.xdev.asia › Ứng dụng, tạo client với redirect URI `https://<host của bạn>/api/auth/callback`, rồi cấp quyền cho
   những người sẽ dùng.
2. Tạo nơi lưu và secret:
   ```sh
   cd cloud && npm ci
   npx wrangler d1 create xdev-draw          # chép database_id vào wrangler.jsonc
   npx wrangler r2 bucket create xdev-draw-docs   # tùy chọn; rồi bỏ comment r2_buckets trong wrangler.jsonc
   npm run migrate
   npx wrangler secret put OIDC_CLIENT_SECRET
   ```
3. Đặt `OIDC_CLIENT_ID` trong `wrangler.jsonc` (và `SITE_ORIGIN`, route nếu dùng host khác), rồi `npm run deploy`.

- Khi chưa có client, Worker trả `cloud: false` và editor không hiện nút đăng nhập.
- `ALLOW_EMAILS` cho các email trong danh sách vào mà không cần cấp quyền: lối vào của chủ dự án lúc đang cài đặt.
- App cài trên máy gọi tới `XDRAW_CLOUD` (mặc định `https://draw.xdev.asia`).

## VS Code

Cài **xDev Draw** (`xdev-asia.xdev-draw`) từ VS Code Marketplace hoặc Open VSX, hoặc tự build: `npm run build:vscode` tạo
`vscode/xdev-draw.vsix`, cài bằng `code --install-extension vscode/xdev-draw.vsix`.

Phát hành qua [.github/workflows/vscode.yml](.github/workflows/vscode.yml), cấu hình giống extension xDev AI: mỗi lần push
và pull request đều build VSIX (artifact của lần chạy); tag `vX.Y.Z` trùng version trong `vscode/package.json` thì đẩy lên
VS Code Marketplace (Trusted Publishing, không cần token), Open VSX (secret `OVSX_PAT`, không có thì dùng Trusted
Publishing) và GitHub Release (release notes lấy từ mục của version đó trong `vscode/CHANGELOG.md`). Phát hành: tăng
version, thêm mục changelog, commit, rồi `git tag vX.Y.Z && git push origin vX.Y.Z`.
Mở `*.xdraw.json` là hiện editor (tự lưu vào file); `.drawio` mở bằng "Open With… › xDev Draw". Lệnh: "xDev Draw: New diagram",
"xDev Draw: Draw the architecture of this workspace with AI". Extension chạy server bằng Node có sẵn của VS Code
(`ELECTRON_RUN_AS_NODE`), thư mục làm việc là workspace, AI dùng CLI đã đăng nhập trên máy.

Editor nằm trong một khung lồng trong webview, mà VS Code chỉ nhận phím từ chính webview. Vì vậy các phím tắt editor không
dùng (Ctrl+Shift+P, F1, Ctrl+P, Ctrl+W, Ctrl+Tab, Ctrl+B, Ctrl+J, Ctrl+`, Ctrl+Shift+E/F/X, Ctrl+, …) được chuyển lên
extension và chạy lệnh VS Code tương ứng ([src/embed.ts](src/embed.ts), bảng `KEYS` trong `vscode/extension.js`). Phím tự
gán lại trong VS Code thì không theo được.

## Bộ icon

`src/xicons.ts` là bộ 159 icon do Codex vẽ theo nét của xdev-ui (lưới 24, nét 1.75): các loại node, client, mạng,
hạ tầng và cloud (region, VPC, subnet, cluster, replica, shard, registry…), compute, dữ liệu, messaging, bảo mật,
quan sát, phát triển (repo, build, test, deploy…), thiết bị (laptop, POS, ATM, camera, cảm biến…), AI và nghiệp vụ.
Vẽ thêm hoặc vẽ lại: thêm mô tả vào `scripts/gen-icons.mjs` rồi chạy `node scripts/gen-icons.mjs ten-icon,ten-khac`
(`XICONS_OUT` đổi chỗ lưu bản nháp, mặc định `scripts/icons-raw/`), duyệt bản nháp rồi chép vào `src/xicons.ts`, và cập
nhật danh sách `ICONS` trong `server/prompt.ts` để AI dùng được. Trong app, bộ chọn icon có nút "Codex vẽ icon" để vẽ
icon riêng cho một node.

## Thư viện node và custom

- Cột bên trái là thư viện: khoảng 160 mẫu chia theo nhóm (client, mạng, hạ tầng và cloud, compute, dữ liệu, messaging,
  bảo mật, quan sát, phát triển, thiết bị, AI, nghiệp vụ, hình khối). Gõ để tìm (không cần dấu, gõ tên sản phẩm như
  kafka, postgres, redis cũng được), bấm để thêm vào giữa màn hình, hoặc kéo thả vào đúng chỗ (thả vào một nhóm thì
  node thuộc nhóm đó). Danh sách mẫu nằm trong `src/library.ts`.
- Tab Thuộc tính, mục Kiểu: hình dạng (bo góc, vuông, viên thuốc, trụ, lục giác, tài liệu, tròn), màu (8 màu pha theo
  theme hoặc mã màu tự chọn), viền liền hay đứt, icon tìm trong toàn bộ ~1.500 icon Lucide, không icon, hoặc tải logo
  lên (thu về 128 px, lưu luôn trong sơ đồ). "Màu icon" đổi riêng màu icon (cùng 8 màu hoặc mã màu tự chọn); để mặc
  định thì icon theo màu node. Chọn nhiều node thì đổi kiểu cho tất cả cùng lúc.
- Nhóm cũng có icon: mẫu Region, VPC, Subnet ở mục Hạ tầng và cloud hiện icon cạnh tên nhóm, như sơ đồ cloud. Chọn icon
  cho bất kỳ nhóm nào ở tab Thuộc tính.
- "Lưu làm mẫu" đưa node đang chọn vào mục Của tôi của thư viện (lưu trong trình duyệt).
- "Loại" quyết định ý nghĩa của node và là thứ AI đọc; kiểu chỉ là cách vẽ. Khi AI sửa sơ đồ, node nó giữ lại vẫn giữ
  kiểu bạn đã chỉnh.

## Phím tắt

Space + kéo: di chuyển canvas · Ctrl + lăn chuột: zoom · Shift+1: vừa màn hình · nhấp đúp hoặc Enter: đổi tên ·
Tab: thêm node nối tiếp · Ctrl+S: lưu · Ctrl+Shift+S: lưu thành · Ctrl+Z / Ctrl+Shift+Z · Ctrl+D: nhân bản · Delete: xóa ·
phím mũi tên: nhích 1 px (Shift: 10 px) · P: Run flow · Shift+P: trình chiếu.

## License

[Apache License 2.0](LICENSE).

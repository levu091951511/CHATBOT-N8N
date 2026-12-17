# Internal Chatbot Basic v2.1.0 — tài liệu trực tiếp, không vector DB

Bản rút gọn của v2.0 RAG. Giữ widget.js, gateway, n8n, PostgreSQL đang có và task runner. Không có rag-db, rag-api, embedding hay pgvector. Đọc file vào ngữ cảnh của AI từ thư mục host, cập nhật file là yêu cầu tiếp theo đọc nội dung mới. Có 2 template chat (chọn 1).

## Kiến trúc / cổng

| Container | Nhiệm vụ | Cổng host mặc định |
|---|---|---|
| postgres | DB metadata n8n, có thể lưu chat memory | Không publish |
| n8n | Workflow webhook + AI Agent + Chat Memory | 127.0.0.1:5678 |
| task-runners | JavaScript Code node | Không publish |
| chatbot-widget | Widget, gateway, đọc tài liệu trong cùng container | 127.0.0.1:8080 |

Gateway có listener đọc tài liệu 8090 nội bộ, KHÔNG map port ra host. Không có container mới; parser Python chạy bên trong container gateway. Kết nối n8n -> http://chatbot-widget:8090/internal/knowledge?botId=...; browser chỉ được dùng /widget.js và /api/chat, không gọi reader qua port 8080. Thư mục knowledge mount read-only. Cả n8n và gateway cần nằm trên cùng mạng Docker application; n8n cần ra internet nếu dùng Gemini.

## 1. Deploy lần đầu hoặc thay bản cũ

Cần Docker Engine/Docker Desktop + Docker Compose v2, internet pull image và gói pypdf khi build.

**Nếu đang dùng v1.2/v2.0**: dừng bản cũ trong thư mục của nó bằng `docker compose down` (không -v nếu muốn giữ dữ liệu). Copy nguyên file .env cũ vào thư mục mới trước khi chạy. Các giá trị N8N_ENCRYPTION_KEY, N8N_DB_PASSWORD, POSTGRES_ADMIN_PASSWORD, N8N_RUNNERS_AUTH_TOKEN phải khớp bản cũ. Không tự tạo .env mới khi volume đã tồn tại. start kiểm tra và từ chối sinh secret mặc định nếu tìm thấy volume cũ của project. Giữ COMPOSE_PROJECT_NAME của bản cũ.

Nếu cài mới thật sự thì không cần copy .env; script sinh secret tự động.

Windows CMD:
```cmd
start.cmd
```
Linux:
```sh
sh start.sh
```
Hoặc nếu đã có .env hợp lệ:
```sh
docker compose up -d --build --remove-orphans
docker compose ps
```
Compose mặc định cùng project internal-chatbot; --remove-orphans dừng và bỏ container RAG cũ nếu còn, không xóa dữ liệu volume. Việc giữ volume RAG cũ không làm chạy thêm database. Nếu cần xóa hẳn dữ liệu RAG cũ, kiểm tra volume và backup trước, sau đó xóa riêng internal-chatbot_rag_data (tên mặc định); không xóa postgres_data/n8n_data. Không tự động migrate embedding hoặc chat history từ RAG: đưa file tài liệu gốc vào knowledge/ và bắt đầu phiên mới. Cổng 8081 quản trị RAG không còn.

Nếu cài mới n8n, tạo tài khoản owner ở http://localhost:5678. Nếu giữ DB cũ thì dùng account đã có.
File .env có thể còn biến RAG_* và N8N_WEBHOOK_PATH: bản này không dùng các biến đó. Gateway cố định production path embed-chat-direct.

## 2. Chọn workflow

| Template | Credential cần gắn | Memory |
|---|---|---|
| workflows/01-chatbot-direct.json | Gemini API | Simple Memory (native n8n) |
| workflows/02-chatbot-direct-postgres-memory.json | Gemini API + Postgres | Postgres Chat Memory (native n8n, cùng DB hiện có) |
| workflows/echo-test.json | Không cần | chỉ echo để test gateway |

Cả ba dùng POST /webhook/embed-chat-direct. **Chỉ publish một workflow tại một thời điểm.** Nếu đang bật Echo, tắt nó trước khi publish workflow 01/02. Những workflow RAG trước đây không được gateway gọi nữa; có thể unpublish chúng.

### 2.1 Mặc định: chỉ credential AI

Import `01-chatbot-direct.json`. Chọn credential Google Gemini(PaLM) API tại node Google Gemini Chat Model. Chọn model thực sự khả dụng trong danh sách của tài khoản (template giữ models/gemini-3.6-flash từ bản trước; nếu không có, chọn model Gemini khác đang khả dụng). Publish workflow. Không cần nhập database credential, không cần API key embedding.

Workflow:
```
Webhook -> Validate Request -> Valid Request?
  -> Load Direct Knowledge -> Prepare Prompt -> AI Agent
       (Google Gemini Chat Model + Simple Memory + Calculator)
  -> Format Reply -> Respond to Webhook
```
Load Direct Knowledge đọc file bằng HTTP nội bộ. Prepare Prompt đưa văn bản vào system context và giữ prompt người dùng là câu hỏi thật (không lặp toàn bộ file vào user message). Model dùng lịch sử từ native memory để hiểu câu hỏi nối tiếp.

Simple Memory: context window 10 lượt gần nhất, key direct:botId:sessionId, regular execution mode/single n8n instance. Không cam kết memory còn sau restart, thay instance, hay xóa phiên; không dùng Simple Memory cho queue mode. Widget mặc định giữ sessionId trong sessionStorage; data-persist="true" giữ sessionId và tối đa 50 tin nhắn hiển thị trong localStorage của browser. Browser history không phải AI memory. Reset widget tạo sessionId mới; không tự xóa dữ liệu server.

### 2.2 Tùy chọn: nhớ sau restart, không thêm DB

Tắt/unpublish workflow 01 (hoặc Echo); import 02-chatbot-direct-postgres-memory.json. Trong node Postgres Chat Memory tạo Postgres credential một lần ngay tại n8n:

| Field | Value |
|---|---|
| Host | postgres |
| Port | 5432 |
| Database | n8n |
| User | n8n |
| Password | giá trị N8N_DB_PASSWORD trong .env hiện dùng |
| SSL | Disable (mạng Docker nội bộ mặc định) |
| SSH tunnel | Off |

Gắn Gemini credential tương tự 01. Publish. Node tự tạo bảng embed_chat_histories trong DB n8n; 10 lượt gần nhất được sử dụng làm context. Không tạo service, instance hoặc database khác. Giữ sessionId và volume postgres_data thì history còn sau restart. Không tự xóa history/retention; người quản trị phải có chính sách lưu/xóa. Bản này không di chuyển Simple Memory sang Postgres Memory. Có thể kiểm tra bảng sau cuộc chat đầu tiên (không in nội dung người dùng):
```cmd
docker compose exec -T postgres psql -U n8n -d n8n -c "SELECT COUNT(*) FROM embed_chat_histories;"
```
Khi cần, xem tài liệu chính thức:
- https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.memorybufferwindow/
- https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.memorypostgreschat/

## 3. Thêm tri thức không cần workflow ingest

```
knowledge/
  common/
    tri-thuc-mau.txt
  default/
  lakehouse/
    huong-dan.txt
```
- common: dùng chung mọi bot. knowledge/<botId>: tri thức riêng theo bot, không phân quyền bảo mật.
- Ví dụ botId lakehouse đọc common + lakehouse. Nếu một scope không tồn tại thì bỏ qua. Chỉ đọc file trực tiếp trong hai thư mục; không đệ quy hoặc symlink.
- Các file TXT, MD, CSV cần UTF-8, DOCX văn bản (không phải .doc), PDF có text layer (scan cần OCR trước).
- File mẫu cung cấp dữ liệu GIẢ LẬP; xóa file mẫu trước khi dùng thật.
- Copy/sửa/xóa file trên host bất kỳ lúc nào, không rebuild hoặc import lại. Cần ghi file hoàn tất trước khi hỏi; dùng đổi tên file sau khi ghi nếu có batch đồng thời.
- Tối đa 40 file / bot, 8 MB/file, 120 trang/PDF, tổng 48.000 ký tự (KNOWLEDGE_MAX_CHARS có thể giảm). Vượt giới hạn hoặc file lỗi -> báo lỗi, không cắt ngầm. Chunk/embedding không cần; không có search semantic hoặc rerank.
- Không có trang admin upload 8081; quản trị bằng thư mục mount host. Không đưa tài liệu mật vào common.
- Tất cả text được gửi tới model khi hỏi, chi phí token tăng theo tài liệu; đánh giá giới hạn model và dữ liệu trước sử dụng. File đọc lại mỗi lần; thích hợp POC nhỏ. Khi lớn mới triển khai tìm kiếm/RAG.

## 4. Test từng bước

1. `docker compose ps` và `docker compose logs --tail=80 n8n chatbot-widget`.
2. Truy cập http://localhost:8080; /healthz chỉ xác nhận gateway lên, không xác nhận Gemini.
3. Nếu cần test không AI: import echo-test.json, publish, hỏi bất kỳ, phải thấy câu echo; tắt Echo.
4. Publish 01 hoặc 02. Hỏi “Mã hỗ trợ khẩn cấp của DataPortal-MOCK là gì?” -> kỳ vọng MOCK-2719; hỏi “Kênh hỗ trợ đó tên là gì?” -> Desk-MOCK.
5. Test memory độc lập với tài liệu: nói “Mã ghi nhớ của riêng tôi là XZ-92317”, sau đó hỏi “Mã tôi vừa cung cấp là gì?” -> kỳ vọng XZ-92317. Reset cuộc chat, hỏi lại -> không nên biết.
6. Thử sửa mã trong file mẫu thành MOCK-5555, bắt đầu phiên mới, hỏi lại. Xem node Load Direct Knowledge trả file mới và Prepare Prompt chứa nội dung mới trong tab Executions (chỉ admin, nội dung có thể nhạy cảm).
7. Nếu dùng template 02 test restart n8n với cùng sessionId, rồi hỏi lại mã ghi nhớ.
8. Kiểm tra API bằng CMD (giữ sessionId cho các câu hỏi nối tiếp):
```cmd
curl.exe -X POST http://localhost:8080/api/chat --data-urlencode "message=Ma ho tro khan cap DataPortal-MOCK la gi?" --data-urlencode "sessionId=550e8400-e29b-41d4-a716-446655440000" --data-urlencode "botId=default"
curl.exe -X POST http://localhost:8080/api/chat --data-urlencode "message=Kenh ho tro do ten la gi?" --data-urlencode "sessionId=550e8400-e29b-41d4-a716-446655440000" --data-urlencode "botId=default"
```
Gateway tự tạo requestId nếu không có. Unknown Webhook: workflow chưa publish hoặc sai path. Node credential error: gắn Gemini (và PG nếu 02). Load Direct Knowledge lỗi: kiểm tra gateway và file; log gateway chứa lỗi đọc file. SSRF protection (nếu bật) cần allowlist chatbot-widget, không tắt bảo vệ toàn bộ. Ai model có thể trả sai hoặc trích dẫn sai; test bằng dữ liệu thật trước production.

## 5. Nhúng widget vào website nội bộ

```html
<script src="http://chatbot.internal:8080/widget.js"
        data-bot-id="lakehouse"
        data-title="Trợ lý Lakehouse"
        data-persist="true"
        defer></script>
```
Đổi hostname sang IP hoặc DNS thật của máy gateway. Trong .env đổi WIDGET_BIND_IP (IP LAN hoặc 0.0.0.0) và ALLOWED_ORIGINS (các origin website chính xác, không slash cuối; phân tách bằng dấu phẩy). `docker compose up -d chatbot-widget` để áp dụng. Website HTTPS cần gateway HTTPS qua reverse proxy để tránh mixed content/CSP. Không public n8n, PostgreSQL, port 8090. Widget JS không chứa credential; gateway gọi fixed webhook. Đối với web nội bộ, giới hạn firewall/VPN. ALLOWED_ORIGINS không phải xác thực; botId/sessionId do client cung cấp, không dùng cho phân quyền dữ liệu mật hoặc định danh user. Bản này chưa có SSO/RBAC. Gemini nhận nội dung hồ sơ theo ngữ cảnh; cần cho phép xử lý cloud; dữ liệu và lịch sử có thể được lưu trong execution/memory/browser, thiết lập retention và xem xét giảm lưu execution trước khi production. Nếu bật Header Auth, phải tạo cùng credential ở node webhook và khai báo N8N_AUTH_HEADER_NAME/VALUE trong .env riêng tư.

## 6. Kiểm thử mã nguồn (không cần Gemini)

```sh
node --test tests/*.cjs tests/*.mjs
python tests/knowledge_test.py
python tests/stack_test.py
```
Python test cần pypdf và PyYAML. Các test kiểm tra đọc TXT DOCX PDF, cập nhật file, scope, giới hạn, không mở đường dẫn tùy ý, tuyến gateway với mock n8n, code node/graph và config Compose, bảo toàn secret. Chưa test chạy container n8n 3.6.5/Gemini thật trên máy triển khai.

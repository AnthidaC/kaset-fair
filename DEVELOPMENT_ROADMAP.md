# WoodLaser Studio — แผนแม่บทพัฒนาสู่โปรแกรมสำเร็จรูป (6 Phases)

เอกสารนี้รวบรวมแผนพัฒนาทั้งหมดเพื่อยกระดับ **WoodLaser Studio** จากเว็บแอปเฉพาะบูธงานเกษตรแฟร์ ให้กลายเป็น **โปรแกรมสำเร็จรูปเชิงพาณิชย์** ที่รองรับผู้ใช้งานจำนวนมากพร้อมกัน, ปรับแต่งยืดหยุ่น (Flexible / White-Label), ปลอดภัยระดับ Production, และควบคุมเครื่องยิงเลเซอร์ได้อย่างปลอดภัย

---

## สถานะความคืบหน้า (Progress Checklist)

- [x] **Phase 1: Security Hardening, Hybrid Auth, RBAC, Audit Log & AI Guardrails** *(เสร็จแล้ว — Commit `5f84f9f`)*
- [x] **Phase 2: Dual Database (`SQLite` ↔ `MySQL/XAMPP`), Concurrency & Real-time SSE** *(เสร็จแล้ว — Commit `4db082d`)*
- [x] **Phase 3: Flexible Product Catalog, Storage Adapter, Packages & White-Label Engine** *(เสร็จแล้ว — Commit `b4cf0c5`)*
- [x] **Phase 4: Commercial POS, Slip Verification, Packaging & Licensing** *(เสร็จแล้ว — Commit `ebba640`)*
- [x] **Phase 5: QA, Automated Load/Concurrency Testing, Backup & PDPA** *(เสร็จแล้ว — Commit `ce62b0d`)*
- [x] **Phase 6.1: Laser Core Engine, Dynamic Jig, Auto-Nesting, Hard Safety Pre-Flight, LightBurn `.lbrn2` & Virtual Simulator** *(เสร็จแล้ว — Commit `ce5433f`)*
- [x] **Phase 6.2: Local Laser Bridge Agent (`serialport`/TCP/Virtual), Live Execution Console & Closed-Loop Production QC** *(เสร็จแล้ว — ครบทั้ง 6 Phases!)*

---

## กติกาการทำงานทุก Phase (Development Workflow Rule)
1. พัฒนาทีละ Phase ตามลำดับอย่างมีคุณภาพ
2. หลังจบแต่ละรอบต้องผ่านการตรวจสอบครบทั้ง:
   - `npm run build` (`tsc --noEmit && vite build`) ผ่านโดยไม่มี error
   - `npm test` (Automated Integration/Unit Tests) ผ่านทุกเคส
3. ตรวจสอบ `git status` เพื่อไม่ให้หลุด commit ไฟล์ข้อมูลจริง/ความลับ (`.env`, `server/auth.json`, `server/local-config.json`, `server/orders.json`, `server/*.db`, `server/audit-log.jsonl`)
4. Commit และ `git push origin main` ทุกครั้งหลังจบ Phase เพื่อเก็บประวัติการแก้ไขและย้อนกลับได้ง่าย

---

## รายละเอียดแผนพัฒนาทั้ง 6 เฟส

### Phase 1: Security Hardening, Hybrid Auth, RBAC & AI Guardrails ✅ *(เสร็จแล้ว)*
*เป้าหมาย: ปิดช่องโหว่ความปลอดภัยทั้งหมด ล็อกหลังบ้านไม่ให้ลูกค้า/บุคคลภายนอกเข้าถึงข้อมูลร้านหรือดูดเครดิต AI*

- **Hybrid Auth & First-Run Setup Wizard** (`server/authService.ts`, `src/components/AuthGate.tsx`):
  - รองรับการตั้งค่าเจ้าของร้านอัตโนมัติผ่าน `.env` (`ADMIN_INIT_USER`, `ADMIN_INIT_PASSWORD`) หรือถ้าไม่ตั้ง จะพิมพ์ **Setup Code (`XXXX-XXXX`)** ใน Terminal เพื่อตั้งบัญชีครั้งแรกผ่านหน้าเว็บ
  - เข้ารหัสรหัสผ่านและ PIN ด้วย `crypto.scryptSync` + Session Cookie แบบ `HttpOnly; SameSite=Lax` (HMAC-SHA256)
  - Brute-force Lockout: กรอกผิด 5 ครั้งใน 15 นาที → ล็อกชั่วคราว 15 นาที (`429`)
- **RBAC 3 ระดับ + Quick PIN** (`src/components/Header.tsx`, `src/components/UserManagementPanel.tsx`):
  - `owner` (เจ้าของร้าน): เข้าถึงทุกส่วน ตั้งค่าราคา/PromptPay/API Keys ลบออเดอร์ จัดการบัญชีพนักงาน ดู Audit Log
  - `staff` (พนักงาน): ออกแบบ, รับ/แก้คิวออเดอร์, แบนเนอร์, โลโก้ด้านหลัง, หน้า Jig
  - `operator` (ช่างเลเซอร์): ล็อกอินด่วนด้วย PIN 4–6 หลัก, เปิดหน้า Jig/คิวงาน, อัปเดตได้เฉพาะสถานะผลิต (`pending` / `lasering` / `nfc` / `done`)
- **API Hardening & Safe Export** (`server/securityMiddleware.ts`, `server/auditService.ts`, `server/index.ts`):
  - ปิด CORS `*` เปลี่ยนเป็น Same-Origin + `CORS_ALLOWED_ORIGINS` allowlist
  - เพิ่ม `helmet` security headers (คง `frameguard: sameorigin` ให้ `/jig-tool.html` ทำงานได้)
  - แยกขนาด JSON Body Limit รายเส้นทาง (`64kb` สำหรับ Auth/Users, `35mb` สำหรับ Media/Orders, `2mb` ทั่วไป)
  - Validate request body ด้วย `zod`
  - `/api/settings/export` ต้องเป็น `owner` เท่านั้น และไม่ส่ง API Keys ออกไปโดยค่าเริ่มต้น (ต้องแนบ `?includeSecrets=1` ผ่านปุ่ม `Export + Keys` และถูกบันทึกใน `server/audit-log.jsonl`)
- **AI & QR Upload Guardrails** (`server/aiGuard.ts`, `server/uploadSessionService.ts`):
  - บังคับตรวจ `enableCustomerAi`, Rate limit AI ต่อ IP (`AI_PUBLIC_RATE_LIMIT_PER_HOUR`), และจำกัดคิว AI พร้อมกัน (`AI_MAX_CONCURRENT`)
  - จำกัด QR Upload Session สูงสุด `100` เซสชัน, ขนาดไฟล์รูปไม่เกิน `14,000,000` chars (~10 MB), และล้างเซสชันหมดอายุอัตโนมัติทุก 1 นาที
- **Kiosk Lock** (`src/components/CustomerPortal.tsx`): รองรับ `?kiosk=1` เพื่อล็อกปุ่ม Back บนแท็บเล็ตหน้าร้าน

---

### Phase 2: Dual Database (`SQLite` ↔ `MySQL/XAMPP`), Concurrency & Real-time SSE ✅ *(เสร็จแล้ว)*
*เป้าหมาย: รองรับลูกค้าเปิด `/shop` และสแกน QR พร้อมกันหลายสิบคนโดยไม่เกิดสต็อกเพี้ยน เลขคิวสลับ หรือ RAM เต็ม พร้อมสลับฐานข้อมูลระหว่าง SQLite และ MySQL (XAMPP) ได้ผ่าน `.env`*

1. **Dual Database Layer (`DB_DRIVER=sqlite | mysql`)**:
   - ออกแบบ Database Adapter กลางรองรับ 2 ไดรเวอร์สลับกันได้ทันที:
     - `sqlite` (ผ่าน `node:sqlite` Built-in ของ Node 24 — เหมาะกับโปรแกรมสำเร็จรูปเปิดใช้งานทันทีไม่ต้องลงโปรแกรมเพิ่ม)
     - `mysql` (ผ่าน `mysql2/promise` — เหมาะกับการทดสอบบน **XAMPP** ในเครื่อง หรือรองรับร้านขนาดใหญ่/Cloud)
   - สร้าง Schema & Auto-Migration สำหรับตาราง: `shop_settings`, `blank_catalog`, `orders`, `order_designs`, `users`, `user_sessions`, `audit_logs`, `upload_sessions`, `stock_ledger`
   - มีสคริปต์/ระบบ Auto-Import ข้อมูลเดิมจาก `orders.json`, `local-config.json`, `auth.json` เข้า Database อัตโนมัติในการรันครั้งแรก
2. **Atomic Checkout Transaction (แก้ Race Condition ทั้งหมด)**:
   - รวมขั้นตอน `ตรวจสต็อกสินค้า + สต็อก NFC → ตัดสต็อก → จองเลขคิว (รองรับกลุ่มหลายชิ้นเรียงติดกันไม่สลับฟันปลา) → สร้างออเดอร์` ให้อยู่ใน Database Transaction เดียว (`BEGIN IMMEDIATE` ใน SQLite / `START TRANSACTION` + `FOR UPDATE` ใน MySQL)
   - ย้ายการสร้าง LightBurn SVG (`tracePngToLightBurnSvg`) ออกนอก Transaction เพื่อไม่ให้บล็อกลูกค้าคนอื่น
3. **Disk-Backed QR Upload Sessions**:
   - เก็บ metadata ใน Database และเขียนไฟล์รูปชั่วคราวลงโฟลเดอร์ temp บนดิสก์ (แทนการเก็บ Base64 ใน RAM `Map`) พร้อมตัวลบไฟล์หมดอายุอัตโนมัติ
4. **Real-time SSE (Server-Sent Events)**:
   - `/api/events/upload/:sessionId` → มือถืออัปโหลดปุ๊บ รูปเด้งเข้าแคนวาส `/shop` ทันที ไม่ต้องยิง Polling ทุกวินาที
   - `/api/events/catalog` → อัปเดตสต็อกคงเหลือ/สินค้าหมดบนแท็บเล็ต `/shop` ทุกเครื่องแบบเรียลไทม์
   - `/api/events/orders` → แจ้งเตือนคิวใหม่และสถานะคิวเข้าหน้า Admin `OrderTracker` ทันที

---

### Phase 3: Flexible Product Catalog, Storage Adapter, Packages & White-Label Engine ✅ *(เสร็จแล้ว)*
*เป้าหมาย: ปลดล็อกข้อจำกัดที่ Hardcode สำหรับงานเกษตรแฟร์ จัดการไฟล์รูปภาพแบบมืออาชีพ และแบ่งขายเป็นแพ็กเกจสำเร็จรูป*

1. **Pluggable Storage Adapter & `order_assets` Table** (`server/storageAdapter.ts`, `server/storageQuota.ts`, `server/db/schema.ts`, `server/ordersService.ts`):
   - ตาราง `order_assets` บันทึก metadata ของทุกไฟล์งาน (`raw_main`, `raw_secondary`, `raw_signature`, `slip`, `mockup`, `laser_bw`, `laser_svg`, `thumb`, `design_json`) พร้อม SHA-256 และวันหมดอายุ `expiresAt` (`RAW_ASSET_RETENTION_DAYS`)
   - บีบอัดรูปอัปโหลดลูกค้า (`raw_*`) และสลิปโอนเงิน (`slip`) เป็น **WebP (`<=1600px`, quality 85)** อัตโนมัติ ส่วนไฟล์สำหรับยิงเลเซอร์ (`laser_bw`, `laser_svg`) คงไว้แบบ **Lossless 100%**
   - รองรับ `STORAGE_DRIVER=local | local+drive | s3` (ลงนาม AWS SigV4 สำหรับ Cloudflare R2 / AWS S3 / MinIO โดยไม่พึ่ง SDK ภายนอก) และ Endpoint `GET /api/orders/:id/assets`
   - **Host-Controlled Local Storage Quota (`server/storageQuota.ts`)**: ตั้งเพดานพื้นที่ `LOCAL_STORAGE_QUOTA_MB` ต่อร้านบนเซิร์ฟเวอร์กลางได้พร้อมนโยบาย `auto-prune` / `reject` (`HTTP 507 STORAGE_QUOTA_EXCEEDED`), จำกัดขนาดต่อไฟล์ `MAX_ASSET_FILE_MB` (`HTTP 413 ASSET_TOO_LARGE`), จำกัดพื้นที่ `upload-temp` (`MAX_UPLOAD_TEMP_MB`), และระบบ Auto-Purge ไฟล์หมดอายุ (`expires_at`)
2. **Modular Package & Feature Flags Engine** (`server/packageConfig.ts`, `server/index.ts`, `src/components/Header.tsx`):
   - แยกแพ็กเกจ `APP_PACKAGE=starter | pro | enterprise | custom` พร้อม Middleware `requireFeature(...)` ป้องกัน Backend API (`403 FEATURE_DISABLED`) และซ่อนเมนู/UI ตามแพ็กเกจ
3. **Dynamic Product & Shape Catalog** (`src/types.ts`, `src/data/woodPresets.ts`, `src/components/ShopSettingsPage.tsx`, `src/components/CustomerPortal.tsx`):
   - แอดมินสร้าง/ลบ/แก้ไขสินค้าและรูปทรงใหม่ได้ไม่จำกัดนอกเหนือจาก 8 ทรงมาตรฐาน กำหนดขนาด, ต้นทุน (`costOverride`), รูปทรงพื้นฐาน (`baseShape` / `custom-svg`), และวัสดุ/โทนสี 7 แบบ (ไม้ 3 สี, อะคริลิกดำ/ใส, หนัง, โลหะ)
4. **Custom Add-ons & Server-Authoritative Volume Discounts** (`server/config.ts`, `server/ordersService.ts`):
   - เพิ่ม Add-ons เองได้พร้อมระบบตัดสต็อก Atomic ใน Transaction (`stock_items` + `stock_ledger`) และการคำนวณส่วนลดตามจำนวนทั้งตะกร้าฝั่ง Server
5. **White-Label Branding Customizer** (`src/components/ShopSettingsPage.tsx`, `src/components/Header.tsx`, `src/components/CustomerPortal.tsx`):
   - ปรับชื่อแอป, โลโก้ร้าน, สีธีมหลัก (`--brand-primary`), และ Footer Text จากหน้า Admin ได้ทันที

---

### Phase 4: Commercial POS Operations, Payment, Packaging & Licensing ✅ *(เสร็จแล้ว)*
*เป้าหมาย: เติมเต็มความสามารถระดับระบบขายหน้าร้าน (POS) และวางกลไกการขายต่อเชิงพาณิชย์*

1. **Slip Verification & Anti-Replay Protection** (`server/slipVerifyService.ts`, `slip_verifications`):
   - รองรับ `SLIP_VERIFY_PROVIDER=none | slipok | easyslip | mock` ตรวจสอบยอดเงินกับยอดออเดอร์, ตรวจจับภาพสลิปซ้ำด้วย SHA-256 (`slip_hash`) ตั้งแต่ตอน Checkout และกันเลขที่อ้างอิงซ้ำ (`trans_ref`) ด้วย HTTP `409 SLIP_REPLAY_DETECTED`
2. **Customer Queue Display, Live Tracking & Notifications** (`server/notifyService.ts`, `/display`, `/track/:token`, `/api/events/queue`):
   - จอแสดงคิวหน้าร้าน (`/display`) อัปเดตเรียลไทม์ผ่าน Public SSE (`/api/events/queue`) แบบไม่เปิดเผยข้อมูลส่วนตัวลูกค้า (เบอร์/ที่อยู่/ต้นทุน)
   - ลิงก์ติดตามสถานะงานรายคิว (`/track/:publicToken`) พร้อมตัวแจ้งเตือน LINE Messaging API / Webhook เมื่อสถานะเปลี่ยนเป็น `done`
3. **Financial Reports & Auto Stock Refund** (`server/reportService.ts`, `server/ordersService.ts`, `src/components/ReportsPage.tsx`):
   - หน้า `รายงาน & บัญชี` แสดงยอดขายสุทธิ ต้นทุน กำไรสุทธิ Margin % แยกตามวัน/สินค้า/ช่องทางชำระเงิน พร้อม Export CSV (UTF-8 BOM) และตาราง `Stock Ledger`
   - คืนสต็อกสินค้า/NFC/Add-ons อัตโนมัติลง `stock_items` และ `stock_ledger` (`order_cancelled_refund`) เมื่อยกเลิกออเดอร์ (`status: 'cancelled'`)
4. **Ed25519 Signed License Keys & Credit Wallet** (`server/licenseService.ts`, `server/creditWalletService.ts`, `credit_ledger`):
   - รองรับ License Key แบบลงนาม Ed25519 (`WL1.<payload>.<sig>`) ตรวจวันหมดอายุ/ลายเซ็น และปรับระดับแพ็กเกจ (`starter`/`pro`/`enterprise`) อัตโนมัติ
   - ระบบ **Credit Wallet** (`CREDIT_WALLET_ENFORCED=true`) บันทึกประวัติเติม/ใช้ใน `credit_ledger` หักเครดิตงาน AI (`402 INSUFFICIENT_CREDITS`) และตรวจสลิป พร้อมคืนเครดิตอัตโนมัติหากงานล้มเหลว

---

### Phase 5: Quality Assurance, Observability, Backup & PDPA Compliance ✅ *(เสร็จแล้ว)*
*เป้าหมาย: รับประกันความเสถียรระดับ Production ลดปัญหาหน้างาน และรองรับกฎหมาย PDPA*

1. **Automated Test Suite & 50+ Client Load Testing** (`server/__tests__/phase5-qa-backup-pdpa-load.test.ts`):
   - Integration Tests ทดสอบ Backup/Restore, PDPA Consent & Anonymization, Observability Metrics, และ Stress Test จำลองโหลดพร้อมกัน (50 concurrent catalog/queue reads + 40 concurrent checkouts) พิสูจน์ `0` 5xx errors, ไม่ขายเกินสต็อก และเลขคิวเรียงไม่ซ้ำ
2. **Observability & Automated Backup / 1-Click Restore** (`server/observabilityService.ts`, `server/backupService.ts`):
   - `X-Request-Id` header, Request latency ring buffer (`avg` / `p95`), Redacted JSON structured logging, Alert evaluator (`GET /api/ops/status`)
   - สำรองฐานข้อมูล gzip JSON + `SQLite VACUUM INTO` พร้อม SHA-256 verification, Pre-restore safety snapshot และ **Restore 1 คลิก** (`POST /api/backups/:filename/restore`) ในหน้า `รายงาน & บัญชี`
3. **PDPA Consent & Data Retention** (`server/pdpaService.ts`, `src/components/CustomerPortal.tsx`):
   - Checkbox ยืนยันความยินยอม PDPA ในหน้า Checkout `/shop` (`PDPA_ENFORCE_CONSENT_API=true` สำหรับบังคับฝั่ง API)
   - ระบบตั้งเวลาลบข้อมูลส่วนบุคคล (ชื่อ เบอร์ ที่อยู่ รูปถ่าย สลิป) หลังปิดงานครบกำหนด (`PDPA_RETENTION_DAYS`) โดยยังคงข้อมูลยอดขาย/ต้นทุนไว้ในบัญชี (`POST /api/pdpa/purge`)

---

### Phase 6: Laser Execution Engine, Dynamic Jig & Safety Interlocks *(แบ่งเป็น 2 รอบย่อยเพื่อความชัวร์ด้านความปลอดภัย)*
*เป้าหมาย: แยกส่วนควบคุมเครื่องเลเซอร์ให้เป็นโมดูลมาตรฐาน ใช้ได้กับเครื่องเลเซอร์หลายยี่ห้อและจิ๊กหลายแบบ พร้อมระบบนิรภัยป้องกันไฟไหม้และอุบัติเหตุทางกายภาพ*

#### รอบที่ 6.1 (✅ เสร็จแล้ว): Core Engine, Dynamic Jig, Auto-Nesting, Hard Safety Pre-Flight, LightBurn `.lbrn2` & Virtual GRBL Simulator
1. **ฐานข้อมูลโปรไฟล์และงานยิง (`machine_profiles`, `material_presets`, `jig_profiles`, `laser_jobs`)**:
   - เพิ่ม 4 ตารางใน SQLite & MySQL (`server/db/schema.ts`, `server/backupService.ts`) พร้อม Auto-seed ค่าเริ่มต้น (`server/laser/laserProfileService.ts`).
2. **Dynamic Jig Designer & Affine Calibration (`server/laser/calibration.ts`, `src/components/LaserStudioV2.tsx`)**:
   - ออกแบบช่องจิ๊กใน DB, นำเข้าผังจาก SVG (`<rect>`/`<circle>`/`<ellipse>`), และคำนวณ 2–4 Point Calibration Matrix.
3. **Auto-Nesting Engine (`server/laser/nestingService.ts`)**:
   - จับคู่คิว `pending` ลงช่องจิ๊กตามรูปทรงและขนาด (พร้อมหมุน 90° อัตโนมัติ) และแสดงเลขคิวบนผังจิ๊ก SVG.
4. **Hard Safety Pre-Flight Analyzer & Compiler (`server/laser/safetyValidator.ts`, `server/laser/gcodeCompiler.ts`)**:
   - บล็อกเฟิร์มแวร์ที่ปิด Laser Mode (`$32=0`), พิกัดเกินเตียง, กำลังไฟเกิน `sMaxCeiling`/`$30`, `M3` กำลังสูงอยู่กับที่, `G20`, และ `$RST`; บังคับ `M4` Dynamic Mode.
5. **LightBurn `.lbrn2` & Watch Folder Exporter (`server/laser/lbrn2Exporter.ts`)**:
   - สร้างโปรเจกต์ XML `.lbrn2` พร้อม `<CutSetting>` ความเร็ว/กำลัง/DPI/Air Assist และรองรับส่งเข้า Watch Folder สำหรับ CO2 Ruida / Fiber / xTool.
6. **Virtual GRBL Simulator (`server/laser/drivers/virtualGrblDriver.ts`) & Safety Tests**:
   - บังคับ Flow `Connect $$` → `Home ($H)` → `Frame Preview` → เช็กลิสต์นิรภัย 4 ข้อ → `ARM & START`, รองรับ E-STOP (`!`, `M5 S0`, `0x18`) และจำลอง Fault (`Door:0`, `ALARM:1`) โดยเก็บ `public/jig-tool.html` ไว้ในปุ่มสลับโหมด Classic.

#### รอบที่ 6.2 (✅ เสร็จแล้ว): Local Laser Bridge Agent, Live Execution Console & Closed-Loop QC
1. **Local Laser Bridge Agent (`server/laser/bridge/` · รันด้วย `npm run bridge`)**:
   - Bind เฉพาะ `127.0.0.1:3880` พร้อม **Physical Pairing Token (`X-Bridge-Token`)** เพื่อป้องกันการยิงข้ามอินเทอร์เน็ต
   - รองรับ `SerialGrblTransport` (`serialport` USB COM Port โหลดแบบ optional), `TcpGrblTransport` (grblHAL / FluidNC พอร์ต 23), และ `VirtualBridgeTransport`
   - ใช้ Character-Counting RX Buffer (`<= 127` bytes) ตามมาตรฐาน GRBL 1.1, ตรวจ `$$` (`$32=1` / `$30` / `$130` / `$131`), ตัวตัด Pointer อัตโนมัติ (`60s`), Heartbeat Watchdog, และหยุดฉุกเฉินเมื่อเจอ `ALARM:` / `Door:` / ขาดการเชื่อมต่อ
2. **Live Execution Console & Closed-Loop QC (`src/components/LaserStudioV2.tsx`, `server/index.ts`)**:
   - สตรีมสถานะ Real-time จาก Bridge ผ่าน SSE (`/api/bridge/events`) อัปเดตตำแหน่งหัวเลเซอร์ `(X, Y)` และกำลังไฟบนผังจิ๊ก
   - เริ่มงาน (`POST /api/laser/jobs/start`) เปลี่ยนสถานะออเดอร์ `pending` → `lasering` อัตโนมัติ และเปิดหน้าต่าง **ตรวจ QC รายช่อง** (`POST /api/laser/jobs/:id/qc`): ช่องที่ **ผ่าน** ปรับเป็น `nfc` หรือ `done` (พร้อมยิงแจ้งเตือน LINE/Webhook), ช่องที่ **ยิงซ้ำ** คืนเป็น `pending` และโหลดเฉพาะช่องที่เสียกลับลงจิ๊กให้ทันที.

---

## สรุปโมเดลการทำเงินที่แนะนำ (Monetization Strategy)
สำหรับตลาดร้านคราฟต์และร้านออกบูธในไทย แนะนำ **โมเดล Hybrid (ขายขาด/รายปี On-Premise + เติมเครดิตบริการเสริม)**:
- **รายได้ก้อนแรก (ปิดการขายง่าย):** ขายสิทธิ์ติดตั้งหน้าบูธ/หน้าร้านแบบ 1 ร้าน 1 License (แยกแพ็กเกจ Starter / Pro) หรือขายพ่วงคู่กับชุดเริ่มต้นธุรกิจเลเซอร์
- **รายได้ต่อเนื่อง (Recurring):** ให้ร้านที่ไม่สะดวกสมัคร API Key เองซื้อ **แพ็กเครดิตแปลงภาพ AI และตรวจสลิปอัตโนมัติ** เติมตามยอดขายจริง

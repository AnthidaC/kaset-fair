# WoodLaser Studio — แผนแม่บทพัฒนาสู่โปรแกรมสำเร็จรูป (6 Phases)

เอกสารนี้รวบรวมแผนพัฒนาทั้งหมดเพื่อยกระดับ **WoodLaser Studio** จากเว็บแอปเฉพาะบูธงานเกษตรแฟร์ ให้กลายเป็น **โปรแกรมสำเร็จรูปเชิงพาณิชย์** ที่รองรับผู้ใช้งานจำนวนมากพร้อมกัน, ปรับแต่งยืดหยุ่น (Flexible / White-Label), ปลอดภัยระดับ Production, และควบคุมเครื่องยิงเลเซอร์ได้อย่างปลอดภัย

---

## สถานะความคืบหน้า (Progress Checklist)

- [x] **Phase 1: Security Hardening, Hybrid Auth, RBAC, Audit Log & AI Guardrails** *(เสร็จแล้ว — Commit `5f84f9f`)*
- [x] **Phase 2: Dual Database (`SQLite` ↔ `MySQL/XAMPP`), Concurrency & Real-time SSE** *(เสร็จแล้ว)*
- [ ] **Phase 3: Flexible Product Catalog, Custom Add-ons & White-Label Engine**
- [ ] **Phase 4: Commercial POS, Slip Verification, Packaging & Licensing**
- [ ] **Phase 5: QA, Automated Load/Concurrency Testing, Backup & PDPA**
- [ ] **Phase 6: Laser Execution Engine, Dynamic Jig & Safety Interlocks** *(พัฒนาหลังสุด)*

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

### Phase 3: Flexible Product Catalog, Custom Add-ons & White-Label Engine
*เป้าหมาย: ปลดล็อกข้อจำกัดที่ Hardcode สำหรับงานเกษตรแฟร์ ให้ร้านค้านำไปปรับขายสินค้าเลเซอร์ได้ทุกประเภท*

1. **Dynamic Product & Shape Catalog**:
   - ยกเลิกการล็อก `WoodShapeId` 8 แบบตายตัว → แอดมินสร้าง/แก้ไข/ลบสินค้าและรูปทรงเองได้ไม่จำกัด
   - กำหนดขนาด กว้าง×สูง (มม.), ขอบปลอดภัย (Safe Margin), รูห่วง, วัสดุ/พื้นผิวพรีวิว (ไม้บีช, ไม้วอลนัท, อะคริลิก, หนัง, สแตนเลส) หรือ **อัปโหลด SVG Outline เฉพาะทรงเองได้**
2. **Flexible Add-ons & Pricing Engine**:
   - สร้างตัวเลือกเสริม (Add-ons) เองได้ เช่น ชิป NFC, ยิงโลโก้หลัง, กล่องของขวัญ, ห่วงพิเศษ พร้อมกำหนดราคา ต้นทุน และตัดสต็อกแยก
   - รองรับส่วนลดตามจำนวน (Tiered Pricing) และโค้ดส่วนลด (Coupon)
3. **White-Label Branding & Theme/i18n Customizer**:
   - เปลี่ยนโลโก้ร้าน, สีธีมหลัก/รอง, รูปแบนเนอร์ Landing Page, ข้อความหน้าบูธ และแก้ไขชุดคำแปล (TH/EN/CN) จากหน้า Admin โดยตรง
4. **Modular Feature Flags**:
   - เปิด/ปิดโมดูลอิสระ (AI Line Art, NFC, Shipping, Back Logo, Google Sheets, Laser Jig) เพื่อแบ่งขายเป็นแพ็กเกจ (Starter / Pro / Enterprise) ได้ทันที

---

### Phase 4: Commercial POS Operations, Payment, Packaging & Licensing
*เป้าหมาย: เติมเต็มความสามารถระดับระบบขายหน้าร้าน (POS) และวางกลไกการขายต่อเชิงพาณิชย์*

1. **Slip Verification & Anti-Replay Protection**:
   - เชื่อมต่อ API ตรวจสลิป (เช่น SlipOK / EasySlip) ตรวจสอบยอดเงิน, เลขบัญชี/PromptPay ปลายทาง และบันทึก `transRef` ลงฐานข้อมูลเพื่อกันการนำสลิปเดิมมาใช้ซ้ำ
2. **Customer Queue Experience & LINE Notification**:
   - จอแสดงคิวหน้าร้าน (`/display`) สำหรับต่อทีวี/มอนิเตอร์แสดงสถานะ `กำลังทำ / พร้อมรับ`
   - ลิงก์ติดตามสถานะงานรายคิว (`/track/:publicToken`) + ส่งแจ้งเตือนเข้า LINE ลูกค้าเมื่อยิงเลเซอร์เสร็จ
3. **Financial Reports & Stock Ledger**:
   - Dashboard สรุปยอดขาย, ต้นทุน, กำไรสุทธิ, แยกช่องทางชำระเงิน, Export รายงาน Excel/PDF
   - ระบบ Stock Ledger บันทึกประวัติเข้า-ออก และคืนสต็อกอัตโนมัติเมื่อยกเลิกออเดอร์
4. **Packaging & Monetization Architecture (โมเดล Hybrid)**:
   - **ฝั่งตัวโปรแกรม (ขายขาด On-Premise / รายปี):** แพ็กเป็น **Docker Compose 1-Click** และ **Windows Desktop Launcher** พร้อมระบบ **License Key (Signed Ed25519)** ผูกสิทธิ์โมดูลตามแพ็กเกจ
   - **ฝั่งบริการเสริม (Pay-as-you-go Top-up):** รองรับระบบ **Credit Wallet** สำหรับร้านที่ต้องการเติมเครดิต AI แปลงภาพและตรวจสลิปโดยไม่ต้องสมัคร API Key เอง

---

### Phase 5: Quality Assurance, Observability & PDPA Compliance
*เป้าหมาย: รับประกันความเสถียรระดับ Production ลดปัญหาหน้างาน และรองรับกฎหมาย PDPA*

1. **Automated Test Suite & Load Testing**:
   - Integration Tests พิสูจน์ความถูกต้องของ Database Transaction (ยิงสั่งซื้อพร้อมกันหลายสิบ Request ต้องไม่ขายเกินสต็อกและเลขคิวไม่ซ้ำ/สลับ)
   - Load Test จำลองลูกค้าเปิด `/shop` + สแกน QR + ส่งออเดอร์พร้อมกัน 50+ เครื่อง
2. **Observability & Automated Backup**:
   - Structured Logging + Health/Disk/AI Alerting
   - Auto-Backup ฐานข้อมูล (`SQLite VACUUM INTO` / `mysqldump`) + ไฟล์งานลง Google Drive / S3 / โฟลเดอร์สำรอง พร้อมปุ่ม **Restore 1 คลิก**
3. **PDPA & Data Retention**:
   - หน้าจอยืนยันความยินยอม (Consent) ก่อนลูกค้าอัปโหลดภาพถ่าย
   - ระบบตั้งเวลาลบรูปถ่ายส่วนตัว, สลิปโอนเงิน, และที่อยู่จัดส่งอัตโนมัติหลังปิดออเดอร์ครบ X วัน

---

### Phase 6: Laser Execution Engine, Dynamic Jig & Safety Interlocks *(พัฒนาหลังสุด)*
*เป้าหมาย: แยกส่วนควบคุมเครื่องเลเซอร์ให้เป็นโมดูลมาตรฐาน ใช้ได้กับเครื่องเลเซอร์หลายยี่ห้อและจิ๊กหลายแบบ พร้อมระบบนิรภัยป้องกันไฟไหม้และอุบัติเหตุทางกายภาพ*

1. **Dynamic Jig Designer & Auto-Nesting**:
   - ย้ายจาก `public/jig-tool.html` ที่ผูกกับจิ๊กตายตัว ไปเป็นระบบจัดการ **Jig Profile** ใน Database (นำเข้าผัง SVG/DXF, ตั้งจุด Calibration 2–4 จุด, จัดวางช่องไม่จำกัด)
   - ระบบ **Auto-Nesting** ดึงคิว `pending` มาจับลงช่องจิ๊กที่ตรงรูปทรงพร้อมแสดงเลขคิวบนหน้าจอให้ช่างวางไม้ตรงช่อง
2. **Multi-Machine Architecture (แยก Compiler ออกจาก Driver)**:
   - **Local Laser Bridge Agent (แนะนำสำหรับ GRBL / Diode):** โปรแกรมตัวกลางที่รันบนเครื่องที่เสียบสาย USB เลเซอร์โดยตรง เชื่อมกับเว็บผ่าน Local WebSocket → **ไม่หลุดเมื่อสลับแท็บเบราว์เซอร์**, รองรับหลายเครื่องพร้อมกัน
   - **LightBurn Export & Watch Folder (สำหรับ CO2 Ruida / Fiber / xTool):** ส่งออกโปรเจกต์ `.lbrn2` พร้อม Layer/Power/Speed หรือโยนเข้า Watch Folder
   - **Material & Machine Presets:** คลังค่า Power/Speed/DPI/Passes แยกตามวัสดุและกำลังวัตต์เครื่อง
3. **Hardware Safety Interlocks (มาตรฐานความปลอดภัยเครื่องจักร)**:
   - **Physical Presence Gate:** ห้ามกดยิงเลเซอร์ระยะไกลถ้าไม่ได้ยืนยันที่เครื่องหน้างาน/Local Bridge
   - **Pre-Flight Checks:** ตรวจ Soft Limits (ห้ามพิกัดหลุดขอบเตียงเครื่อง), จำกัดเพดาน `S-Max`, บังคับ Dynamic Mode (`M4`), และบังคับผ่าน Framing Preview ก่อนยิงจริง
   - **Real-time State Machine & Emergency Stop:** ปุ่มหยุดฉุกเฉิน (`!`, `M5`, `0x18`) เข้าถึงได้ตลอดเวลา + ตัดการสตรีมทันทีเมื่อพบ Alarm หรือ Heartbeat ขาดหาย
   - **Closed-Loop Status:** ยิงเสร็จให้ช่างยืนยันคุณภาพ (ผ่าน / ยิงซ้ำ) แล้วอัปเดตสถานะออเดอร์จาก `lasering` → `nfc` / `done` อัตโนมัติ

---

## สรุปโมเดลการทำเงินที่แนะนำ (Monetization Strategy)
สำหรับตลาดร้านคราฟต์และร้านออกบูธในไทย แนะนำ **โมเดล Hybrid (ขายขาด/รายปี On-Premise + เติมเครดิตบริการเสริม)**:
- **รายได้ก้อนแรก (ปิดการขายง่าย):** ขายสิทธิ์ติดตั้งหน้าบูธ/หน้าร้านแบบ 1 ร้าน 1 License (แยกแพ็กเกจ Starter / Pro) หรือขายพ่วงคู่กับชุดเริ่มต้นธุรกิจเลเซอร์
- **รายได้ต่อเนื่อง (Recurring):** ให้ร้านที่ไม่สะดวกสมัคร API Key เองซื้อ **แพ็กเครดิตแปลงภาพ AI และตรวจสลิปอัตโนมัติ** เติมตามยอดขายจริง

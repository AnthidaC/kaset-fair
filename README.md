# WoodLaser Studio

เว็บแอปออกแบบพวงกุญแจไม้เลเซอร์และที่รองแก้วไม้ พร้อมระบบหน้าจอลูกค้าคัสตอมหน้าร้าน, สแกน QR ส่งรูปจากมือถือเข้าหน้าจอทันที, ระบบคิวและตัดสต็อกรายทรง, ออกแบบแบนเนอร์/โปสเตอร์ Add LINE และซิงค์ Google Sheets + Google Drive สำหรับทีมงานหลายคน

---

## ความสามารถหลักของระบบ

### 1. ฝั่งแอดมิน / หลังร้าน (`http://localhost:3000/`)
- **ออกแบบพวงกุญแจ & ที่รองแก้ว ([src/App.tsx](src/App.tsx))**:
  - รองรับแผ่นไม้ 7 ทรง (`rounded-rect` 3×5 ซม., `oval`, `rounded-square`, `circle`, `heart`, `coaster-round` Ø 9 ซม., `coaster-square` หลุมกลมตรงกลาง)
  - แปลงรูปภาพเป็นการ์ตูนลายเส้นด้วย AI (Gemini / OpenAI) หรือโหมดออฟไลน์ (`sketch`, `threshold`, `stamp`), กระดานเซ็นชื่อสด/รูปลายเซ็น, ข้อความภาษาไทย-อังกฤษ, และสติกเกอร์ไอคอน
  - ส่งออกไฟล์ **LightBurn SVG** (แยกเลเยอร์ `C00-Engrave` สีดำ และ `C02-CutOutline` เส้นตัดแดง), **PNG ขาว-ดำ 600 DPI**, และรูปพรีวิวไม้จริง
- **จดออเดอร์ ([src/components/OrderTracker.tsx](src/components/OrderTracker.tsx))**:
  - รับคิวอัตโนมัติจากหน้าลูกค้า (`/shop`) รีเฟรชทุก 5 วินาที พร้อมแจ้งเตือนเมื่อมีคิวใหม่
  - ดาวน์โหลดไฟล์ LightBurn SVG (`laser.svg`), เปิดแก้แบบลูกค้าต่อในห้องออกแบบ (`design.json`), ปุ่มลัดเปิด **โฟลเดอร์ Drive**, ซิงค์ Google Sheets 21 คอลัมน์ และ Export CSV
- **แบนเนอร์โปรโมทร้าน ([src/components/BannerStudio.tsx](src/components/BannerStudio.tsx))**:
  - ออกแบบโปสเตอร์ A4 และแบนเนอร์โซเชียล พร้อม QR Add LINE และปุ่ม **ดึงข้อมูลจากตั้งค่าร้าน**
- **ตั้งค่าร้าน & สต็อก ([src/components/ShopSettingsPage.tsx](src/components/ShopSettingsPage.tsx))**:
  - ตั้งค่าถาวรลงไฟล์ [server/local-config.json](server/local-config.json): ชื่อร้าน, คำโปรย, พิกัดบูธ, LINE OA ID / URL, Public Base URL, โฟลเดอร์ Google Drive กลาง, ราคาขาย, ต้นทุน, สต็อกชิป NFC และสต็อก/ขนาด/ราคาเฉพาะทรงทั้ง 7 แบบ
  - สำรอง/ย้ายเครื่องได้ผ่านปุ่ม **Export .json** / **Import .json** หรือซิงค์ขึ้นแท็บ `Settings` ใน Google Sheets

### 2. ฝั่งลูกค้าหน้าบูธ (`/shop`) & ส่งรูปจากมือถือ (`/upload/:sessionId`)
- **หน้าแรก (`/shop` — [src/components/CustomerPortal.tsx](src/components/CustomerPortal.tsx))**: ออกแบบพอดี 1 หน้าจอ พร้อมปุ่มใหญ่ปุ่มเดียวและ QR Add LINE OA ด้านข้าง
- **3 ขั้นตอนสั่งทำง่าย**:
  1. เลือกสินค้า ทรงไม้ และตัวเลือก NFC (แสดงสต็อกคงเหลือจริง `เหลือ X ชิ้น` และบล็อกรายการที่ `หมดชั่วคราว`)
  2. ตกแต่งลาย: อัปโหลดรูปจากเครื่อง, วาดด้วย AI (ถ้าแอดมินเปิดไว้), เซ็นชื่อสด, ใส่ชื่อ/ไอคอน, ปรับความเข้มและความหนาเส้น — พร้อมกล่อง **สแกน QR ส่งรูปจากมือถือ** (`/upload/:sessionId` — [src/components/MobileUploadPage.tsx](src/components/MobileUploadPage.tsx)) ให้ลูกค้าสแกนด้วยมือถือตัวเองแล้วรูป/ลายเซ็นเด้งเข้าแคนวาสทันที
  3. ตรวจสอบพรีวิว ราคาสุทธิ กรอกชื่อ/ช่องทางติดต่อ และรับเลขคิว (เช่น `Q001`)

---

## การติดตั้งและเริ่มใช้งาน

### ข้อกำหนดเครื่อง
- Node.js v20 ขึ้นไป (แนะนำ v22/v24)

### คำสั่งเริ่มต้น
```powershell
# 1. ติดตั้งแพ็กเกจ (ทำครั้งแรก)
npm install

# 2. Build Frontend สำหรับ Production (สร้างโฟลเดอร์ dist/)
npm run build

# 3. รันเซิร์ฟเวอร์หลักที่พอร์ต 3000
npm start
```

- โหมดพัฒนาแยก Vite Dev Server + API Hot-Reload:
  ```powershell
  npm run dev
  ```
- หน้าใช้งานหลัก:
  - ฝั่งร้าน (Admin): `http://localhost:3000/`
  - หน้าจอลูกค้า (Kiosk): `http://localhost:3000/shop`

---

## การใช้งานผ่าน Docker & การตั้งค่า `URL_BASE` ใน `.env`

รองรับการ build เป็น Docker Image และเปลี่ยน subpath (`URL_BASE`) ตอนรันผ่าน `.env` หรือ `-e` ได้ทันทีโดยไม่ต้อง build image ใหม่

### 1. เตรียมไฟล์ `.env`
```powershell
copy .env.example .env
```
- `PORT=3000`: พอร์ตของเซิร์ฟเวอร์
- `URL_BASE=`: เว้นว่างเพื่อรันที่ root (`/`) หรือกำหนด subpath เช่น `URL_BASE=/kaset-fair` เพื่อรันที่ `/kaset-fair/` และ `/kaset-fair/shop`
- `PUBLIC_BASE_URL=`: URL สาธารณะสำหรับ QR ส่งรูปจากมือถือ (เช่น `https://example.com` หรือลิงก์ Cloudflare Tunnel)
- `DATA_DIR=/app/data`: โฟลเดอร์เก็บข้อมูลถาวร (ค่าเริ่มต้นใน Dockerfile คือ `/app/data`)

### 2. Build และ Run ด้วย Docker
```powershell
# Build image
docker build -t woodlaser-studio:latest .

# Run ด้วยไฟล์ .env และ volume ถาวร
docker run -d --name woodlaser-studio --env-file .env -p 3000:3000 -v woodlaser_data:/app/data woodlaser-studio:latest

# ตัวอย่างการเปลี่ยน URL_BASE ตอนรันโดยไม่ต้อง build image ใหม่
docker run -d --name woodlaser-studio --env-file .env -e URL_BASE=/kaset-fair -p 3000:3000 -v woodlaser_data:/app/data woodlaser-studio:latest
```

- Healthcheck endpoint: `GET /healthz` (และ `GET ${URL_BASE}/api/health`)

---

## วิธีเปิดลิงก์ออนไลน์ด้วย Cloudflare Quick Tunnel (ให้ลูกค้าสแกน QR จาก 4G/5G)

เมื่อใช้เครื่องคอมพิวเตอร์หน้าร้านรันที่ `http://localhost:3000` ให้เปิดอีก 1 หน้าต่าง Terminal แล้วรัน:

```powershell
npm run tunnel
```
*(หรือรัน `npx -y cloudflared tunnel --url http://localhost:3000`)*

1. คัดลอกลิงก์ `https://xxxx.trycloudflare.com` ที่ได้จาก Terminal
2. เปิดหน้า Admin → แท็บ **ตั้งค่าร้าน & สต็อก** → วางในช่อง **Public Base URL** → กด **บันทึกการตั้งค่า**
3. QR สแกนส่งรูปใน `/shop` ขั้นตอนที่ 2 จะชี้ไปที่ `https://xxxx.trycloudflare.com/upload/...` อัตโนมัติ ทำให้ลูกค้าใช้เน็ตมือถือสแกนส่งรูปเข้าเครื่องหน้าร้านได้ทันที

---

## การตั้งค่า Google Sheets & Google Drive กลาง (สำหรับ Staff หลายคน)

### โครงสร้างโฟลเดอร์ออเดอร์อัตโนมัติ (ทั้งในเครื่องและบน Google Drive)
ทุกออเดอร์จะถูกจัดเก็บแยกโฟลเดอร์ตามเลขคิว + ชื่อลูกค้า และแยกรูปต้นฉบับกับงานคัสตอมดังนี้:

```text
WoodLaser-Orders/
└─ Q001_ชื่อลูกค้า/
   ├─ 01_raw/
   │  ├─ manifest.json
   │  ├─ Q001_ชื่อลูกค้า_raw_01_main.png
   │  └─ Q001_ชื่อลูกค้า_raw_02_signature_....png
   └─ 02_custom/
      ├─ Q001_ชื่อลูกค้า_custom_preview.png
      ├─ Q001_ชื่อลูกค้า_custom_laser_bw.png
      ├─ Q001_ชื่อลูกค้า_custom_lightburn.svg
      └─ Q001_ชื่อลูกค้า_design.json
```

- **ในเครื่องหน้าร้าน:** เก็บที่ `server/order-designs/<orderId>/` และฐานข้อมูลคิวอยู่ที่ `server/orders.json`
- **บน Google Drive:**
  1. เปิด Google Sheets เปล่า → เมนู **ส่วนขยาย (Extensions) → Apps Script**
  2. คัดลอกโค้ดจากปุ่ม **ลิงก์ Google Sheets** ในหน้า `จดออเดอร์` (จากไฟล์ [src/data/appsScriptTemplate.ts](src/data/appsScriptTemplate.ts)) ไปวางแล้วกด **Deploy → New deployment → Web app (`Who has access: Anyone`)**
  3. นำ Web App URL มาใส่ในหน้า `จดออเดอร์ → ลิงก์ Google Sheets` และกดทดสอบเชื่อมต่อ (และกดอนุญาตสิทธิ์ Drive/Sheets บนบัญชี Google)
  4. ในแท็บ **ตั้งค่าร้าน & สต็อก** วาง URL หรือ Folder ID ของโฟลเดอร์ Google Drive ที่แชร์ให้ Staff ทุกคนลงในช่อง **ลิงก์หรือ ID โฟลเดอร์แชร์ให้ Staff** แล้วกดบันทึก

---

## การตั้งค่าถาวร & การสำรองข้อมูล

- **บันทึกถาวรในเครื่อง:** ค่าตั้งค่าทั้งหมดถูกบันทึกไว้ที่ [server/local-config.json](server/local-config.json) (ปิดโปรแกรมหรือรีสตาร์ทเครื่อง ค่าทั้งหมดยังอยู่ครบ)
- **ย้ายเครื่องด้วยไฟล์:** กดปุ่ม **Export .json** ที่หน้า **ตั้งค่าร้าน & สต็อก** เพื่อดาวน์โหลดไฟล์ `woodlaser-settings-backup.json` (ไม่รวม API Key) และนำไปกด **Import .json** บนเครื่องอื่นได้ทันที
- **ซิงค์ผ่าน Google Sheet (`Settings`):** เมื่อเชื่อม Apps Script แล้ว กดบันทึกจะซิงค์ค่าขึ้นชีต `Settings` อัตโนมัติ และกด **ซิงค์ขึ้น Sheet** / **ดึงจาก Sheet** ได้ตลอดเวลา
- **ตั้งค่า AI Key:** กดปุ่ม **ตั้งค่า AI API** มุมขวาบนเพื่อใส่ Gemini หรือ OpenAI API Key (หรือกำหนดผ่านไฟล์ `.env`: `GEMINI_API_KEY`, `OPENAI_API_KEY`, `AI_PROVIDER`)

---

## โครงสร้างไฟล์สำคัญ

```text
e:\User\kaset-fair\
├── server/
│   ├── index.ts                 # Express API + Public Storefront + Upload Session + Static dist/
│   ├── config.ts                # โหลด/บันทึกตั้งค่า, Blank Catalog, ตัดสต็อกอัตโนมัติ
│   ├── ordersService.ts         # จัดการคิว, สร้างโฟลเดอร์ 01_raw / 02_custom, ซิงค์ Sheets/Drive
│   ├── exportService.ts         # แปลง PNG -> LightBurn SVG (Potrace)
│   ├── uploadSessionService.ts  # เซสชันชั่วคราวใน RAM สำหรับ QR ส่งรูปจากมือถือ
│   └── aiService.ts             # เชื่อม Gemini / OpenAI แปลงภาพเป็นการ์ตูนลายเส้น
├── src/
│   ├── App.tsx                  # หน้าหลัก Admin + Routing (/shop, /upload/:sessionId)
│   ├── types.ts                 # TypeScript interfaces กลาง
│   ├── data/
│   │   ├── woodPresets.ts       # ขนาด/รูปทรงแผ่นไม้ 7 แบบ
│   │   └── appsScriptTemplate.ts# เทมเพลต Google Apps Script (Orders 21 คอลัมน์ + Drive + Settings)
│   └── components/
│       ├── CustomerPortal.tsx   # หน้าลูกค้า 3 ขั้นตอน + QR Add LINE + QR ส่งรูปมือถือ
│       ├── MobileUploadPage.tsx # หน้าอัปโหลด/เซ็นชื่อบนมือถือ (/upload/:sessionId)
│       ├── ShopSettingsPage.tsx # หน้าตั้งค่าร้าน, ราคา, LINE OA, Drive กลาง, Export/Import & สต็อก
│       ├── OrderTracker.tsx     # หน้าจดคิวและจัดการออเดอร์ + Google Sheets
│       └── BannerStudio.tsx     # หน้าออกแบบแบนเนอร์/โปสเตอร์ A4
└── package.json
```

---

## แก้ปัญหาที่พบบ่อย

- **ลูกค้าสแกน QR แล้วเข้าหน้าเว็บไม่ได้:** ตรวจสอบว่าเปิด `npm start` บนพอร์ต `3000` และรัน `npm run tunnel` อยู่ พร้อมนำลิงก์ `https://...trycloudflare.com` ไปใส่ในช่อง **Public Base URL** และกด **บันทึกการตั้งค่า** แล้ว
- **รูปไม่ขึ้น Google Drive หรือไม่มีแท็บ `Settings` ในชีต:** ตรวจสอบว่าวาง Apps Script เวอร์ชันล่าสุดจาก [src/data/appsScriptTemplate.ts](src/data/appsScriptTemplate.ts) แล้วกด **Deploy → Manage deployments → New version** และอนุญาตสิทธิ์ DriveApp แล้ว
- **ขึ้นสถานะ `หมดชั่วคราว` บนหน้าลูกค้า:** ไปที่แท็บ **ตั้งค่าร้าน & สต็อก** แล้วเพิ่มสต็อกหรือติ๊ก **ไม่จำกัด** ที่รูปทรงนั้นหรือที่ **สต็อกชิป NFC**

export const GOOGLE_APPS_SCRIPT_CODE = `// วางโค้ดนี้ใน Google Sheets > ส่วนขยาย (Extensions) > Apps Script
const SHEET_NAME = 'Orders';
const SETTINGS_SHEET_NAME = 'Settings';
const DRIVE_FOLDER_NAME = 'WoodLaser-Orders';
const HEADERS = [
  'เลขคิว', 'วันเวลา', 'ชื่อลูกค้า', 'ติดต่อ', 'ทรงไม้', 'รูปแบบ',
  'ข้อความสลัก', 'NFC', 'ลิงก์ NFC', 'จำนวน', 'ราคา/ชิ้น',
  'ยอดรวม', 'ต้นทุน', 'กำไร', 'ชำระเงิน', 'สถานะ', 'หมายเหตุ',
  'โฟลเดอร์ Drive', 'โฟลเดอร์รูปรอ (01_raw)', 'รูปคัสตอม (02_custom)', 'ไฟล์ LightBurn SVG',
  'วิธีรับสินค้า', 'ค่าส่ง', 'ที่อยู่จัดส่ง'
];

function getOrCreateSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0 || sheet.getLastColumn() < HEADERS.length) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.getRange(1, 1, 1, HEADERS.length)
      .setFontWeight('bold')
      .setBackground('#F3E8D8');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getOrCreateChildFolder(parent, name) {
  const folders = parent.getFoldersByName(name);
  if (folders.hasNext()) return folders.next();
  return parent.createFolder(name);
}

function resolveRootFolder(order) {
  const folderId = String((order && order.driveRootFolderId) || '').trim();
  if (folderId) {
    try {
      return { folder: DriveApp.getFolderById(folderId), error: '' };
    } catch (err) {
      return {
        folder: null,
        error: 'เปิดโฟลเดอร์ Google Drive ID "' + folderId + '" ไม่ได้ (' + String(err) + ') — ตรวจสอบว่าแชร์สิทธิ์ Editor ให้บัญชีเจ้าของสคริปต์แล้ว'
      };
    }
  }
  try {
    const rootName = String((order && order.driveRootFolderName) || DRIVE_FOLDER_NAME).trim() || DRIVE_FOLDER_NAME;
    return { folder: getOrCreateChildFolder(DriveApp, rootName), error: '' };
  } catch (err) {
    return {
      folder: null,
      error: 'เข้าถึง Google Drive ไม่ได้ (' + String(err) + ') — กรุณาเปิด Apps Script แล้วกด Run เพื่ออนุญาตสิทธิ์ Google Drive'
    };
  }
}

function upsertFile(folder, fileName, blob) {
  const existing = folder.getFilesByName(fileName);
  while (existing.hasNext()) {
    existing.next().setTrashed(true);
  }
  return folder.createFile(blob);
}

function saveDriveAssets(order) {
  let driveFolderUrl = '';
  let rawFolderUrl = '';
  let mockupUrl = '';
  let svgUrl = '';
  let driveError = '';

  const hasCustom = Array.isArray(order.customFiles) && order.customFiles.length > 0;
  const hasRaw = Array.isArray(order.rawFiles) && order.rawFiles.length > 0;
  if (!hasCustom && !hasRaw && !order.mockupBase64 && !order.svgContent) {
    return { driveFolderUrl, rawFolderUrl, mockupUrl, svgUrl, driveError };
  }

  try {
    const resolved = resolveRootFolder(order);
    if (resolved.error || !resolved.folder) {
      return { driveFolderUrl, rawFolderUrl, mockupUrl, svgUrl, driveError: resolved.error || 'ไม่พบโฟลเดอร์ Drive' };
    }
    const rootFolder = resolved.folder;
    const orderFolderName =
      String(order.orderFolderName || ((order.queueNo || 'Q') + '_' + (order.customerName || 'customer'))).trim();
    const orderFolder = getOrCreateChildFolder(rootFolder, orderFolderName);
    driveFolderUrl = orderFolder.getUrl();

    if (hasRaw) {
      const rawFolder = getOrCreateChildFolder(orderFolder, '01_raw');
      rawFolderUrl = rawFolder.getUrl();
      for (let i = 0; i < order.rawFiles.length; i++) {
        const rf = order.rawFiles[i];
        if (!rf || !rf.base64) continue;
        const bytes = Utilities.base64Decode(rf.base64);
        const blob = Utilities.newBlob(bytes, rf.mimeType || 'image/png', rf.fileName || ('raw_' + (i + 1) + '.png'));
        upsertFile(rawFolder, rf.fileName, blob);
      }
    }

    if (hasCustom || order.mockupBase64 || order.svgContent) {
      const customFolder = getOrCreateChildFolder(orderFolder, '02_custom');
      if (hasCustom) {
        for (let i = 0; i < order.customFiles.length; i++) {
          const cf = order.customFiles[i];
          if (!cf || !cf.base64) continue;
          const bytes = Utilities.base64Decode(cf.base64);
          const blob = Utilities.newBlob(bytes, cf.mimeType || 'application/octet-stream', cf.fileName);
          const file = upsertFile(customFolder, cf.fileName, blob);
          if (cf.fileName.indexOf('_custom_preview.png') !== -1) mockupUrl = file.getUrl();
          if (cf.fileName.indexOf('_custom_lightburn.svg') !== -1) svgUrl = file.getUrl();
        }
      } else {
        const prefix = (order.queueNo || 'Q') + '_' + (order.customerName || 'customer');
        if (order.mockupBase64) {
          const bytes = Utilities.base64Decode(order.mockupBase64);
          const file = upsertFile(customFolder, prefix + '_custom_preview.png', Utilities.newBlob(bytes, 'image/png', prefix + '_custom_preview.png'));
          mockupUrl = file.getUrl();
        }
        if (order.svgContent) {
          const file = upsertFile(customFolder, prefix + '_custom_lightburn.svg', Utilities.newBlob(order.svgContent, 'image/svg+xml', prefix + '_custom_lightburn.svg'));
          svgUrl = file.getUrl();
        }
      }
    }
  } catch (err) {
    driveError = String(err);
  }
  return { driveFolderUrl, rawFolderUrl, mockupUrl, svgUrl, driveError };
}

function saveSettingsToSheet(settingsObj, apiConfigObj) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SETTINGS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SETTINGS_SHEET_NAME);
  }
  sheet.getRange('A1:B2').setValues([
    ['updatedAt', new Date().toISOString()],
    ['settingsJson', JSON.stringify(settingsObj || {})]
  ]);
  if (apiConfigObj && typeof apiConfigObj === 'object') {
    sheet.getRange('A3:B3').setValues([
      ['apiConfigJson', JSON.stringify(apiConfigObj)]
    ]);
  }
  return { ok: true, message: 'บันทึกการตั้งค่าร้านและ API ลงชีต "Settings" แล้ว' };
}

function loadSettingsFromSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SETTINGS_SHEET_NAME);
  if (!sheet) {
    return { ok: false, error: 'ยังไม่พบชีต "Settings" กรุณากดซิงค์ตั้งค่าขึ้น Sheet ก่อน' };
  }
  const raw = String(sheet.getRange('B2').getValue() || '').trim();
  if (!raw) {
    return { ok: false, error: 'ยังไม่มีข้อมูลการตั้งค่าในชีต "Settings"' };
  }
  const rawApi = String(sheet.getRange('B3').getValue() || '').trim();
  let apiConfig = {};
  if (rawApi) {
    try {
      apiConfig = JSON.parse(rawApi);
    } catch (err) {
      apiConfig = {};
    }
  }
  return { ok: true, settings: JSON.parse(raw), apiConfig: apiConfig };
}

function toRow(o, existingRow) {
  const assets = saveDriveAssets(o);
  const driveFolderUrl = assets.driveFolderUrl || (existingRow ? existingRow[17] || '' : '');
  const rawFolderUrl = assets.rawFolderUrl || (existingRow ? existingRow[18] || '' : '');
  const mockupUrl = assets.mockupUrl || (existingRow ? existingRow[19] || '' : '');
  const svgUrl = assets.svgUrl || (existingRow ? existingRow[20] || '' : '');
  return [
    o.queueNo || '',
    o.createdAt || '',
    o.customerName || '',
    o.contact || '',
    o.woodShape || '',
    o.styleType || '',
    o.engravedText || '',
    o.hasNfc || '',
    o.nfcLink || '',
    o.quantity || 1,
    o.unitPrice || 0,
    o.totalPrice || 0,
    o.totalCost || 0,
    o.profit || 0,
    o.paymentStatus || '',
    o.status || '',
    o.notes || '',
    driveFolderUrl,
    rawFolderUrl,
    mockupUrl,
    svgUrl,
    o.deliveryMethod || 'รับที่บูธ',
    o.shippingFee || 0,
    o.shippingAddress || '',
    assets
  ];
}

function upsertOrder(sheet, order) {
  const values = sheet.getDataRange().getValues();
  let existingRowIdx = -1;
  let existingRow = null;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(order.queueNo)) {
      existingRowIdx = i;
      existingRow = values[i];
      break;
    }
  }
  const rowWithMeta = toRow(order, existingRow);
  const assets = rowWithMeta.pop();
  if (existingRowIdx !== -1) {
    sheet.getRange(existingRowIdx + 1, 1, 1, HEADERS.length).setValues([rowWithMeta]);
  } else {
    sheet.appendRow(rowWithMeta);
  }
  return assets;
}

function authDrive() {
  const f = DriveApp.getRootFolder().createFile('_auth_test.txt', 'ok');
  f.setTrashed(true);
  Logger.log('AUTH DRIVE OK!');
}

function testDriveConnection(data) {
  const resolved = resolveRootFolder(data || {});
  if (resolved.error || !resolved.folder) {
    return { ok: false, error: resolved.error || 'ไม่สามารถเปิดโฟลเดอร์ Google Drive ได้' };
  }
  const folder = resolved.folder;
  try {
    const probe = folder.createFile('_woodlaser_drive_test.txt', 'ok ' + new Date().toISOString(), MimeType.PLAIN_TEXT);
    probe.setTrashed(true);
    return {
      ok: true,
      folderName: folder.getName(),
      folderUrl: folder.getUrl(),
      message: 'ทดสอบอัปโหลดไฟล์เข้าโฟลเดอร์ "' + folder.getName() + '" สำเร็จ!'
    };
  } catch (err) {
    return {
      ok: false,
      error: 'ไม่มีสิทธิ์สร้างไฟล์ในโฟลเดอร์ "' + folder.getName() + '" (' + String(err) + ')'
    };
  }
}

function listDriveOrderFolders(data) {
  const resolved = resolveRootFolder(data);
  if (resolved.error || !resolved.folder) {
    return { ok: false, error: resolved.error || 'ไม่สามารถเปิดโฟลเดอร์ Google Drive ได้' };
  }
  const root = resolved.folder;
  const subIter = root.getFolders();
  const folders = [];
  while (subIter.hasNext() && folders.length < 40) {
    const sub = subIter.next();
    const files = [];
    const customIter = sub.getFoldersByName('02_custom');
    const targetFolder = customIter.hasNext() ? customIter.next() : sub;
    const fIter = targetFolder.getFiles();
    while (fIter.hasNext()) {
      const f = fIter.next();
      const mime = f.getMimeType() || '';
      if (mime.indexOf('image/png') === 0 || mime.indexOf('image/jpeg') === 0 || mime.indexOf('image/webp') === 0) {
        files.push({
          id: f.getId(),
          name: f.getName(),
          mimeType: mime,
          url: f.getUrl()
        });
      }
    }
    if (files.length > 0) {
      files.sort(function(a, b) {
        const aBw = a.name.indexOf('_laser_bw') !== -1 ? 0 : 1;
        const bBw = b.name.indexOf('_laser_bw') !== -1 ? 0 : 1;
        return aBw - bBw || a.name.localeCompare(b.name);
      });
      folders.push({
        folderName: sub.getName(),
        folderUrl: sub.getUrl(),
        updatedAt: sub.getLastUpdated().toISOString(),
        files: files
      });
    }
  }
  folders.sort(function(a, b) {
    return b.updatedAt.localeCompare(a.updatedAt);
  });
  return { ok: true, folders: folders };
}

function getDriveFilePayload(fileId) {
  const file = DriveApp.getFileById(String(fileId || '').trim());
  const blob = file.getBlob();
  return {
    ok: true,
    fileName: file.getName(),
    mimeType: blob.getContentType() || 'image/png',
    base64: Utilities.base64Encode(blob.getBytes())
  };
}

function extractDriveFolderIdFromUrl(url) {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  const m1 = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (m1 && m1[1]) return m1[1];
  const m2 = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m2 && m2[1]) return m2[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  return '';
}

function getOrderAssetFromDrive(data) {
  let orderFolder = null;
  const folderId = extractDriveFolderIdFromUrl(data && data.driveFolderUrl);
  if (folderId) {
    try {
      orderFolder = DriveApp.getFolderById(folderId);
    } catch (err) {
      orderFolder = null;
    }
  }
  if (!orderFolder) {
    const resolved = resolveRootFolder(data || {});
    if (resolved.error || !resolved.folder) {
      return { ok: false, error: resolved.error || 'ไม่สามารถเปิดโฟลเดอร์ Google Drive ได้' };
    }
    const folderName = String((data && data.orderFolderName) || '').trim();
    if (!folderName) {
      return { ok: false, error: 'ไม่ระบุชื่อโฟลเดอร์ออเดอร์บน Google Drive' };
    }
    const subIter = resolved.folder.getFoldersByName(folderName);
    if (!subIter.hasNext()) {
      return { ok: false, error: 'ไม่พบโฟลเดอร์ "' + folderName + '" บน Google Drive' };
    }
    orderFolder = subIter.next();
  }

  const assetKind = String((data && data.assetKind) || '').trim();
  const designIndex = Number(data && data.designIndex) || 0;
  const searchFolders = [];
  const customIter = orderFolder.getFoldersByName('02_custom');
  if (customIter.hasNext()) searchFolders.push(customIter.next());
  searchFolders.push(orderFolder);

  const suffixMatches = function(name) {
    if (assetKind === 'design') return name.slice(-12) === '_design.json';
    if (assetKind === 'svg') return name.slice(-21) === '_custom_lightburn.svg';
    if (assetKind === 'mockup') return name.slice(-19) === '_custom_preview.png';
    if (assetKind === 'laser-bw') return name.slice(-20) === '_custom_laser_bw.png';
    if (assetKind === 'slip') return name.indexOf('_payment_slip.') !== -1;
    return false;
  };

  const candidates = [];
  for (let i = 0; i < searchFolders.length; i++) {
    const fIter = searchFolders[i].getFiles();
    while (fIter.hasNext()) {
      const f = fIter.next();
      if (suffixMatches(f.getName())) {
        candidates.push(f);
      }
    }
    if (candidates.length > 0) break;
  }

  if (candidates.length === 0) {
    return { ok: false, error: 'ไม่พบไฟล์ประเภท "' + assetKind + '" ในโฟลเดอร์ Drive ของออเดอร์นี้' };
  }

  let chosen = candidates[0];
  if (designIndex > 0) {
    const tag = '_d' + (designIndex < 10 ? '0' + designIndex : String(designIndex)) + '_';
    for (let j = 0; j < candidates.length; j++) {
      if (candidates[j].getName().indexOf(tag) !== -1) {
        chosen = candidates[j];
        break;
      }
    }
  }

  const blob = chosen.getBlob();
  return {
    ok: true,
    fileName: chosen.getName(),
    mimeType: blob.getContentType() || 'application/octet-stream',
    base64: Utilities.base64Encode(blob.getBytes())
  };
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);

    if (data.action === 'saveSettings') {
      return ContentService.createTextOutput(JSON.stringify(saveSettingsToSheet(data.settings, data.apiConfig)))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (data.action === 'loadSettings') {
      return ContentService.createTextOutput(JSON.stringify(loadSettingsFromSheet()))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (data.action === 'listDriveOrders') {
      return ContentService.createTextOutput(JSON.stringify(listDriveOrderFolders(data)))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (data.action === 'testDrive') {
      return ContentService.createTextOutput(JSON.stringify(testDriveConnection(data)))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (data.action === 'getDriveFile') {
      return ContentService.createTextOutput(JSON.stringify(getDriveFilePayload(data.fileId)))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (data.action === 'getOrderAsset') {
      return ContentService.createTextOutput(JSON.stringify(getOrderAssetFromDrive(data)))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const sheet = getOrCreateSheet();

    if (data.action === 'ping') {
      return ContentService.createTextOutput(JSON.stringify({ ok: true, message: 'pong', scriptVersion: 3 }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (data.action === 'upsert' && data.order) {
      const assets = upsertOrder(sheet, data.order) || {};
      return ContentService.createTextOutput(JSON.stringify({
        ok: true,
        driveFolderUrl: assets.driveFolderUrl || '',
        rawFolderUrl: assets.rawFolderUrl || '',
        mockupUrl: assets.mockupUrl || '',
        svgUrl: assets.svgUrl || '',
        driveError: assets.driveError || ''
      })).setMimeType(ContentService.MimeType.JSON);
    } else if (data.action === 'syncAll' && Array.isArray(data.orders)) {
      const results = {};
      data.orders.forEach(function(o) {
        const a = upsertOrder(sheet, o);
        if (o && o.queueNo && a) results[o.queueNo] = a;
      });
      return ContentService.createTextOutput(JSON.stringify({ ok: true, results: results }))
        .setMimeType(ContentService.MimeType.JSON);
    } else if (data.action === 'delete' && data.queueNo) {
      const values = sheet.getDataRange().getValues();
      for (let i = values.length - 1; i >= 1; i--) {
        if (String(values[i][0]) === String(data.queueNo)) {
          sheet.deleteRow(i + 1);
        }
      }
    }

    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

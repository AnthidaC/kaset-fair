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
      return DriveApp.getFolderById(folderId);
    } catch (err) {
      // Fallback if ID is invalid or not shared with script owner
    }
  }
  const rootName = String((order && order.driveRootFolderName) || DRIVE_FOLDER_NAME).trim() || DRIVE_FOLDER_NAME;
  return getOrCreateChildFolder(DriveApp, rootName);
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

  const hasCustom = Array.isArray(order.customFiles) && order.customFiles.length > 0;
  const hasRaw = Array.isArray(order.rawFiles) && order.rawFiles.length > 0;
  if (!hasCustom && !hasRaw && !order.mockupBase64 && !order.svgContent) {
    return { driveFolderUrl, rawFolderUrl, mockupUrl, svgUrl };
  }

  try {
    const rootFolder = resolveRootFolder(order);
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
    // ข้ามหากยังไม่ได้อนุญาตสิทธิ์ DriveApp
  }
  return { driveFolderUrl, rawFolderUrl, mockupUrl, svgUrl };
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
  const rowWithMeta = toRow(order, null);
  const assets = rowWithMeta.pop();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(order.queueNo)) {
      const merged = toRow(order, values[i]);
      const mergedAssets = merged.pop();
      sheet.getRange(i + 1, 1, 1, HEADERS.length).setValues([merged]);
      return mergedAssets;
    }
  }
  sheet.appendRow(rowWithMeta);
  return assets;
}

function listDriveOrderFolders(data) {
  const root = resolveRootFolder(data);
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
    if (data.action === 'getDriveFile') {
      return ContentService.createTextOutput(JSON.stringify(getDriveFilePayload(data.fileId)))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const sheet = getOrCreateSheet();

    if (data.action === 'ping') {
      return ContentService.createTextOutput(JSON.stringify({ ok: true, message: 'pong' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (data.action === 'upsert' && data.order) {
      const assets = upsertOrder(sheet, data.order) || {};
      return ContentService.createTextOutput(JSON.stringify({
        ok: true,
        driveFolderUrl: assets.driveFolderUrl || '',
        rawFolderUrl: assets.rawFolderUrl || '',
        mockupUrl: assets.mockupUrl || '',
        svgUrl: assets.svgUrl || ''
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

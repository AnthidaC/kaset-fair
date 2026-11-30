export interface LaserSticker {
  id: string;
  label: string;
  category: 'ความรัก' | 'น่ารัก' | 'ธรรมชาติ' | 'ไอคอน';
  pathData: string; // Designed on 0 0 24 24 viewBox
  strokeOnly?: boolean;
}

export const LASER_STICKERS: LaserSticker[] = [
  // ความรัก
  {
    id: 'heart-fill',
    label: 'หัวใจทึบ',
    category: 'ความรัก',
    pathData:
      'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
  },
  {
    id: 'heart-outline',
    label: 'หัวใจเส้น',
    category: 'ความรัก',
    strokeOnly: true,
    pathData:
      'M12 20.5S3.5 14.9 3.5 8.8A4.8 4.8 0 0 1 8.3 4c1.6 0 3 .8 3.7 2 .7-1.2 2.1-2 3.7-2a4.8 4.8 0 0 1 4.8 4.8c0 6.1-8.5 11.7-8.5 11.7Z',
  },
  {
    id: 'double-heart',
    label: 'หัวใจคู่',
    category: 'ความรัก',
    strokeOnly: true,
    pathData:
      'M9.5 18.5S3 14.3 3 9.7A3.7 3.7 0 0 1 6.7 6c1.2 0 2.3.6 2.8 1.6.5-1 1.6-1.6 2.8-1.6A3.7 3.7 0 0 1 16 9.7c0 4.6-6.5 8.8-6.5 8.8Zm7.2-1.5s4.3-2.9 4.3-6.1a2.6 2.6 0 0 0-2.6-2.6c-.9 0-1.7.5-2 1.2',
  },
  {
    id: 'infinity',
    label: 'อินฟินิตี้',
    category: 'ความรัก',
    strokeOnly: true,
    pathData:
      'M18.178 8c5.096 0 5.096 8 0 8-5.095 0-7.133-8-12.739-8-4.585 0-4.585 8 0 8 5.606 0 7.644-8 12.74-8z',
  },
  {
    id: 'bow',
    label: 'โบว์น่ารัก',
    category: 'ความรัก',
    strokeOnly: true,
    pathData:
      'M12 10.5c1.5-2.8 5.5-4.5 7.5-2.5s-.5 6.5-5 5.5c2 2.5 3.5 5 3.5 6.5m-6-9.5C10.5 7.7 6.5 6 4.5 8s.5 6.5 5 5.5c-2 2.5-3.5 5-3.5 6.5M12 13a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z',
  },
  {
    id: 'kiss-lip',
    label: 'ริบบิ้นหัวใจ',
    category: 'ความรัก',
    strokeOnly: true,
    pathData:
      'M3 12c2.5-3.5 5.5-3.5 9-1 3.5-2.5 6.5-2.5 9 1-2.5 4.5-6 6-9 6s-6.5-1.5-9-6Zm3 0c2 1 4 1.3 6 1.3s4-.3 6-1.3',
  },

  // น่ารัก
  {
    id: 'sparkles',
    label: 'วิ้งๆ',
    category: 'น่ารัก',
    pathData:
      'M12 2L14.2 8.2L20.5 10.5L14.2 12.8L12 19L9.8 12.8L3.5 10.5L9.8 8.2L12 2ZM19 16L19.9 18.1L22 19L19.9 19.9L19 22L18.1 19.9L16 19L18.1 18.1L19 16Z',
  },
  {
    id: 'star-fill',
    label: 'ดาวทึบ',
    category: 'น่ารัก',
    pathData:
      'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z',
  },
  {
    id: 'star-outline',
    label: 'ดาวเส้น',
    category: 'น่ารัก',
    strokeOnly: true,
    pathData:
      'M12 2.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9L12 2.5z',
  },
  {
    id: 'paw',
    label: 'อุ้งเท้าน้อง',
    category: 'น่ารัก',
    pathData:
      'M12 13.5c-2.8 0-5.2 2.2-5.2 4.6 0 1.6 1.3 2.7 3 2.7 1 0 1.6-.4 2.2-.4s1.2.4 2.2.4c1.7 0 3-1.1 3-2.7 0-2.4-2.4-4.6-5.2-4.6ZM6.2 11.8c1.1 0 2-1.1 2-2.4S7.3 7 6.2 7s-2 1.1-2 2.4.9 2.4 2 2.4Zm3.8-3.6c1.1 0 2-1.2 2-2.6S11.1 3 10 3 8 4.2 8 5.6s.9 2.6 2 2.6Zm4 0c1.1 0 2-1.2 2-2.6S15.1 3 14 3s-2 1.2-2 2.6.9 2.6 2 2.6Zm3.8 3.6c1.1 0 2-1.1 2-2.4S18.9 7 17.8 7s-2 1.1-2 2.4.9 2.4 2 2.4Z',
  },
  {
    id: 'crown',
    label: 'มงกุฎ',
    category: 'น่ารัก',
    strokeOnly: true,
    pathData: 'M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4L3 18Zm0 2.5h18',
  },
  {
    id: 'smiley',
    label: 'หน้ายิ้ม',
    category: 'น่ารัก',
    strokeOnly: true,
    pathData:
      'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.5 14s1.3 2 3.5 2 3.5-2 3.5-2M9 9.5h.01M15 9.5h.01',
  },
  {
    id: 'cat-face',
    label: 'หน้าแมว',
    category: 'น่ารัก',
    strokeOnly: true,
    pathData:
      'M5 10V4l4 3h6l4-3v6c1 1.5 1.5 3 1.5 4.5 0 3.6-3.8 6-8.5 6s-8.5-2.4-8.5-6C3.5 13 4 11.5 5 10Zm4 3h.01M15 13h.01M10.8 15.5l1.2 1 1.2-1',
  },
  {
    id: 'bear-face',
    label: 'หน้าหมี',
    category: 'น่ารัก',
    strokeOnly: true,
    pathData:
      'M6.5 8.5a2.8 2.8 0 1 1 2.7-3.5M17.5 8.5a2.8 2.8 0 1 0-2.7-3.5M12 20a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15Zm-2.5-8.5h.01M14.5 11.5h.01M10.5 15a2.2 2.2 0 0 0 3 0M12 13.5v1.3',
  },

  // ธรรมชาติ
  {
    id: 'flower',
    label: 'ดอกไม้',
    category: 'ธรรมชาติ',
    strokeOnly: true,
    pathData:
      'M12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Zm0-4.5c1.8 0 3 1.3 2.5 3.2 1.8-.6 3.5.5 3.5 2.3s-1.5 2.6-3.2 2.1c1.2 1.5.5 3.6-1.2 4.1-1.3.4-2.6-.3-3.1-1.5-.5 1.2-1.8 1.9-3.1 1.5-1.7-.5-2.4-2.6-1.2-4.1-1.7.5-3.2-.3-3.2-2.1s1.7-2.9 3.5-2.3C9 4.3 10.2 3 12 3Z',
  },
  {
    id: 'clover',
    label: 'ใบโคลเวอร์ 4 แฉก',
    category: 'ธรรมชาติ',
    strokeOnly: true,
    pathData:
      'M12 12c-3-4-7-2.5-7 0s4 4 7 0Zm0 0c3-4 7-2.5 7 0s-4 4-7 0Zm0 0c-4-3-2.5-7 0-7s4 4 0 7Zm0 0c4 3 2.5 7 0 7s-4-4 0-7Zm0 3c.5 3 2.5 5 5 6',
  },
  {
    id: 'leaf',
    label: 'ใบไม้',
    category: 'ธรรมชาติ',
    strokeOnly: true,
    pathData:
      'M5 19C5 11 10 5 20 4c-1 10-7 15-15 15Zm0 0 9-9',
  },
  {
    id: 'butterfly',
    label: 'ผีเสื้อ',
    category: 'ธรรมชาติ',
    strokeOnly: true,
    pathData:
      'M12 8v10m0-8c-2.5-4-8-5-8-1s3.5 5 8 4m0-3c2.5-4 8-5 8-1s-3.5 5-8 4m0 0c-3.5 0-6 2.5-5 5.5 1 2 4 1.5 5-1.5m0-4c3.5 0 6 2.5 5 5.5-1 2-4 1.5-5-1.5',
  },
  {
    id: 'sun',
    label: 'พระอาทิตย์',
    category: 'ธรรมชาติ',
    strokeOnly: true,
    pathData:
      'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-13v2m0 14v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M3 12h2m14 0h2M4.9 19.1l1.4-1.4m11.4-11.4 1.4-1.4',
  },
  {
    id: 'moon',
    label: 'พระจันทร์เสี้ยว',
    category: 'ธรรมชาติ',
    pathData:
      'M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z',
  },

  // ไอคอนทั่วไป & NFC
  {
    id: 'nfc-wave',
    label: 'ไอคอน NFC',
    category: 'ไอคอน',
    strokeOnly: true,
    pathData:
      'M6 8.5a6.5 6.5 0 0 1 0 7M9.5 6.5a9.5 9.5 0 0 1 0 11M13 4.5a12.5 12.5 0 0 1 0 15M16.5 2.5a15.5 15.5 0 0 1 0 19',
  },
  {
    id: 'music',
    label: 'โน้ตดนตรี',
    category: 'ไอคอน',
    strokeOnly: true,
    pathData: 'M9 18V5l10-2v13M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm10-2a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  },
  {
    id: 'coffee',
    label: 'แก้วกาแฟ',
    category: 'ไอคอน',
    strokeOnly: true,
    pathData: 'M5 10h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4v-6Zm11 1h2a2.5 2.5 0 0 1 0 5h-2M8 5c0-1 1-1.5 1-2.5M12 5c0-1 1-1.5 1-2.5',
  },
  {
    id: 'camera',
    label: 'กล้องถ่ายรูป',
    category: 'ไอคอน',
    strokeOnly: true,
    pathData:
      'M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8Zm8 7.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  },
  {
    id: 'grad-cap',
    label: 'หมวกรับปริญญา',
    category: 'ไอคอน',
    strokeOnly: true,
    pathData: 'M2 10l10-5 10 5-10 5-10-5Zm4 2v5c2.5 2 9.5 2 12 0v-5M21 10.5V16',
  },
  {
    id: 'lightning',
    label: 'สายฟ้า',
    category: 'ไอคอน',
    pathData: 'M13 2L4.5 13.5H11L10 22L19.5 10.5H13L13 2Z',
  },
  {
    id: 'flame',
    label: 'เปลวไฟ',
    category: 'ไอคอน',
    strokeOnly: true,
    pathData:
      'M12 2c.5 3.5-2 5-2 8 0 1.7 1.3 3 3 3s3-1.3 3-3c0-1.5-.8-2.8-1.5-3.8 2.8 1.5 4.5 4.4 4.5 7.5a7 7 0 1 1-14 0c0-4.2 3.2-7.8 7-11.7Z',
  },
  {
    id: 'diamond',
    label: 'เพชร',
    category: 'ไอคอน',
    strokeOnly: true,
    pathData: 'M6 4h12l4 5-10 12L2 9l4-5Zm-4 5h20M8.5 4l3.5 17L15.5 4',
  },
];

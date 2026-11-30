export interface FontOption {
  id: string;
  label: string;
  fontFamily: string;
  category: 'ลายมือน่ารัก' | 'ตัวเขียนสวย' | 'โมเดิร์นชัด';
  sample: string;
}

export const FONT_OPTIONS: FontOption[] = [
  {
    id: 'mali',
    label: 'Mali (มะลิ)',
    fontFamily: 'Mali',
    category: 'ลายมือน่ารัก',
    sample: 'รักแม่ • Mom',
  },
  {
    id: 'itim',
    label: 'Itim (ไอติม)',
    fontFamily: 'Itim',
    category: 'ลายมือน่ารัก',
    sample: 'น่ารัก • Cute',
  },
  {
    id: 'sriracha',
    label: 'Sriracha (ศรีราชา)',
    fontFamily: 'Sriracha',
    category: 'ลายมือน่ารัก',
    sample: 'พวงกุญแจ • Dad',
  },
  {
    id: 'charm',
    label: 'Charm (ชาม)',
    fontFamily: 'Charm',
    category: 'ตัวเขียนสวย',
    sample: 'อักษรไทย • Love',
  },
  {
    id: 'pacifico',
    label: 'Pacifico (พู่กัน)',
    fontFamily: 'Pacifico',
    category: 'ตัวเขียนสวย',
    sample: 'Mom & Dad',
  },
  {
    id: 'dancing',
    label: 'Dancing Script',
    fontFamily: 'Dancing Script',
    category: 'ตัวเขียนสวย',
    sample: 'Forever Love',
  },
  {
    id: 'caveat',
    label: 'Caveat (ลายมือ)',
    fontFamily: 'Caveat',
    category: 'ตัวเขียนสวย',
    sample: 'My Family',
  },
  {
    id: 'fredoka',
    label: 'Fredoka (มนหนา)',
    fontFamily: 'Fredoka',
    category: 'โมเดิร์นชัด',
    sample: 'KASET FAIR',
  },
  {
    id: 'prompt',
    label: 'Prompt (พร้อม)',
    fontFamily: 'Prompt',
    category: 'โมเดิร์นชัด',
    sample: 'คมชัด • 081-xxx',
  },
  {
    id: 'kanit',
    label: 'Kanit (คณิต)',
    fontFamily: 'Kanit',
    category: 'โมเดิร์นชัด',
    sample: 'เลเซอร์ชัด • NFC',
  },
];

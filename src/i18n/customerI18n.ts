import type { Layer, WoodShapeId } from '../types';

export type CustomerLang = 'th' | 'en' | 'zh';

export const CUSTOMER_LANG_ORDER: CustomerLang[] = ['th', 'en', 'zh'];

export const CUSTOMER_LANG_META: Record<
  CustomerLang,
  { code: string; nativeLabel: string; shortLabel: string }
> = {
  th: { code: 'TH', nativeLabel: 'ไทย', shortLabel: 'TH' },
  en: { code: 'EN', nativeLabel: 'EN', shortLabel: 'EN' },
  zh: { code: 'ZH', nativeLabel: '中文', shortLabel: '中文' },
};

export const CUSTOMER_LANG_STORAGE_KEY = 'woodcraft_customer_lang_v1';

export function parseCustomerLang(raw: string | null | undefined): CustomerLang | null {
  if (!raw) return null;
  const norm = raw.trim().toLowerCase();
  if (norm === 'th' || norm.startsWith('th-')) return 'th';
  if (norm === 'en' || norm.startsWith('en-')) return 'en';
  if (norm === 'zh' || norm.startsWith('zh-')) return 'zh';
  return null;
}

export function detectInitialLang(preferBrowserFallback = false): {
  lang: CustomerLang;
  explicit: boolean;
} {
  if (typeof window === 'undefined') {
    return { lang: 'th', explicit: false };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = parseCustomerLang(params.get('lang'));
    if (fromQuery) {
      return { lang: fromQuery, explicit: true };
    }
  } catch {
    // ignore URL parse issues
  }

  if (preferBrowserFallback) {
    try {
      const fromStorage = parseCustomerLang(window.localStorage.getItem(CUSTOMER_LANG_STORAGE_KEY));
      if (fromStorage) {
        return { lang: fromStorage, explicit: true };
      }
    } catch {
      // ignore storage errors
    }
    const fromNavigator = parseCustomerLang(typeof navigator !== 'undefined' ? navigator.language : null);
    if (fromNavigator) {
      return { lang: fromNavigator, explicit: false };
    }
  }

  return { lang: 'th', explicit: false };
}

export function appendLangToUrl(url: string, lang: CustomerLang): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return trimmed;
  try {
    const parsed = new URL(trimmed, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    parsed.searchParams.set('lang', lang);
    return trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? parsed.toString()
      : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    const sep = trimmed.includes('?') ? '&' : '?';
    return `${trimmed}${sep}lang=${encodeURIComponent(lang)}`;
  }
}

const BLANK_LABELS: Record<Exclude<CustomerLang, 'th'>, Record<WoodShapeId, string>> = {
  en: {
    'rounded-rect': 'Rounded Rectangle (3×5 cm)',
    'rect-medium': 'Medium Rectangle (2.85×4.3 cm)',
    oval: 'Classic Oval',
    'rounded-square': 'Rounded Square',
    circle: 'Round Circle',
    heart: 'Heart Shape',
    'coaster-square': 'Square Coaster (Recessed Well)',
    'coaster-round': 'Round Coaster (Ø 9 cm)',
  },
  zh: {
    'rounded-rect': '圆角长方形 (3×5 cm)',
    'rect-medium': '中号长方形 (2.85×4.3 cm)',
    oval: '经典椭圆形',
    'rounded-square': '圆角正方形',
    circle: '正圆形',
    heart: '爱心形',
    'coaster-square': '方形凹槽木杯垫',
    'coaster-round': '圆形木杯垫 (Ø 9 cm)',
  },
};

const PRESET_SUBTITLES: Record<Exclude<CustomerLang, 'th'>, Record<WoodShapeId, string>> = {
  en: {
    'rounded-rect': '30 × 50 mm (3 × 5 cm)',
    'rect-medium': '28.5 × 43.2 mm (2.85 × 4.3 cm)',
    oval: '32 × 48 mm (Classic)',
    'rounded-square': '35 × 40 mm (Compact Cute)',
    circle: '40 × 40 mm',
    heart: '42 × 40 mm',
    'coaster-square': '90 × 90 mm • 5 mm rim / Ø 80 mm well',
    'coaster-round': 'Ø 90 mm • 5 mm rim / Ø 80 mm well',
  },
  zh: {
    'rounded-rect': '30 × 50 mm (3 × 5 厘米)',
    'rect-medium': '28.5 × 43.2 mm (2.85 × 4.3 厘米)',
    oval: '32 × 48 mm (经典款)',
    'rounded-square': '35 × 40 mm (小巧可爱)',
    circle: '40 × 40 mm',
    heart: '42 × 40 mm',
    'coaster-square': '90 × 90 mm • 边框 5 mm / 凹槽 Ø 80 mm',
    'coaster-round': 'Ø 90 mm • 边框 5 mm / 凹槽 Ø 80 mm',
  },
};

const STYLE_TRANSLATIONS: Record<
  Exclude<CustomerLang, 'th'>,
  Record<string, { name: string; badge: string; description: string }>
> = {
  en: {
    'cute-doodle': {
      name: 'Cute Chibi Doodle',
      badge: 'Best Seller • People / Pets / Views',
      description: 'Round cheerful face, cute cheeks & crisp black hair. Automatically turns pets or scenery into cute doodles.',
    },
    'korean-outline': {
      name: 'Korean Minimal Outline',
      badge: 'Clean White Hair • Fast Laser',
      description: 'Clean minimal linework without heavy black fills. Great for portraits, pets, and fast engraving.',
    },
    'chibi-sticker': {
      name: 'Bold Sticker Line',
      badge: 'Thick Lines • Crisp at 3 cm',
      description: 'Bold rounded cartoon lines that stay super crisp even on compact 3 cm wooden keychains.',
    },
    'minimal-sketch': {
      name: 'Minimal Portrait & Scenery',
      badge: 'Elegant • Couples / Grad / Logos',
      description: 'True-to-life proportions with clean elegant strokes. Ideal for couples, graduation photos, scenery & logos.',
    },
    'full-sketch': {
      name: 'Full Scene Pen Sketch',
      badge: 'Full Frame • Balanced Shading',
      description: 'Keeps both subject and background with balanced pen-sketch shading optimized for wood laser engraving.',
    },
  },
  zh: {
    'cute-doodle': {
      name: '可爱 Q 版涂鸦风',
      badge: '热销 • 人像/萌宠/风景',
      description: '圆润大眼萌脸与精致黑发，自动把人像、宠物或风景画成治愈系卡通线稿。',
    },
    'korean-outline': {
      name: '韩系极简白描线稿',
      badge: '留白极简 • 雕刻更快速',
      description: '纯线条勾勒不涂黑，清新干净，适合人像、宠物与精致木质快速激光雕刻。',
    },
    'chibi-sticker': {
      name: '粗线萌系贴纸风',
      badge: '线条饱满 • 小尺寸也清晰',
      description: '加粗圆润卡通线条，即使在 3 厘米小钥匙扣上也清晰立体。',
    },
    'minimal-sketch': {
      name: '极简写实人像与风景',
      badge: '高级优雅 • 情侣/毕业照/徽标',
      description: '保留真实比例与干净线条，适合情侣合照、毕业照、风景或专属标志。',
    },
    'full-sketch': {
      name: '全景钢笔素描',
      badge: '完整构图 • 光影质感',
      description: '保留人物与背景完整构图，优化光影明暗，适合木质激光细节雕刻。',
    },
  },
};

const NFC_PRESET_TRANSLATIONS: Record<Exclude<CustomerLang, 'th'>, Record<string, string>> = {
  en: {
    'ชิ้นที่ 1': 'Piece 1',
    'ชิ้นที่ 2': 'Piece 2',
    'ลิงก์อื่นๆ': 'Other',
  },
  zh: {
    'ชิ้นที่ 1': '第 1 件',
    'ชิ้นที่ 2': '第 2 件',
    'ลิงก์อื่นๆ': '其他链接',
  },
};

export function getLocalizedBlankLabel(shapeId: WoodShapeId, fallbackLabel: string, lang: CustomerLang): string {
  if (lang === 'th') return fallbackLabel;
  return BLANK_LABELS[lang][shapeId] ?? fallbackLabel;
}

export function getLocalizedPresetSubtitle(
  shapeId: WoodShapeId,
  fallbackSubtitle: string,
  lang: CustomerLang,
): string {
  if (lang === 'th') return fallbackSubtitle;
  return PRESET_SUBTITLES[lang][shapeId] ?? fallbackSubtitle;
}

export function getLocalizedStyle(
  style: { id: string; name: string; badge: string; description: string },
  lang: CustomerLang,
): { id: string; name: string; badge: string; description: string } {
  if (lang === 'th') return style;
  const tr = STYLE_TRANSLATIONS[lang][style.id];
  if (!tr) return style;
  return { id: style.id, ...tr };
}

export function getLocalizedNfcPresetLabel(preset: string, lang: CustomerLang): string {
  if (lang === 'th') return preset;
  return NFC_PRESET_TRANSLATIONS[lang][preset] ?? preset;
}

export function getLocalizedCategoryLabel(
  category: 'keychain' | 'coaster',
  catalogFallback: string,
  lang: CustomerLang,
): string {
  if (lang === 'th') return catalogFallback;
  if (lang === 'en') {
    return category === 'coaster' ? 'Wooden Coaster (Recessed Center)' : 'Laser Wood Keychain';
  }
  return category === 'coaster' ? '木质杯垫（中央圆形凹槽）' : '激光雕刻木钥匙扣';
}

export interface CustomerCopy {
  pageTitle: string;
  header: {
    step1: string;
    step2: string;
    step3: string;
    cartCount: (count: number) => string;
    totalPrefix: string;
    autoCycleOn: string;
    autoCycleOff: string;
    startOverBtn: string;
    startOverConfirm: string;
    confirmYes: string;
    confirmCancel: string;
  };
  landing: {
    boothLine: string;
    brandBadge: string;
    nfcSpotlightPill: string;
    freeBackLogoPill: string;
    priceStartLabel: (price: number) => string;
    priceNfcLabel: (price: number) => string;
    heroTitleLead: string;
    heroTitleAccent: string;
    heroSubHeadline: string;
    heroSubtitle: string;
    useCases: [string, string, string, string, string];
    steps: Array<{ num: '01' | '02' | '03'; title: string; desc: string }>;
    footerEyebrow: string;
    startCta: string;
    priceStripSummary: (kcPrice: number, nfcTotalPrice: number, coasterPrice: number) => string;
    lineBadge: string;
    lineScanHint: string;
    step1Pill: string;
    step1Title: string;
    step1Sub: string;
    popIn1s: string;
    phoneNotifTitle: string;
    phoneNotifBadge: string;
    phoneProfileName: string;
    phoneProfileBio: string;
    phoneTapPill: string;
    phoneFooterCheck: string;
    step3Header: string;
    socialPreviews: Record<
      'facebook' | 'instagram' | 'tiktok' | 'spotify',
      { title: string; subtitle: string; cta: string }
    >;
    samplesTitle: string;
    samplesPriceBadge: (kcPrice: number, coasterPrice: number) => string;
    sampleItems: [string, string, string, string];
    keychainTitle: string;
    keychainSub: string;
    nfcBestSeller: string;
    nfcCardTitle: string;
    nfcCardSub: string;
    coasterTitle: string;
    coasterSub: string;
    lineTitle: (lineId: string) => string;
    lineSub: string;
    showcaseKeychainLabel: string;
    showcaseCoasterLabel: string;
    freeBackBadgeShort: string;
    readyBadgeShort: string;
  };
  step1: {
    title: string;
    subtitle: string;
    startingFrom: (price: number) => string;
    shapesHeading: string;
    cmUnit: string;
    recessLabel: string;
    soldOut: string;
    remaining: (stock: number) => string;
    readyToMake: string;
    nfcAddonTitle: (price: number) => string;
    nfcSoldOut: string;
    nfcRemaining: (stock: number) => string;
    nfcDesc: string;
    backHome: string;
    nextSoldOut: string;
    nextBtn: (price: number) => string;
  };
  step2: {
    tabPhoto: string;
    tabSignature: string;
    tabText: string;
    qrBadge: string;
    qrNewBtn: string;
    qrNewTitle: string;
    qrHint: string;
    qrReceived: string;
    uploadPhotoBtn: string;
    addMorePhotoBtn: string;
    photoListHeading: (count: number) => string;
    photoSelectHint: string;
    replacePhotoBtn: string;
    photoIndexBadge: (index: number) => string;
    applyingToPhoto: (index: number) => string;
    aiTitle: string;
    aiReady: string;
    aiNotConfigured: string;
    aiHintPlaceholder: string;
    aiCachedNotice: string;
    aiActivePill: string;
    aiCachedPill: string;
    aiRerollReady: string;
    aiRerollDone: string;
    aiRerollBtn: (remaining: number) => string;
    aiErrNoPhoto: string;
    aiErrNoKey: string;
    aiErrFailed: string;
    instantTitle: string;
    instantModes: {
      sketch: string;
      threshold: string;
      stamp: string;
    };
    openSigPadBtn: string;
    uploadSigBtn: string;
    addTextLabel: string;
    textPlaceholder: string;
    addBtn: string;
    fontLabel: string;
    fontQuickTip: string;
    stickerLabel: string;
    selectedPrefix: string;
    deleteLayerBtn: string;
    textOnWoodLabel: string;
    changeFontLabel: string;
    textSizeLabel: string;
    textCurveLabel: string;
    textStraight: string;
    textBoldLabel: string;
    adjustLineTitle: string;
    sigSensitivityLabel: string;
    lineIntensityLabel: string;
    lineThicknessLabel: string;
    addCartContinue: (cartCount: number) => string;
    changeShapeBtn: string;
    nextCheckoutBtn: (itemCount: number) => string;
    resetDesignBtn: string;
    resetDesignConfirm: string;
    resetDesignDone: string;
    loadDemoBtn: string;
    defaultNames: {
      artwork: string;
      sampleArt: string;
      signature: string;
      photoFromMobile: string;
      sigFromMobile: string;
      liveSigFromMobile: string;
      liveSig: string;
      cartoonPrefix: string;
      textPrefix: string;
      iconPrefix: string;
      emptyText: string;
    };
  };
  step3: {
    cartHeading: (count: number) => string;
    cartSubheading: string;
    addAnotherBtn: string;
    emptyCart: string;
    designBadge: (index: number) => string;
    perPiece: (price: number) => string;
    withNfc: string;
    noNfc: string;
    engravedTextPrefix: string;
    removeDesignTitle: string;
    nfcLinksTitle: string;
    addNfcLinkBtn: string;
    nfcUrlPlaceholder: string;
    removeLinkTitle: string;
    nfcCapacityPrefix: string;
    nfcOverflowWarning: string;
    subtotalLabel: (totalQty: number, designCount: number) => string;
    shippingLabel: string;
    grandTotalLabel: string;
    formTitle: string;
    nameLabel: string;
    namePlaceholder: string;
    contactLabel: string;
    contactPlaceholder: string;
    deliveryLabel: string;
    pickupTitle: string;
    pickupSub: string;
    shippingTitle: (fee: number) => string;
    shippingSub: string;
    pickupOnlyNote: string;
    addressLabel: string;
    addressPlaceholder: string;
    paymentLabel: string;
    paymentTransfer: string;
    paymentCash: string;
    paymentUnpaid: string;
    promptPayStep1Title: (amount: number) => string;
    expandQrTitle: string;
    expandQrAmount: (amount: number) => string;
    noPromptPayQr: string;
    promptPayDesc: string;
    accountNamePrefix: string;
    promptPayIdPrefix: string;
    promptPayAfterTransfer: string;
    expandQrFullBtn: string;
    slipStep2Title: string;
    slipQrBadge: string;
    slipQrNewBtn: string;
    slipQrNewTitle: string;
    slipQrHint: string;
    slipQrReceived: string;
    slipQrModalTitle: string;
    slipQrModalSubtitle: string;
    promptPayModalTitle: string;
    promptPayModalSubtitle: string;
    changeSlipBtn: string;
    attachSlipBtn: string;
    removeSlipBtn: string;
    slipAttachedNote: string;
    notesLabel: string;
    notesPlaceholder: string;
    backEditBtn: string;
    submitOrderBtn: (amount: number) => string;
    errMissingName: string;
    errMissingAddress: string;
    errEmptyCart: string;
    errSubmitFailed: string;
    modalAmountBadge: (amount: number) => string;
    modalCloseBtn: string;
  };
  receipt: {
    title: string;
    subtitleShipping: string;
    subtitlePickup: string;
    queueLabel: string;
    designsSuffix: (count: number) => string;
    piecesText: (qty: number) => string;
    withNfc: string;
    customerNameLabel: string;
    deliveryLabel: string;
    deliveryShipping: (fee: number) => string;
    deliveryPickup: string;
    shippingAddressLabel: string;
    grandTotalLabel: string;
    designNextBtn: string;
    backHomeBtn: string;
  };
  canvas: {
    woodLabel: string;
    centerX: string;
    centerXTitle: string;
    centerY: string;
    centerYTitle: string;
    deleteBtn: string;
    deleteTitle: string;
    safeGuide: string;
    zoomOutTitle: string;
    zoomInTitle: string;
    hintText: string;
  };
  signatureModal: {
    title: string;
    subtitle: string;
    penSize: string;
    undo: string;
    clear: string;
    cancel: string;
    confirm: string;
  };
  mobileUpload: {
    pageTitle: string;
    slipBadge: string;
    slipTitle: string;
    slipSubtitle: string;
    designBadge: string;
    designTitle: string;
    designSubtitle: string;
    checkingSession: string;
    expiredTitle: string;
    expiredDesc: string;
    slipSentTitle: string;
    designSentTitle: string;
    slipSentDesc: string;
    designSentDesc: string;
    resendSlipBtn: string;
    resendDesignBtn: string;
    tabPhoto: string;
    tabSigPhoto: string;
    tabDraw: string;
    pickSlipAlbum: string;
    pickAlbum: string;
    takeSlipPhoto: string;
    takePhoto: string;
    sendSlipNow: string;
    sendPhotoNow: string;
    drawHint: string;
    clearCanvas: string;
    sendSignature: string;
    errReadFile: string;
    errSendFailed: string;
  };
}

export const CUSTOMER_COPY: Record<CustomerLang, CustomerCopy> = {
  th: {
    pageTitle: 'WoodCraft NFC Studio — ออกแบบพวงกุญแจไม้เลเซอร์ & ชิป NFC',
    header: {
      step1: '1. เลือกทรงไม้',
      step2: '2. ออกแบบ',
      step3: '3. ยืนยันสั่งทำ',
      cartCount: (count) => `ตะกร้า (${count} แบบ)`,
      totalPrefix: 'รวม:',
      autoCycleOn: 'สลับภาษาอัตโนมัติ (กดเพื่อหยุด)',
      autoCycleOff: 'กดเพื่อเปิดสลับภาษาอัตโนมัติ',
      startOverBtn: 'เริ่มใหม่',
      startOverConfirm: 'เริ่มใหม่ทั้งหมด?',
      confirmYes: 'ยืนยัน',
      confirmCancel: 'ยกเลิก',
    },
    landing: {
      boothLine: 'บูธงานเกษตรแฟร์ • สลักโลโก้หลังฟรี • รอรับได้ใน 30 นาที',
      brandBadge: 'WOODCRAFT NFC STUDIO',
      nfcSpotlightPill: 'ไม่ต้องสแกน • ไม่ต้องโหลดแอป • แตะปุ๊บ เด้งปั๊บ!',
      freeBackLogoPill: 'สลักโลโก้หลังฟรีทุกชิ้น!',
      priceStartLabel: (price) => `เริ่มต้น ${price}฿`,
      priceNfcLabel: (price) => `+NFC เพียง ${price}฿`,
      heroTitleLead: 'แตะปุ๊บ',
      heroTitleAccent: 'เด้งโปรไฟล์ปั๊บ!',
      heroSubHeadline: 'นามบัตรพกพาส่วนตัว บนพวงกุญแจไม้ NFC',
      heroSubtitle:
        'แค่แตะหลังมือถือใครก็ได้ เด้ง Facebook • Instagram • TikTok • Spotify ทันทีใน 1 วิ! เลเซอร์รูปถ่าย พอร์ตเทรต หรือลายเซ็นได้ 100%',
      useCases: [
        'นามบัตรพกพา',
        'วาร์ป IG / TikTok',
        'เพลงเซอร์ไพรส์แฟน',
        'ของขวัญพอร์ตเทรต',
        'Portfolio / ร้านค้า',
      ],
      steps: [
        { num: '01', title: 'ส่งรูป / เซ็นชื่อสด', desc: 'แปลงลายเส้นเลเซอร์เฉพาะคุณ' },
        { num: '02', title: 'ใส่ลิงก์ NFC ส่วนตัว', desc: 'Facebook • IG • TikTok • Spotify' },
        { num: '03', title: 'ยิงเลเซอร์รอรับเลย', desc: 'ทำสดหน้าบูธ รอรับใน 30 นาที!' },
      ],
      footerEyebrow: 'แวะลองแตะของจริงที่บูธได้เลย! • สลักโลโก้หลังฟรีทุกชิ้น',
      startCta: 'แตะเพื่อเริ่มออกแบบเลย',
      priceStripSummary: (kcPrice, nfcTotalPrice, coasterPrice) =>
        `พวงกุญแจ ${kcPrice}฿ • +NFC ${nfcTotalPrice}฿ • ที่รองแก้ว ${coasterPrice}฿`,
      lineBadge: 'LINE • ADD FRIEND',
      lineScanHint: 'สแกนส่งรูป / สั่งทำได้เลย',
      step1Pill: 'แตะพวงกุญแจหลังมือถือ (iPhone & Android)',
      step1Title: 'ติดชิป NFC ด้านหลัง เคลือบเรซินใสเงา',
      step1Sub: 'ไม่ต้องใช้แบตเตอรี่ • กันน้ำ • แตะซ้ำได้ไม่จำกัด',
      popIn1s: 'เด้งใน 1 วิ!',
      phoneNotifTitle: '2. เปิดนามบัตร NFC',
      phoneNotifBadge: 'เด้งอัตโนมัติ',
      phoneProfileName: 'พิมพ์ชนก สุขสวัสดิ์',
      phoneProfileBio: 'ทักทายได้เลย แตะและเชื่อมทุกโซเชียลทันที!',
      phoneTapPill: 'กดปุ๊บ →',
      phoneFooterCheck: 'iPhone & Android • เปลี่ยนลิงก์ได้ตลอด',
      step3Header: '3. กดปุ่มไหน ไปหน้านั้นทันที!',
      socialPreviews: {
        facebook: {
          title: 'Facebook • พิมพ์ชนก สุขสวัสดิ์',
          subtitle: 'KU Kamphaeng Saen • แวะมาเดินงานเกษตรแฟร์กันค่า ✨',
          cta: '+ เพิ่มเพื่อน',
        },
        instagram: {
          title: 'Instagram • @pimchanok.ku',
          subtitle: 'เปิดหน้าโปรไฟล์ IG กดติดตาม & ดูสตอรี่ได้ทันที',
          cta: 'Follow IG',
        },
        tiktok: {
          title: 'TikTok • @pim.woodcraft',
          subtitle: 'วาร์ปเข้าช่อง TikTok ดูคลิปล่าสุดได้ในแตะเดียว',
          cta: 'เปิด TikTok',
        },
        spotify: {
          title: 'Spotify • Our Favorite Song ♫',
          subtitle: 'ส่งเพลงเซอร์ไพรส์ให้คนพิเศษ ฟังทันทีเมื่อแตะพวงกุญแจ',
          cta: 'เล่นเพลง',
        },
      },
      samplesTitle: 'ตัวอย่างลายจริง',
      samplesPriceBadge: (kcPrice, coasterPrice) => `${kcPrice}฿ / ที่รองแก้ว ${coasterPrice}฿`,
      sampleItems: ['การ์ตูนพอร์ตเทรต', 'ลายเซ็นสด', 'สัตว์เลี้ยงน่ารัก', 'ที่รองแก้วไม้'],
      keychainTitle: 'พวงกุญแจไม้',
      keychainSub: 'เลเซอร์รูป / ลายเซ็น',
      nfcBestSeller: 'ขายดี • แนะนำ',
      nfcCardTitle: 'พวงกุญแจ + NFC',
      nfcCardSub: 'แตะเด้งโปรไฟล์ 1 วิ',
      coasterTitle: 'ที่รองแก้วไม้',
      coasterSub: 'หลุมกลม 9 ซม.',
      lineTitle: (lineId) => `สแกน QR เพื่อ Add LINE ร้าน (${lineId})`,
      lineSub: 'ส่งรูปจากมือถือ หรือแวะลองแตะของจริงที่บูธได้เลย',
      showcaseKeychainLabel: 'พวงกุญแจการ์ตูน & ลายเซ็น',
      showcaseCoasterLabel: 'ที่รองแก้วไม้หลุมกลม',
      freeBackBadgeShort: 'สลักโลโก้หลังฟรี',
      readyBadgeShort: 'ทำสด รอรับได้เลย',
    },
    step1: {
      title: 'ขั้นตอนที่ 1: เลือกสินค้าและทรงแผ่นไม้',
      subtitle: 'เลือกประเภทสินค้า ทรงไม้ และตัวเลือก NFC ตามต้องการ',
      startingFrom: (price) => `เริ่มต้น ฿${price}`,
      shapesHeading: 'เลือกรูปทรงแผ่นไม้และสต็อกคงเหลือ',
      cmUnit: 'ซม.',
      recessLabel: 'หลุม Ø',
      soldOut: 'หมดชั่วคราว',
      remaining: (stock) => `เหลือ ${stock} ชิ้น`,
      readyToMake: 'พร้อมทำ',
      nfcAddonTitle: (price) => `ฝังชิป NFC อัจฉริยะ (+฿${price})`,
      nfcSoldOut: 'ชิป NFC หมดชั่วคราว',
      nfcRemaining: (stock) => `เหลือ ${stock} ชิป`,
      nfcDesc: 'แตะพวงกุญแจกับหลังมือถือเพื่อเปิด IG, LINE, เพลง Spotify หรือรูปความทรงจำได้ทันที',
      backHome: 'กลับหน้าแรก',
      nextSoldOut: 'ทรงนี้หมดชั่วคราว กรุณาเลือกทรงอื่น',
      nextBtn: (price) => `ถัดไป: ออกแบบลายเส้น (฿${price})`,
    },
    step2: {
      tabPhoto: 'รูป / การ์ตูน',
      tabSignature: 'เซ็นชื่อสด',
      tabText: 'ชื่อ & ไอคอน',
      qrBadge: 'สแกนส่งรูปจากมือถือ',
      qrNewBtn: 'QR ใหม่',
      qrNewTitle: 'สร้าง QR ใหม่',
      qrHint: 'เปิดกล้องมือถือสแกนเพื่อส่งรูปหรือลายเซ็นเข้าจอนี้ทันที (ไม่ต้องต่อสาย)',
      qrReceived: 'รับรูปจากมือถือแล้ว!',
      uploadPhotoBtn: 'อัปโหลดรูปของคุณ (คน / สัตว์เลี้ยง / โลโก้)',
      addMorePhotoBtn: 'เพิ่มรูปอีกใบลงแผ่นไม้ (ใส่ได้หลายรูป)',
      photoListHeading: (count) => `รูปบนแผ่นไม้ (${count} รูป)`,
      photoSelectHint: 'แตะเลือกรูปที่ต้องการเพื่อแปลงการ์ตูน AI หรือปรับเส้น',
      replacePhotoBtn: 'เปลี่ยนรูป',
      photoIndexBadge: (index) => `รูปที่ ${index}`,
      applyingToPhoto: (index) => `กำลังแต่ง: รูปที่ ${index}`,
      aiTitle: 'แปลงภาพเป็นการ์ตูนอัตโนมัติ (AI)',
      aiReady: 'AI การ์ตูนพร้อมใช้งาน',
      aiNotConfigured: 'รอตั้งค่า AI ที่หน้า Admin',
      aiHintPlaceholder: 'คำสั่งเพิ่มเติมให้ AI (ไม่บังคับ) เช่น ใส่แว่น / ยิ้มกว้าง / วาดเฉพาะหน้า',
      aiCachedNotice: 'เซฟภาพที่เจนไว้แล้ว — กดสลับดูสไตล์ที่เจนแล้วได้ฟรี ไม่เสียเครดิตเพิ่ม',
      aiActivePill: '✓ กำลังใช้แบบนี้อยู่',
      aiCachedPill: '✓ เจนแล้ว • กดสลับฟรี',
      aiRerollReady: 'ยังไม่ถูกใจ? ลองวาดใหม่ได้ 1 ครั้ง',
      aiRerollDone: 'เซฟภาพล่าสุดของรูปนี้ไว้แล้ว',
      aiRerollBtn: (remaining) => `วาดใหม่ (เหลือ ${remaining} ครั้ง)`,
      aiErrNoPhoto: 'กรุณาอัปโหลดรูปภาพก่อนกดแปลงลายเส้น',
      aiErrNoKey:
        'ยังไม่ได้ตั้งค่า AI API Key ที่ฝั่งร้าน (Admin → ปุ่ม "ตั้งค่า AI API" มุมขวาบน) — สามารถใช้โหมดสเก็ตช์ออฟไลน์ด้านล่างได้ทันทีครับ',
      aiErrFailed: 'แปลงภาพไม่สำเร็จ',
      instantTitle: 'ปรับลายเส้นทันที (ไม่ต้องรอ AI):',
      instantModes: {
        sketch: 'สเก็ตช์รูปถ่าย',
        threshold: 'โลโก้คมชัด',
        stamp: 'ตรายางเข้ม',
      },
      openSigPadBtn: 'เปิดกระดานเซ็นชื่อสดบนหน้าจอ',
      uploadSigBtn: 'อัปโหลดรูปลายเซ็นที่เขียนบนกระดาษ',
      addTextLabel: 'เพิ่มชื่อ / ข้อความ',
      textPlaceholder: 'พิมพ์ชื่อ เช่น Pim ♡',
      addBtn: 'เพิ่ม',
      fontLabel: 'เลือกฟอนต์',
      fontQuickTip: 'กดเปลี่ยนฟอนต์ได้ทันที',
      stickerLabel: 'เพิ่มไอคอนน่ารัก',
      selectedPrefix: 'กำลังเลือก:',
      deleteLayerBtn: 'ลบชิ้นนี้',
      textOnWoodLabel: 'ข้อความบนไม้',
      changeFontLabel: 'เปลี่ยนฟอนต์',
      textSizeLabel: 'ขนาดตัวอักษร',
      textCurveLabel: 'ดัดโค้งข้อความ',
      textStraight: 'ตรง',
      textBoldLabel: 'ตัวหนา (เส้นเข้มขึ้น)',
      adjustLineTitle: 'ปรับความคมเข้มลายเส้น',
      sigSensitivityLabel: 'ความไวเส้นปากกา (Threshold)',
      lineIntensityLabel: 'ความเข้มลายเส้น',
      lineThicknessLabel: 'ความหนาเส้น',
      addCartContinue: (cartCount) =>
        `ใส่ตะกร้า & ออกแบบอีกแบบ${cartCount > 0 ? ` (มีแล้ว ${cartCount} แบบ)` : ''}`,
      changeShapeBtn: 'เปลี่ยนทรง',
      nextCheckoutBtn: (itemCount) =>
        `ถัดไป: ยืนยันสั่งทำ${itemCount > 1 ? ` (${itemCount} แบบ)` : ''}`,
      resetDesignBtn: 'ล้างแบบชิ้นนี้',
      resetDesignConfirm: 'ล้างลายบนแผ่นไม้นี้ทั้งหมด?',
      resetDesignDone: 'ล้างแบบแล้ว เริ่มออกแบบใหม่ได้เลย',
      loadDemoBtn: 'ใส่ลายตัวอย่าง',
      defaultNames: {
        artwork: 'รูปภาพของฉัน',
        sampleArt: 'ภาพตัวอย่างการ์ตูน',
        signature: 'ลายเซ็นของฉัน',
        photoFromMobile: 'รูปจากมือถือ',
        sigFromMobile: 'ลายเซ็นจากมือถือ',
        liveSigFromMobile: 'ลายเซ็นสดจากมือถือ',
        liveSig: 'ลายเซ็นสด',
        cartoonPrefix: 'การ์ตูน',
        textPrefix: 'ข้อความ:',
        iconPrefix: 'ไอคอน:',
        emptyText: '(ว่าง)',
      },
    },
    step3: {
      cartHeading: (count) => `รายการในตะกร้า (${count} แบบ)`,
      cartSubheading: 'ปรับจำนวนหรือเพิ่มลิงก์ชิป NFC ได้แยกตามแต่ละแบบ',
      addAnotherBtn: 'เพิ่มแบบอื่นอีกชิ้น',
      emptyCart: 'ยังไม่มีชิ้นงานในรายการ กรุณากลับไปออกแบบอย่างน้อย 1 ชิ้น',
      designBadge: (index) => `แบบที่ ${index}`,
      perPiece: (price) => `฿${price.toLocaleString()} / ชิ้น`,
      withNfc: 'มีชิป NFC',
      noNfc: 'ไม่มี NFC',
      engravedTextPrefix: 'ข้อความ:',
      removeDesignTitle: 'ลบแบบนี้ออกจากตะกร้า',
      nfcLinksTitle: 'ลิงก์ชิป NFC (NTAG213 • เพิ่มได้หลายลิงก์)',
      addNfcLinkBtn: 'เพิ่มลิงก์',
      nfcUrlPlaceholder: 'https://instagram.com/... หรือ LINE / Spotify',
      removeLinkTitle: 'ลบลิงก์นี้',
      nfcCapacityPrefix: 'ความจุชิป NTAG213:',
      nfcOverflowWarning: 'เกิน 1 ชิป NTAG213 แนะนำย่อลิงก์หรือแยกหลายชิ้น',
      subtotalLabel: (totalQty, designCount) => `ค่าสินค้า (${totalQty} ชิ้น • ${designCount} แบบ):`,
      shippingLabel: 'ค่าจัดส่งกลับบ้าน:',
      grandTotalLabel: 'ยอดชำระรวมทั้งหมด:',
      formTitle: 'ขั้นตอนที่ 3: กรอกรายละเอียด & ชำระเงิน',
      nameLabel: 'ชื่อของคุณลูกค้า *',
      namePlaceholder: 'เช่น คุณพิม / น้องมิน',
      contactLabel: 'เบอร์โทร หรือ LINE ID',
      contactPlaceholder: 'เช่น 08x-xxx-xxxx หรือ @line',
      deliveryLabel: 'วิธีรับสินค้า',
      pickupTitle: 'รับที่บูธหน้าร้าน',
      pickupSub: 'รอรับฟรี ไม่มีค่าจัดส่ง',
      shippingTitle: (fee) => `ส่งกลับบ้าน (+฿${fee})`,
      shippingSub: 'จัดส่งพัสดุถึงหน้าบ้าน',
      pickupOnlyNote: 'รับสินค้าที่บูธหน้าร้าน (ฟรี)',
      addressLabel: 'ที่อยู่สำหรับจัดส่ง *',
      addressPlaceholder: 'ชื่อผู้รับ • เบอร์โทร • บ้านเลขที่ ถนน แขวง/ตำบล เขต/อำเภอ จังหวัด รหัสไปรษณีย์',
      paymentLabel: 'วิธีชำระเงิน',
      paymentTransfer: 'สแกนโอน / PromptPay',
      paymentCash: 'เงินสดหน้าร้าน',
      paymentUnpaid: 'ชำระตอนรับของ',
      promptPayStep1Title: (amount) => `สแกนโอนผ่าน PromptPay ยอดสุทธิ ฿${amount.toLocaleString()}`,
      expandQrTitle: 'คลิกเพื่อขยาย QR เต็มจอ',
      expandQrAmount: (amount) => `ขยาย QR (฿${amount.toLocaleString()})`,
      noPromptPayQr: 'สอบถาม QR พร้อมเพย์จากพนักงานที่บูธ',
      promptPayDesc: 'เปิดแอปธนาคารสแกน QR เพื่อชำระเงิน',
      accountNamePrefix: 'ชื่อบัญชี:',
      promptPayIdPrefix: 'พร้อมเพย์:',
      promptPayAfterTransfer: 'หลังโอนสำเร็จ บันทึกภาพสลิปไว้แล้วแนบในขั้นที่ 2 ด้านล่าง',
      expandQrFullBtn: 'ขยาย QR เต็มจอ',
      slipStep2Title: 'แนบสลิปโอนเงิน',
      slipQrBadge: 'สแกนแนบสลิปจากมือถือ',
      slipQrNewBtn: 'QR ใหม่',
      slipQrNewTitle: 'สร้าง QR แนบสลิปใหม่',
      slipQrHint: 'โอนเสร็จแล้ว เปิดกล้องมือถือสแกน QR นี้เพื่อส่งรูปสลิปเข้าหน้าจอนี้ทันที',
      slipQrReceived: 'รับสลิปจากมือถือแล้ว!',
      slipQrModalTitle: 'สแกนแนบสลิปโอนเงินจากมือถือ',
      slipQrModalSubtitle: 'เปิดกล้องมือถือสแกน QR นี้เพื่ออัปโหลดภาพสลิปเข้าหน้าจอทันที',
      promptPayModalTitle: 'สแกนจ่ายผ่าน PromptPay',
      promptPayModalSubtitle: 'เปิดแอปธนาคารแล้วสแกน QR นี้เพื่อโอนเงิน',
      changeSlipBtn: 'เปลี่ยนรูปสลิป',
      attachSlipBtn: 'แนบสลิปจากเครื่องนี้',
      removeSlipBtn: 'ลบรูปสลิป',
      slipAttachedNote: 'แนบสลิปเรียบร้อยแล้ว จะส่งให้แอดมินตรวจสอบพร้อมออเดอร์อัตโนมัติ',
      notesLabel: 'หมายเหตุถึงช่าง (ไม่บังคับ)',
      notesPlaceholder: 'เช่น ขอถุงของขวัญ / มารับอีก 15 นาที',
      backEditBtn: '← แก้แบบ',
      submitOrderBtn: (amount) => `ยืนยันส่งแบบสั่งทำ (฿${amount.toLocaleString()})`,
      errMissingName: 'กรุณากรอกชื่อของคุณลูกค้า',
      errMissingAddress: 'กรุณากรอกที่อยู่สำหรับจัดส่งกลับบ้าน',
      errEmptyCart: 'กรุณาออกแบบสินค้าอย่างน้อย 1 ชิ้นก่อนสั่งทำ',
      errSubmitFailed: 'ส่งคำสั่งทำไม่สำเร็จ กรุณาลองอีกครั้ง',
      modalAmountBadge: (amount) => `ยอดชำระ ฿${amount.toLocaleString()}`,
      modalCloseBtn: 'ปิดหน้าต่าง QR',
    },
    receipt: {
      title: 'ส่งแบบเข้าคิวเรียบร้อยแล้ว!',
      subtitleShipping: 'ร้านได้รับออเดอร์และที่อยู่จัดส่งแล้ว เตรียมผลิตและแจ้งเลขพัสดุให้ทราบครับ',
      subtitlePickup: 'แจ้งหมายเลขคิวด้านล่างกับพนักงานที่บูธได้เลยครับ',
      queueLabel: 'หมายเลขคิวของคุณ',
      designsSuffix: (count) => ` (${count} แบบ)`,
      piecesText: (qty) => `${qty} ชิ้น`,
      withNfc: '• มีชิป NFC',
      customerNameLabel: 'ชื่อลูกค้า:',
      deliveryLabel: 'วิธีรับสินค้า:',
      deliveryShipping: (fee) => `ส่งกลับบ้าน (+฿${fee.toLocaleString()})`,
      deliveryPickup: 'รับที่บูธหน้าร้าน',
      shippingAddressLabel: 'ที่อยู่จัดส่ง:',
      grandTotalLabel: 'ยอดรวมทั้งหมด:',
      designNextBtn: 'ออกแบบชิ้นต่อไป',
      backHomeBtn: 'กลับหน้าแรก',
    },
    canvas: {
      woodLabel: 'แผ่นไม้:',
      centerX: 'กึ่งกลาง X',
      centerXTitle: 'จัดกึ่งกลางแนวนอน',
      centerY: 'กึ่งกลาง Y',
      centerYTitle: 'จัดกึ่งกลางแนวตั้ง',
      deleteBtn: 'ลบ',
      deleteTitle: 'ลบเลเยอร์ที่เลือก',
      safeGuide: 'เส้นขอบปลอดภัย',
      zoomOutTitle: 'ย่อ',
      zoomInTitle: 'ขยาย',
      hintText: 'คลิกลากเพื่อย้ายตำแหน่ง • ลากจุดมุมขวาล่างเพื่อย่อ/ขยาย • ลากจุดด้านบนเพื่อหมุน • วางรูปจากคลิปบอร์ดได้ด้วย',
    },
    signatureModal: {
      title: 'เซ็นชื่อ / วาดลายเส้นสดบนหน้าจอ',
      subtitle: 'ใช้นิ้ว ปากกาสไตลัส หรือเมาส์เซ็นบนพื้นที่สีขาวด้านล่างได้เลย',
      penSize: 'ขนาดหัวปากกา:',
      undo: 'ย้อนกลับ',
      clear: 'ล้างกระดาน',
      cancel: 'ยกเลิก',
      confirm: 'วางลายเซ็นลงพวงกุญแจ',
    },
    mobileUpload: {
      pageTitle: 'ส่งรูปหรือสลิปขึ้นหน้าจอ — WoodCraft NFC Studio',
      slipBadge: 'ส่งสลิปโอนเงินขึ้นจอหน้าร้านทันที',
      slipTitle: 'แนบสลิปโอนเงิน',
      slipSubtitle: 'เลือกรูปสลิปจากอัลบั้มหรือถ่ายรูปสลิปด้านล่าง แล้วกดส่ง สลิปจะแนบเข้าหน้าชำระเงินอัตโนมัติทันที',
      designBadge: 'ส่งรูปจากมือถือขึ้นจอหน้าร้านทันที',
      designTitle: 'WoodCraft Mobile Drop',
      designSubtitle: 'เลือกรูปจากมือถือหรือเซ็นชื่อด้านล่าง แล้วกดส่ง ภาพจะเด้งเข้ากรอบพวงกุญแจบนหน้าจอทันที',
      checkingSession: 'กำลังตรวจสอบคิวสแกน...',
      expiredTitle: 'QR Code นี้หมดอายุหรือไม่พบเซสชัน',
      expiredDesc: 'กรุณากดปุ่ม "สร้าง QR ใหม่" ที่หน้าจอหน้าร้าน แล้วสแกนใหม่อีกครั้ง',
      slipSentTitle: 'ส่งสลิปขึ้นจอหน้าร้านเรียบร้อย!',
      designSentTitle: 'ส่งรูปขึ้นจอหน้าร้านเรียบร้อย!',
      slipSentDesc: 'สลิปแนบเข้าหน้าชำระเงินแล้ว กดปุ่มยืนยันส่งแบบสั่งทำที่หน้าจอหน้าร้านได้เลย',
      designSentDesc: 'สามารถปรับขนาดหรือให้ AI วาดเป็นการ์ตูนต่อที่หน้าจอได้เลย',
      resendSlipBtn: 'ต้องการเปลี่ยน / ส่งสลิปใหม่',
      resendDesignBtn: 'ต้องการเปลี่ยน / ส่งรูปใหม่',
      tabPhoto: 'รูปถ่าย/สัตว์',
      tabSigPhoto: 'รูปลายเซ็น',
      tabDraw: 'เซ็นนิ้วสด',
      pickSlipAlbum: 'เลือกสลิปจากอัลบั้ม',
      pickAlbum: 'เลือกจากอัลบั้ม',
      takeSlipPhoto: 'ถ่ายรูปสลิป',
      takePhoto: 'ถ่ายรูปตอนนี้',
      sendSlipNow: 'ส่งสลิปนี้ขึ้นจอหน้าร้านเลย!',
      sendPhotoNow: 'ส่งรูปนี้ขึ้นจอหน้าร้านเลย!',
      drawHint: 'ใช้นิ้วเซ็นชื่อในกรอบขาว',
      clearCanvas: 'ล้างกระดาน',
      sendSignature: 'ส่งลายเซ็นขึ้นจอหน้าร้าน',
      errReadFile: 'ไม่สามารถอ่านไฟล์รูปภาพนี้ได้ กรุณาลองรูปอื่น',
      errSendFailed: 'ส่งรูปไม่สำเร็จ กรุณาลองอีกครั้ง',
    },
  },
  en: {
    pageTitle: 'WoodCraft NFC Studio — Custom Laser Wood Keychains & NFC',
    header: {
      step1: '1. Wood Blank',
      step2: '2. Design',
      step3: '3. Checkout',
      cartCount: (count) => `Cart (${count})`,
      totalPrefix: 'Total:',
      autoCycleOn: 'Auto-switching languages (tap to pause)',
      autoCycleOff: 'Resume language showcase',
      startOverBtn: 'Start Over',
      startOverConfirm: 'Reset all?',
      confirmYes: 'Confirm',
      confirmCancel: 'Cancel',
    },
    landing: {
      boothLine: 'Kaset Fair Booth • Free Back Logo • Ready in 30 mins',
      brandBadge: 'WOODCRAFT NFC STUDIO',
      nfcSpotlightPill: 'No Scan • No App • Tap & Pop in 1s!',
      freeBackLogoPill: 'Free Back Logo Engraving!',
      priceStartLabel: (price) => `From ฿${price}`,
      priceNfcLabel: (price) => `+NFC Only ฿${price}`,
      heroTitleLead: 'Tap Once,',
      heroTitleAccent: 'Pop Your Profile!',
      heroSubHeadline: 'Your Personal Smart Card on a Laser Wood Keychain',
      heroSubtitle:
        'Tap the back of any phone to pop up Facebook, Instagram, TikTok, or Spotify in 1 sec — laser-engraved with your photo, portrait, or signature.',
      useCases: [
        'Smart Card',
        'IG / TikTok Link',
        'Surprise Song',
        'Portrait Gift',
        'Shop / Portfolio',
      ],
      steps: [
        { num: '01', title: 'Photo / Signature', desc: 'Custom laser line engraving' },
        { num: '02', title: 'Add NFC Links', desc: 'Facebook • IG • TikTok • Spotify' },
        { num: '03', title: 'Laser & Pick Up', desc: 'Made fresh at booth in 30 mins' },
      ],
      footerEyebrow: 'Try tapping a real sample at our booth! • Free back logo',
      startCta: 'Tap to Start Designing',
      priceStripSummary: (kcPrice, nfcTotalPrice, coasterPrice) =>
        `Keychain ฿${kcPrice} • +NFC ฿${nfcTotalPrice} • Coaster ฿${coasterPrice}`,
      lineBadge: 'LINE • ADD FRIEND',
      lineScanHint: 'Scan to chat / send photo',
      step1Pill: 'Tap keychain to phone back (iPhone & Android)',
      step1Title: 'Resin-coated NFC chip on back',
      step1Sub: 'No battery • Waterproof • Unlimited taps',
      popIn1s: 'Pop in 1s!',
      phoneNotifTitle: '2. NFC Smart Card',
      phoneNotifBadge: 'Auto Pop',
      phoneProfileName: 'Pimchanok S.',
      phoneProfileBio: 'Say hi! Tap to connect all my socials instantly.',
      phoneTapPill: 'Tap →',
      phoneFooterCheck: 'iPhone & Android • Edit links anytime',
      step3Header: '3. Tap any button — opens instantly!',
      socialPreviews: {
        facebook: {
          title: 'Facebook • Pimchanok S.',
          subtitle: 'KU Kamphaeng Saen • Walking around Kaset Fair ✨',
          cta: '+ Add Friend',
        },
        instagram: {
          title: 'Instagram • @pimchanok.ku',
          subtitle: 'Opens your IG profile ready to follow in one tap',
          cta: 'Follow IG',
        },
        tiktok: {
          title: 'TikTok • @pim.woodcraft',
          subtitle: 'Jumps straight to your TikTok channel & latest clips',
          cta: 'Open TikTok',
        },
        spotify: {
          title: 'Spotify • Our Favorite Song ♫',
          subtitle: 'Surprise someone special with a song that plays on tap',
          cta: 'Play Song',
        },
      },
      samplesTitle: 'Real Laser Samples',
      samplesPriceBadge: (kcPrice, coasterPrice) => `฿${kcPrice} / Coaster ฿${coasterPrice}`,
      sampleItems: ['Cartoon Portrait', 'Live Signature', 'Pet Portrait', 'Wood Coaster'],
      keychainTitle: 'Wood Keychain',
      keychainSub: 'Photo / Signature',
      nfcBestSeller: 'Best Seller',
      nfcCardTitle: 'Keychain + NFC',
      nfcCardSub: 'Tap & pop in 1s',
      coasterTitle: 'Wood Coaster',
      coasterSub: '9 cm round well',
      lineTitle: (lineId) => `Scan QR to Add Shop LINE (${lineId})`,
      lineSub: 'Send photos from your phone or try a live NFC tap at our booth',
      showcaseKeychainLabel: 'Cartoon & Signature Keychains',
      showcaseCoasterLabel: 'Recessed Wood Coaster',
      freeBackBadgeShort: 'Free Back Logo',
      readyBadgeShort: 'Made Fresh at Booth',
    },
    step1: {
      title: 'Step 1: Choose Product & Wood Shape',
      subtitle: 'Pick your product type, wooden blank shape, and optional NFC smart chip.',
      startingFrom: (price) => `From ฿${price}`,
      shapesHeading: 'Select Wood Shape & Live Stock',
      cmUnit: 'cm',
      recessLabel: 'Well Ø',
      soldOut: 'Sold Out',
      remaining: (stock) => `${stock} left`,
      readyToMake: 'In Stock',
      nfcAddonTitle: (price) => `Embed Smart NFC Chip (+฿${price})`,
      nfcSoldOut: 'NFC Chips Sold Out',
      nfcRemaining: (stock) => `${stock} chips left`,
      nfcDesc: 'Tap your keychain to any phone back to open IG, LINE, Spotify, or a photo link instantly.',
      backHome: 'Back to Home',
      nextSoldOut: 'Out of Stock — Choose Another Shape',
      nextBtn: (price) => `Next: Design Artwork (฿${price})`,
    },
    step2: {
      tabPhoto: 'Photo / AI',
      tabSignature: 'Signature',
      tabText: 'Text & Icons',
      qrBadge: 'Scan to Upload from Phone',
      qrNewBtn: 'New QR',
      qrNewTitle: 'Generate new QR',
      qrHint: 'Scan with your phone camera to send photos or a live signature straight to this screen.',
      qrReceived: 'Photo received from phone!',
      uploadPhotoBtn: 'Upload Your Photo (People / Pets / Logo)',
      addMorePhotoBtn: 'Add Another Photo (Multi-Photo)',
      photoListHeading: (count) => `Photos on wood (${count})`,
      photoSelectHint: 'Tap a photo to apply AI cartoon or adjust lines',
      replacePhotoBtn: 'Replace',
      photoIndexBadge: (index) => `Photo ${index}`,
      applyingToPhoto: (index) => `Editing: Photo ${index}`,
      aiTitle: 'AI Cartoon Line Converter',
      aiReady: 'AI Cartoon Ready',
      aiNotConfigured: 'AI Not Configured',
      aiHintPlaceholder: 'Optional AI hint, e.g. add glasses / big smile / face only',
      aiCachedNotice: 'Generated styles saved — switch between them for free!',
      aiActivePill: '✓ Active Style',
      aiCachedPill: '✓ Ready • Free Switch',
      aiRerollReady: 'Want another try? 1 free redraw available',
      aiRerollDone: 'Latest version saved for this photo',
      aiRerollBtn: (remaining) => `Redraw (${remaining} left)`,
      aiErrNoPhoto: 'Please upload a photo before converting.',
      aiErrNoKey: 'AI API key is not configured on this booth yet. You can use the instant offline sketch modes below.',
      aiErrFailed: 'Could not convert photo.',
      instantTitle: 'Instant Laser Modes (No AI wait):',
      instantModes: {
        sketch: 'Photo Sketch',
        threshold: 'Crisp Logo',
        stamp: 'Bold Stamp',
      },
      openSigPadBtn: 'Open Live Signature Pad',
      uploadSigBtn: 'Upload Paper Signature Photo',
      addTextLabel: 'Add Name / Text',
      textPlaceholder: 'Type a name, e.g. Emma ♡',
      addBtn: 'Add',
      fontLabel: 'Choose Font',
      fontQuickTip: 'Tap to apply font',
      stickerLabel: 'Add Cute Icons',
      selectedPrefix: 'Selected:',
      deleteLayerBtn: 'Delete',
      textOnWoodLabel: 'Engraved Text',
      changeFontLabel: 'Change Font',
      textSizeLabel: 'Font Size',
      textCurveLabel: 'Text Curve',
      textStraight: 'Straight',
      textBoldLabel: 'Bold (Darker Burn)',
      adjustLineTitle: 'Adjust Laser Line Contrast',
      sigSensitivityLabel: 'Pen Sensitivity (Threshold)',
      lineIntensityLabel: 'Line Contrast',
      lineThicknessLabel: 'Line Thickness',
      addCartContinue: (cartCount) =>
        `Add to Cart & Design Another${cartCount > 0 ? ` (${cartCount} saved)` : ''}`,
      changeShapeBtn: 'Change Shape',
      nextCheckoutBtn: (itemCount) =>
        `Next: Review & Pay${itemCount > 1 ? ` (${itemCount} items)` : ''}`,
      resetDesignBtn: 'Reset Design',
      resetDesignConfirm: 'Clear all layers on this piece?',
      resetDesignDone: 'Canvas cleared — start fresh!',
      loadDemoBtn: 'Load Sample',
      defaultNames: {
        artwork: 'My Photo',
        sampleArt: 'Sample Portrait',
        signature: 'My Signature',
        photoFromMobile: 'Mobile Photo',
        sigFromMobile: 'Mobile Signature',
        liveSigFromMobile: 'Live Mobile Signature',
        liveSig: 'Live Signature',
        cartoonPrefix: 'Cartoon',
        textPrefix: 'Text:',
        iconPrefix: 'Icon:',
        emptyText: '(empty)',
      },
    },
    step3: {
      cartHeading: (count) => `Your Cart (${count} ${count === 1 ? 'design' : 'designs'})`,
      cartSubheading: 'Adjust quantities or set NFC links separately for each design.',
      addAnotherBtn: 'Add Another Design',
      emptyCart: 'Your cart is empty. Please design at least 1 item first.',
      designBadge: (index) => `Design #${index}`,
      perPiece: (price) => `฿${price.toLocaleString()} / pc`,
      withNfc: 'With NFC',
      noNfc: 'No NFC',
      engravedTextPrefix: 'Text:',
      removeDesignTitle: 'Remove this design',
      nfcLinksTitle: 'NFC Chip Links (NTAG213 • Multi-link supported)',
      addNfcLinkBtn: 'Add Link',
      nfcUrlPlaceholder: 'https://instagram.com/... or LINE / Spotify',
      removeLinkTitle: 'Remove link',
      nfcCapacityPrefix: 'NTAG213 Capacity:',
      nfcOverflowWarning: 'Exceeds 1 NTAG213 chip — try a shorter URL or split items',
      subtotalLabel: (totalQty, designCount) => `Items (${totalQty} pcs • ${designCount} designs):`,
      shippingLabel: 'Home Shipping:',
      grandTotalLabel: 'Grand Total:',
      formTitle: 'Step 3: Contact & Payment',
      nameLabel: 'Your Name *',
      namePlaceholder: 'e.g. Alex / Emma',
      contactLabel: 'Phone or LINE ID',
      contactPlaceholder: 'e.g. +66 8x-xxx-xxxx or @line',
      deliveryLabel: 'Delivery Method',
      pickupTitle: 'Pick up at Booth',
      pickupSub: 'Free • Ready at booth',
      shippingTitle: (fee) => `Home Delivery (+฿${fee})`,
      shippingSub: 'Parcel shipping to your address',
      pickupOnlyNote: 'Booth Pickup Only (Free)',
      addressLabel: 'Shipping Address *',
      addressPlaceholder: 'Recipient Name • Phone • Street, District, Province, Postal Code',
      paymentLabel: 'Payment Method',
      paymentTransfer: 'PromptPay QR Transfer',
      paymentCash: 'Cash at Booth',
      paymentUnpaid: 'Pay on Pickup',
      promptPayStep1Title: (amount) => `Scan PromptPay QR to Pay ฿${amount.toLocaleString()}`,
      expandQrTitle: 'Tap to enlarge QR',
      expandQrAmount: (amount) => `Enlarge QR (฿${amount.toLocaleString()})`,
      noPromptPayQr: 'Ask booth staff for the PromptPay QR code',
      promptPayDesc: 'Open your Thai banking app and scan to transfer',
      accountNamePrefix: 'Account:',
      promptPayIdPrefix: 'PromptPay:',
      promptPayAfterTransfer: 'Save your transfer slip and upload it in Step 2 below.',
      expandQrFullBtn: 'Full-Screen QR',
      slipStep2Title: 'Attach Transfer Slip',
      slipQrBadge: 'Scan to Upload Slip from Phone',
      slipQrNewBtn: 'New QR',
      slipQrNewTitle: 'Generate new slip QR',
      slipQrHint: 'After transferring, scan this QR with your phone camera to send the slip here.',
      slipQrReceived: 'Slip received from phone!',
      slipQrModalTitle: 'Scan to Upload Payment Slip',
      slipQrModalSubtitle: 'Scan with your phone camera to upload your transfer slip right away',
      promptPayModalTitle: 'Scan to Pay via PromptPay',
      promptPayModalSubtitle: 'Open your banking app and scan this QR to pay',
      changeSlipBtn: 'Change Slip Image',
      attachSlipBtn: 'Upload Slip from This Device',
      removeSlipBtn: 'Remove Slip',
      slipAttachedNote: 'Slip attached! It will be sent with your order for quick verification.',
      notesLabel: 'Note for Maker (Optional)',
      notesPlaceholder: 'e.g. Gift pouch / Back in 15 mins',
      backEditBtn: '← Edit Design',
      submitOrderBtn: (amount) => `Confirm & Submit Order (฿${amount.toLocaleString()})`,
      errMissingName: 'Please enter your name.',
      errMissingAddress: 'Please enter your shipping address.',
      errEmptyCart: 'Please design at least 1 item before submitting.',
      errSubmitFailed: 'Could not submit order. Please try again.',
      modalAmountBadge: (amount) => `Total ฿${amount.toLocaleString()}`,
      modalCloseBtn: 'Close QR',
    },
    receipt: {
      title: 'Order Submitted to Queue!',
      subtitleShipping: 'We received your order and shipping address. We will engrave and ship it soon!',
      subtitlePickup: 'Please show your queue number below to our booth staff.',
      queueLabel: 'Your Queue Number',
      designsSuffix: (count) => ` (${count} designs)`,
      piecesText: (qty) => `${qty} pcs`,
      withNfc: '• With NFC',
      customerNameLabel: 'Customer:',
      deliveryLabel: 'Delivery:',
      deliveryShipping: (fee) => `Home Shipping (+฿${fee.toLocaleString()})`,
      deliveryPickup: 'Booth Pickup',
      shippingAddressLabel: 'Shipping Address:',
      grandTotalLabel: 'Grand Total:',
      designNextBtn: 'Design Another Item',
      backHomeBtn: 'Back to Home',
    },
    canvas: {
      woodLabel: 'Blank:',
      centerX: 'Center X',
      centerXTitle: 'Center horizontally',
      centerY: 'Center Y',
      centerYTitle: 'Center vertically',
      deleteBtn: 'Delete',
      deleteTitle: 'Delete selected layer',
      safeGuide: 'Safe Margin',
      zoomOutTitle: 'Zoom out',
      zoomInTitle: 'Zoom in',
      hintText: 'Drag to move • Drag bottom-right corner to resize • Drag top dot to rotate • Paste image with',
    },
    signatureModal: {
      title: 'Draw Live Signature on Screen',
      subtitle: 'Use your finger, stylus, or mouse to sign inside the white box below.',
      penSize: 'Pen Width:',
      undo: 'Undo',
      clear: 'Clear',
      cancel: 'Cancel',
      confirm: 'Place Signature on Wood',
    },
    mobileUpload: {
      pageTitle: 'Upload Photo or Slip — WoodCraft NFC Studio',
      slipBadge: 'Instant Kiosk Slip Upload',
      slipTitle: 'Upload Payment Slip',
      slipSubtitle: 'Choose your transfer slip from album or take a photo below to attach it automatically.',
      designBadge: 'Instant Phone-to-Kiosk Photo Drop',
      designTitle: 'WoodCraft Mobile Drop',
      designSubtitle: 'Pick a photo or sign below and tap send — it appears on the booth screen right away.',
      checkingSession: 'Checking QR session...',
      expiredTitle: 'QR Code Expired or Not Found',
      expiredDesc: 'Please tap "New QR" on the booth screen and scan again.',
      slipSentTitle: 'Slip Sent to Booth Screen!',
      designSentTitle: 'Sent to Booth Screen!',
      slipSentDesc: 'Your slip is attached at checkout. Tap Confirm Order on the booth screen.',
      designSentDesc: 'You can resize it or convert it to cartoon lines on the booth screen.',
      resendSlipBtn: 'Send Another Slip',
      resendDesignBtn: 'Change / Send Another Photo',
      tabPhoto: 'Photo / Pet',
      tabSigPhoto: 'Signature Photo',
      tabDraw: 'Draw Signature',
      pickSlipAlbum: 'Choose Slip from Album',
      pickAlbum: 'Choose from Album',
      takeSlipPhoto: 'Take Slip Photo',
      takePhoto: 'Take Photo',
      sendSlipNow: 'Send Slip to Booth Screen!',
      sendPhotoNow: 'Send Photo to Booth Screen!',
      drawHint: 'Sign with your finger inside the box',
      clearCanvas: 'Clear',
      sendSignature: 'Send Signature to Screen',
      errReadFile: 'Unable to read this image file. Please try another photo.',
      errSendFailed: 'Upload failed. Please try again.',
    },
  },
  zh: {
    pageTitle: 'WoodCraft NFC Studio — 定制激光木钥匙扣与 NFC',
    header: {
      step1: '1. 选择木牌',
      step2: '2. 个性设计',
      step3: '3. 确认下单',
      cartCount: (count) => `购物车 (${count} 款)`,
      totalPrefix: '合计:',
      autoCycleOn: '自动轮播语言（点击暂停）',
      autoCycleOff: '点击恢复自动轮播语言',
      startOverBtn: '重新开始',
      startOverConfirm: '全部重置？',
      confirmYes: '确认',
      confirmCancel: '取消',
    },
    landing: {
      boothLine: '农大集市展位 • 免费背面刻标 • 30 分钟可取',
      brandBadge: 'WOODCRAFT NFC STUDIO',
      nfcSpotlightPill: '无需扫码 • 无需下载 App • 一碰即弹！',
      freeBackLogoPill: '免费背面专属刻标！',
      priceStartLabel: (price) => `฿${price} 起`,
      priceNfcLabel: (price) => `+NFC 仅需 ฿${price}`,
      heroTitleLead: '轻触即弹，',
      heroTitleAccent: '秒开你的主页！',
      heroSubHeadline: '随身木质激光 NFC 智能名片钥匙扣',
      heroSubtitle:
        '轻贴任意手机背面，1 秒弹出 Facebook、Instagram、TikTok 或 Spotify；100% 定制照片、卡通人像或手写签名雕刻。',
      useCases: [
        '随身名片',
        'IG / TikTok 主页',
        '情侣惊喜歌单',
        '人像定制礼',
        '作品集 / 店铺',
      ],
      steps: [
        { num: '01', title: '传图 / 手写签名', desc: '专属激光线稿定制' },
        { num: '02', title: '绑定 NFC 链接', desc: 'Facebook • IG • TikTok • Spotify' },
        { num: '03', title: '现场雕刻取货', desc: '展位现做 30 分钟可取' },
      ],
      footerEyebrow: '欢迎现场体验实拍触碰！• 免费背面刻标',
      startCta: '点击开始定制设计',
      priceStripSummary: (kcPrice, nfcTotalPrice, coasterPrice) =>
        `钥匙扣 ฿${kcPrice} • +NFC ฿${nfcTotalPrice} • 杯垫 ฿${coasterPrice}`,
      lineBadge: 'LINE • ADD FRIEND',
      lineScanHint: '扫码加好友传图',
      step1Pill: '轻触手机背面 (iPhone & Android)',
      step1Title: '背面内置 NFC 芯片 • 透明防水滴胶',
      step1Sub: '免电池 • 防水 • 无限次触碰',
      popIn1s: '1秒弹出！',
      phoneNotifTitle: '2. 打开 NFC 名片',
      phoneNotifBadge: '自动弹出',
      phoneProfileName: '小琳 Pim',
      phoneProfileBio: '很高兴认识你！一碰直达我的所有社交主页',
      phoneTapPill: '点击 →',
      phoneFooterCheck: 'iPhone & Android • 随时更改链接',
      step3Header: '3. 点击任意按钮即刻直达！',
      socialPreviews: {
        facebook: {
          title: 'Facebook • 小琳 Pim',
          subtitle: 'KU 农大校园集市 • 欢迎来逛展位 ✨',
          cta: '+ 加好友',
        },
        instagram: {
          title: 'Instagram • @pimchanok.ku',
          subtitle: '直达个人 IG 主页，一碰即可关注',
          cta: '关注 IG',
        },
        tiktok: {
          title: 'TikTok • @pim.woodcraft',
          subtitle: '瞬间跳转 TikTok 主页与最新短视频',
          cta: '打开 TikTok',
        },
        spotify: {
          title: 'Spotify • Our Favorite Song ♫',
          subtitle: '送给重要的人一首专属歌，轻触立即播放',
          cta: '播放音乐',
        },
      },
      samplesTitle: '实拍激光样品',
      samplesPriceBadge: (kcPrice, coasterPrice) => `฿${kcPrice} / 杯垫 ฿${coasterPrice}`,
      sampleItems: ['卡通人像', '手写签名', '萌宠雕刻', '木质杯垫'],
      keychainTitle: '木质钥匙扣',
      keychainSub: '刻照片 / 签名',
      nfcBestSeller: '热销推荐',
      nfcCardTitle: '钥匙扣 + NFC',
      nfcCardSub: '一碰 1 秒弹出',
      coasterTitle: '木质杯垫',
      coasterSub: '9 cm 圆形凹槽',
      lineTitle: (lineId) => `扫码添加店铺 LINE (${lineId})`,
      lineSub: '手机传图到店，欢迎现场体验实拍触碰',
      showcaseKeychainLabel: '卡通人像与签名钥匙扣',
      showcaseCoasterLabel: '圆形凹槽木质杯垫',
      freeBackBadgeShort: '免费背面刻标',
      readyBadgeShort: '现场现做即取',
    },
    step1: {
      title: '第 1 步：选择商品与木牌形状',
      subtitle: '选择商品类型、木牌造型及是否嵌入 NFC 智能芯片。',
      startingFrom: (price) => `฿${price} 起`,
      shapesHeading: '选择木牌形状与实时库存',
      cmUnit: 'cm',
      recessLabel: '凹槽 Ø',
      soldOut: '暂时售罄',
      remaining: (stock) => `仅剩 ${stock} 件`,
      readyToMake: '现货可做',
      nfcAddonTitle: (price) => `嵌入智能 NFC 芯片 (+฿${price})`,
      nfcSoldOut: 'NFC 芯片暂时售罄',
      nfcRemaining: (stock) => `剩余 ${stock} 枚`,
      nfcDesc: '将钥匙扣轻贴手机背面，即可瞬间打开 IG、LINE、Spotify 歌曲或回忆网页。',
      backHome: '返回首页',
      nextSoldOut: '该款式暂时售罄，请选择其他形状',
      nextBtn: (price) => `下一步：开始设计图案 (฿${price})`,
    },
    step2: {
      tabPhoto: '照片 / AI 卡通',
      tabSignature: '手写签名',
      tabText: '文字与图标',
      qrBadge: '扫码手机传图',
      qrNewBtn: '刷新二维码',
      qrNewTitle: '生成新二维码',
      qrHint: '用手机相机扫码，即可将照片或手写签名实时发送到本屏幕。',
      qrReceived: '已收到手机传图！',
      uploadPhotoBtn: '上传图片（人像 / 萌宠 / Logo）',
      addMorePhotoBtn: '再添加一张图片（支持多图）',
      photoListHeading: (count) => `木板上的图片（${count} 张）`,
      photoSelectHint: '点击选择图片以转换 AI 卡通或微调线条',
      replacePhotoBtn: '更换',
      photoIndexBadge: (index) => `图片 ${index}`,
      applyingToPhoto: (index) => `当前编辑：图片 ${index}`,
      aiTitle: 'AI 一键转卡通线稿',
      aiReady: 'AI 绘图已就绪',
      aiNotConfigured: '尚未配置 AI 密钥',
      aiHintPlaceholder: '可选 AI 提示词，例如：戴眼镜 / 开心大笑 / 只画头像',
      aiCachedNotice: '已保存生成结果 — 点击已生成风格可免费切换！',
      aiActivePill: '✓ 当前使用',
      aiCachedPill: '✓ 已生成 • 免费切换',
      aiRerollReady: '不够满意？可免费重绘 1 次',
      aiRerollDone: '已保存当前图片最新版本',
      aiRerollBtn: (remaining) => `重绘 (剩 ${remaining} 次)`,
      aiErrNoPhoto: '请先上传一张照片，再进行 AI 转换。',
      aiErrNoKey: '店铺后台暂未配置 AI 密钥，您可以直接使用下方的离线即时线稿模式。',
      aiErrFailed: '图片转换失败，请重试。',
      instantTitle: '即时线稿模式（无需等待 AI）：',
      instantModes: {
        sketch: '照片素描',
        threshold: '清晰徽标',
        stamp: '浓墨印章',
      },
      openSigPadBtn: '打开屏幕手写签名板',
      uploadSigBtn: '上传纸上签名照片',
      addTextLabel: '添加名字 / 文字',
      textPlaceholder: '输入文字，例如 Alex ♡',
      addBtn: '添加',
      fontLabel: '选择字体',
      fontQuickTip: '点击立即更换字体',
      stickerLabel: '添加可爱小图标',
      selectedPrefix: '已选中:',
      deleteLayerBtn: '删除',
      textOnWoodLabel: '雕刻文字',
      changeFontLabel: '更换字体',
      textSizeLabel: '文字大小',
      textCurveLabel: '文字弧度',
      textStraight: '直线',
      textBoldLabel: '加粗（雕刻更深）',
      adjustLineTitle: '调整激光线条深浅',
      sigSensitivityLabel: '笔迹灵敏度 (阈值)',
      lineIntensityLabel: '线条对比度',
      lineThicknessLabel: '线条粗细',
      addCartContinue: (cartCount) =>
        `加入购物车并继续设计${cartCount > 0 ? ` (已存 ${cartCount} 款)` : ''}`,
      changeShapeBtn: '更换形状',
      nextCheckoutBtn: (itemCount) =>
        `下一步：确认下单${itemCount > 1 ? ` (${itemCount} 款)` : ''}`,
      resetDesignBtn: '清空设计',
      resetDesignConfirm: '清空此木牌所有图案？',
      resetDesignDone: '已清空画布，可重新开始！',
      loadDemoBtn: '加载示例',
      defaultNames: {
        artwork: '我的图片',
        sampleArt: '示例人像',
        signature: '我的签名',
        photoFromMobile: '手机传图',
        sigFromMobile: '手机签名图',
        liveSigFromMobile: '手机手写签名',
        liveSig: '手写签名',
        cartoonPrefix: '卡通',
        textPrefix: '文字:',
        iconPrefix: '图标:',
        emptyText: '(空)',
      },
    },
    step3: {
      cartHeading: (count) => `购物车列表 (${count} 款)`,
      cartSubheading: '可分别为每款作品调整数量或绑定 NFC 链接。',
      addAnotherBtn: '再加一款设计',
      emptyCart: '购物车为空，请先返回设计至少 1 件作品。',
      designBadge: (index) => `款式 ${index}`,
      perPiece: (price) => `฿${price.toLocaleString()} / 件`,
      withNfc: '含 NFC 芯片',
      noNfc: '不含 NFC',
      engravedTextPrefix: '文字:',
      removeDesignTitle: '移出购物车',
      nfcLinksTitle: 'NFC 芯片链接 (NTAG213 • 支持多个链接)',
      addNfcLinkBtn: '添加链接',
      nfcUrlPlaceholder: 'https://instagram.com/... 或 LINE / Spotify',
      removeLinkTitle: '删除此链接',
      nfcCapacityPrefix: 'NTAG213 容量:',
      nfcOverflowWarning: '超出单枚芯片容量，建议精简链接或分多件写入',
      subtotalLabel: (totalQty, designCount) => `商品金额 (${totalQty} 件 • ${designCount} 款):`,
      shippingLabel: '快递运费:',
      grandTotalLabel: '应付总额:',
      formTitle: '第 3 步：填写信息与付款',
      nameLabel: '您的称呼 *',
      namePlaceholder: '例如 Alex / 小明',
      contactLabel: '电话或 LINE ID',
      contactPlaceholder: '例如 08x-xxx-xxxx 或 @line',
      deliveryLabel: '取货方式',
      pickupTitle: '展位自取',
      pickupSub: '免费 • 现场制作取货',
      shippingTitle: (fee) => `邮寄到家 (+฿${fee})`,
      shippingSub: '包裹寄送至收货地址',
      pickupOnlyNote: '仅限展位现场自取（免运费）',
      addressLabel: '收货地址 *',
      addressPlaceholder: '收件人 • 电话 • 详细地址与邮编',
      paymentLabel: '付款方式',
      paymentTransfer: 'PromptPay 扫码转账',
      paymentCash: '现场现金付款',
      paymentUnpaid: '取货时付款',
      promptPayStep1Title: (amount) => `PromptPay 扫码付款 ฿${amount.toLocaleString()}`,
      expandQrTitle: '点击放大二维码',
      expandQrAmount: (amount) => `放大二维码 (฿${amount.toLocaleString()})`,
      noPromptPayQr: '请向展位工作人员索取收款二维码',
      promptPayDesc: '打开泰国银行 App 扫码转账',
      accountNamePrefix: '户名:',
      promptPayIdPrefix: 'PromptPay:',
      promptPayAfterTransfer: '转账完成后请保存回执截图，并在下方第 2 步上传。',
      expandQrFullBtn: '全屏显示二维码',
      slipStep2Title: '上传付款凭证 (Slip)',
      slipQrBadge: '扫码用手机传付款凭证',
      slipQrNewBtn: '刷新二维码',
      slipQrNewTitle: '生成新的凭证二维码',
      slipQrHint: '付款后用手机相机扫码，即可将付款截图直接发到本屏幕。',
      slipQrReceived: '已收到手机上传的付款凭证！',
      slipQrModalTitle: '扫码上传付款凭证',
      slipQrModalSubtitle: '用手机相机扫码即可直接上传转账回执截图',
      promptPayModalTitle: 'PromptPay 扫码支付',
      promptPayModalSubtitle: '打开手机银行 App 扫描此二维码完成转账',
      changeSlipBtn: '更换凭证图片',
      attachSlipBtn: '从本机上传凭证',
      removeSlipBtn: '删除凭证',
      slipAttachedNote: '已附付款凭证，提交订单后工作人员将自动核验。',
      notesLabel: '给制作师的备注（可选）',
      notesPlaceholder: '例如：需要礼品袋 / 15 分钟后来取',
      backEditBtn: '← 返回修改',
      submitOrderBtn: (amount) => `确认提交定制订单 (฿${amount.toLocaleString()})`,
      errMissingName: '请填写您的称呼。',
      errMissingAddress: '请填写收货地址。',
      errEmptyCart: '请至少设计 1 件作品后再下单。',
      errSubmitFailed: '提交订单失败，请重试。',
      modalAmountBadge: (amount) => `应付 ฿${amount.toLocaleString()}`,
      modalCloseBtn: '关闭二维码',
    },
    receipt: {
      title: '订单已成功加入制作队列！',
      subtitleShipping: '我们已收到您的订单和收货地址，制作完成后将尽快寄出。',
      subtitlePickup: '请向展位工作人员出示下方的排队号码。',
      queueLabel: '您的排队号',
      designsSuffix: (count) => ` (${count} 款)`,
      piecesText: (qty) => `${qty} 件`,
      withNfc: '• 含 NFC',
      customerNameLabel: '顾客姓名:',
      deliveryLabel: '取货方式:',
      deliveryShipping: (fee) => `邮寄到家 (+฿${fee.toLocaleString()})`,
      deliveryPickup: '展位自取',
      shippingAddressLabel: '收货地址:',
      grandTotalLabel: '订单总额:',
      designNextBtn: '继续定制下一件',
      backHomeBtn: '返回首页',
    },
    canvas: {
      woodLabel: '木牌:',
      centerX: '水平居中',
      centerXTitle: '水平居中对齐',
      centerY: '垂直居中',
      centerYTitle: '垂直居中对齐',
      deleteBtn: '删除',
      deleteTitle: '删除选中图层',
      safeGuide: '安全边距线',
      zoomOutTitle: '缩小',
      zoomInTitle: '放大',
      hintText: '拖动移动位置 • 拖动右下角缩放 • 拖动顶部圆点旋转 • 支持粘贴图片',
    },
    signatureModal: {
      title: '屏幕手写签名 / 绘图',
      subtitle: '请使用手指、手写笔或鼠标在下方白色区域内签名。',
      penSize: '笔触粗细:',
      undo: '撤销',
      clear: '清空',
      cancel: '取消',
      confirm: '将签名放到木牌上',
    },
    mobileUpload: {
      pageTitle: '上传照片或转账凭证 — WoodCraft NFC Studio',
      slipBadge: '实时发送付款凭证到点单屏',
      slipTitle: '上传付款凭证',
      slipSubtitle: '从相册选择或拍摄转账凭证并发送，将自动附加到结账页面。',
      designBadge: '实时手机传图到定制屏',
      designTitle: 'WoodCraft 手机传图',
      designSubtitle: '选择手机照片或下方手写签名并点击发送，画面将立即同步至展位屏幕。',
      checkingSession: '正在验证二维码会话...',
      expiredTitle: '二维码已过期或会话无效',
      expiredDesc: '请点击展位屏幕上的“刷新二维码”后重新扫码。',
      slipSentTitle: '付款凭证已发送到展位屏幕！',
      designSentTitle: '图片已发送到展位屏幕！',
      slipSentDesc: '付款凭证已附加成功，请在展位屏幕上点击“确认提交定制订单”。',
      designSentDesc: '您可以在展位屏幕上继续调整大小或使用 AI 转卡通线稿。',
      resendSlipBtn: '更换 / 重新发送凭证',
      resendDesignBtn: '更换 / 重新发送图片',
      tabPhoto: '照片/萌宠',
      tabSigPhoto: '签名照片',
      tabDraw: '手写签名',
      pickSlipAlbum: '从相册选凭证',
      pickAlbum: '从相册选择',
      takeSlipPhoto: '拍摄凭证',
      takePhoto: '立即拍照',
      sendSlipNow: '立即发送凭证到屏幕！',
      sendPhotoNow: '立即发送图片到屏幕！',
      drawHint: '请用手指在白框内签名',
      clearCanvas: '清空重写',
      sendSignature: '发送签名到屏幕',
      errReadFile: '无法读取该图片文件，请换一张重试。',
      errSendFailed: '发送失败，请重试。',
    },
  },
};

const STYLE_THAI_NAMES: Record<string, string> = {
  'cute-doodle': 'จิบิแก้มป่องน่ารัก',
  'korean-outline': 'มินิมอลเกาหลีเส้นขาว',
  'chibi-sticker': 'สติกเกอร์ไลน์เส้นหนา',
  'minimal-sketch': 'มินิมอลพอร์ตเทรต & วิว',
  'full-sketch': 'สเก็ตช์เต็มภาพ (ปรับแสงเงา)',
};

const STICKER_LABELS: Record<Exclude<CustomerLang, 'th'>, Record<string, string>> = {
  en: {
    'heart-fill': 'Solid Heart',
    'heart-outline': 'Heart Outline',
    'double-heart': 'Double Hearts',
    infinity: 'Infinity',
    bow: 'Cute Bow',
    'kiss-lip': 'Heart Ribbon',
    sparkles: 'Sparkles',
    'star-fill': 'Solid Star',
    'star-outline': 'Star Outline',
    paw: 'Cute Paw',
    crown: 'Crown',
    smiley: 'Smiley Face',
    'cat-face': 'Cat Face',
    'bear-face': 'Bear Face',
    flower: 'Flower',
    clover: 'Four-Leaf Clover',
    leaf: 'Leaf',
    butterfly: 'Butterfly',
    sun: 'Sun',
    moon: 'Crescent Moon',
    'nfc-wave': 'NFC Wave',
    music: 'Music Note',
    coffee: 'Coffee Cup',
    camera: 'Camera',
    'grad-cap': 'Graduation Cap',
    lightning: 'Lightning',
    flame: 'Flame',
    diamond: 'Diamond',
  },
  zh: {
    'heart-fill': '实心爱心',
    'heart-outline': '线条爱心',
    'double-heart': '双爱心',
    infinity: '无限符号',
    bow: '可爱蝴蝶结',
    'kiss-lip': '爱心丝带',
    sparkles: '闪耀星星',
    'star-fill': '实心五角星',
    'star-outline': '线条五角星',
    paw: '萌宠爪印',
    crown: '皇冠',
    smiley: '笑脸',
    'cat-face': '猫咪头像',
    'bear-face': '小熊头像',
    flower: '花朵',
    clover: '四叶草',
    leaf: '树叶',
    butterfly: '蝴蝶',
    sun: '太阳',
    moon: '弯月',
    'nfc-wave': 'NFC 信号波',
    music: '音符',
    coffee: '咖啡杯',
    camera: '相机',
    'grad-cap': '学士帽',
    lightning: '闪电',
    flame: '火焰',
    diamond: '钻石',
  },
};

export function getLocalizedStickerLabel(
  stickerId: string,
  fallbackLabel: string,
  lang: CustomerLang,
): string {
  if (lang === 'th') return fallbackLabel;
  return STICKER_LABELS[lang][stickerId] ?? fallbackLabel;
}

const FONT_TRANSLATIONS: Record<
  Exclude<CustomerLang, 'th'>,
  Record<string, { label: string; shortLabel: string; sample: string }>
> = {
  en: {
    mali: { label: 'Mali (Cute Hand)', shortLabel: 'Mali', sample: 'Love Mom' },
    itim: { label: 'Itim (Playful)', shortLabel: 'Itim', sample: 'So Cute' },
    sriracha: { label: 'Sriracha (Marker)', shortLabel: 'Sriracha', sample: 'Best Dad' },
    charm: { label: 'Charm (Calligraphy)', shortLabel: 'Charm', sample: 'Sweet Love' },
    pacifico: { label: 'Pacifico (Brush)', shortLabel: 'Pacifico', sample: 'Mom & Dad' },
    dancing: { label: 'Dancing Script', shortLabel: 'Dancing', sample: 'Forever Love' },
    caveat: { label: 'Caveat (Handwriting)', shortLabel: 'Caveat', sample: 'My Family' },
    fredoka: { label: 'Fredoka (Bold Round)', shortLabel: 'Fredoka', sample: 'KASET FAIR' },
    prompt: { label: 'Prompt (Clean)', shortLabel: 'Prompt', sample: 'Clean • 081-xxx' },
    kanit: { label: 'Kanit (Modern Bold)', shortLabel: 'Kanit', sample: 'Laser • NFC' },
  },
  zh: {
    mali: { label: 'Mali (可爱手写)', shortLabel: 'Mali', sample: 'Love Mom' },
    itim: { label: 'Itim (俏皮手写)', shortLabel: 'Itim', sample: 'So Cute' },
    sriracha: { label: 'Sriracha (马克笔)', shortLabel: 'Sriracha', sample: 'Best Dad' },
    charm: { label: 'Charm (优雅花体)', shortLabel: 'Charm', sample: 'Sweet Love' },
    pacifico: { label: 'Pacifico (毛笔体)', shortLabel: 'Pacifico', sample: 'Mom & Dad' },
    dancing: { label: 'Dancing Script', shortLabel: 'Dancing', sample: 'Forever Love' },
    caveat: { label: 'Caveat (随性手写)', shortLabel: 'Caveat', sample: 'My Family' },
    fredoka: { label: 'Fredoka (圆润粗体)', shortLabel: 'Fredoka', sample: 'KASET FAIR' },
    prompt: { label: 'Prompt (简约清晰)', shortLabel: 'Prompt', sample: 'Clean • 081-xxx' },
    kanit: { label: 'Kanit (现代锐利)', shortLabel: 'Kanit', sample: 'Laser • NFC' },
  },
};

export function getLocalizedFontOption(
  font: { id: string; label: string; sample: string },
  lang: CustomerLang,
): { label: string; shortLabel: string; sample: string } {
  if (lang === 'th') {
    return {
      label: font.label,
      shortLabel: font.label.split(' ')[0] || font.label,
      sample: font.sample,
    };
  }
  return (
    FONT_TRANSLATIONS[lang][font.id] ?? {
      label: font.label,
      shortLabel: font.label.split(' ')[0] || font.label,
      sample: font.sample,
    }
  );
}

const IMAGE_DEFAULT_NAME_KEYS = [
  'artwork',
  'sampleArt',
  'signature',
  'photoFromMobile',
  'sigFromMobile',
  'liveSigFromMobile',
  'liveSig',
] as const;

const INSTANT_MODE_KEYS = ['sketch', 'threshold', 'stamp'] as const;

const CARTOON_STYLE_SLUG_RE =
  /\((cute-doodle|korean-outline|chibi-sticker|minimal-sketch|full-sketch)\)/;

export function getLocalizedLayerDisplayName(layer: Layer, lang: CustomerLang): string {
  const copy = CUSTOMER_COPY[lang];
  if (layer.type === 'text') {
    const trimmed = layer.text.trim();
    return `${copy.step2.defaultNames.textPrefix} ${trimmed || copy.step2.defaultNames.emptyText}`;
  }
  if (layer.type === 'sticker') {
    const stripped = layer.name.replace(/^(ไอคอน:|Icon:|图标:)\s*/u, '').trim();
    const localizedLabel = getLocalizedStickerLabel(layer.stickerId, stripped, lang);
    return `${copy.step2.defaultNames.iconPrefix} ${localizedLabel}`;
  }

  if (layer.id === 'cust-art') {
    return copy.step2.defaultNames.sampleArt;
  }

  const slugMatch = layer.name.match(CARTOON_STYLE_SLUG_RE);
  if (slugMatch) {
    const styleId = slugMatch[1];
    const localizedStyleName =
      lang === 'th'
        ? STYLE_THAI_NAMES[styleId] ?? styleId
        : STYLE_TRANSLATIONS[lang][styleId]?.name ?? styleId;
    return `${copy.step2.defaultNames.cartoonPrefix} (${localizedStyleName})`;
  }

  for (const key of IMAGE_DEFAULT_NAME_KEYS) {
    if (CUSTOMER_LANG_ORDER.some((l) => CUSTOMER_COPY[l].step2.defaultNames[key] === layer.name)) {
      return copy.step2.defaultNames[key];
    }
  }

  for (const modeKey of INSTANT_MODE_KEYS) {
    if (CUSTOMER_LANG_ORDER.some((l) => CUSTOMER_COPY[l].step2.instantModes[modeKey] === layer.name)) {
      return copy.step2.instantModes[modeKey];
    }
  }

  if (lang !== 'th' && /[\u0E00-\u0E7F]/.test(layer.name)) {
    return layer.kind === 'signature'
      ? copy.step2.defaultNames.signature
      : copy.step2.defaultNames.artwork;
  }

  return layer.name;
}

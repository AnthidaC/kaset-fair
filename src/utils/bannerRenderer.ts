export type BannerSizeId =
  | 'poster-a4'
  | 'fb-web'
  | 'ig-square'
  | 'story-tiktok'
  | 'fb-cover'
  | 'web-leaderboard'
  | 'web-mrec';

export type BannerThemeId = 'warm-craft' | 'fair-pastel' | 'premium-nfc';

export interface BannerSizeSpec {
  id: BannerSizeId;
  width: number;
  height: number;
  label: string;
  usage: string;
  filename: string;
}

export const BANNER_SIZES: BannerSizeSpec[] = [
  {
    id: 'poster-a4',
    width: 1240,
    height: 1754,
    label: 'โปสเตอร์หน้าร้าน / ตั้งโต๊ะ (A4/A3)',
    usage: 'พิมพ์ตั้งหน้าร้านหรือส่งโปรโมท พร้อม QR Add LINE ขนาดใหญ่ 1240×1754',
    filename: 'poster-1240x1754-booth-a4.png',
  },
  {
    id: 'fb-web',
    width: 1200,
    height: 628,
    label: 'Facebook / Web Hero',
    usage: 'โพสต์โปรโมทเพจ & แบนเนอร์เว็บ 1200×628',
    filename: 'banner-1200x628-fb-web.png',
  },
  {
    id: 'ig-square',
    width: 1080,
    height: 1080,
    label: 'IG / FB Square',
    usage: 'โพสต์ฟีด IG / FB / Shopee 1080×1080',
    filename: 'banner-1080x1080-ig-square.png',
  },
  {
    id: 'story-tiktok',
    width: 1080,
    height: 1920,
    label: 'Story / TikTok / Reels',
    usage: 'สตอรี่ / Reels / TikTok 1080×1920',
    filename: 'banner-1080x1920-story-tiktok.png',
  },
  {
    id: 'fb-cover',
    width: 1640,
    height: 624,
    label: 'Facebook Page Cover',
    usage: 'ปกเพจร้าน Facebook 1640×624',
    filename: 'banner-1640x624-fb-cover.png',
  },
  {
    id: 'web-leaderboard',
    width: 728,
    height: 90,
    label: 'Web Leaderboard',
    usage: 'แบนเนอร์หัวเว็บพาร์ทเนอร์ 728×90',
    filename: 'banner-728x90-web-leaderboard.png',
  },
  {
    id: 'web-mrec',
    width: 300,
    height: 250,
    label: 'Web Side Banner',
    usage: 'แบนเนอร์กล่องข้างเว็บ 300×250',
    filename: 'banner-300x250-web-mrec.png',
  },
];

export interface StudioProductPhoto {
  id: string;
  label: string;
  url: string;
}

export const STUDIO_PRODUCT_GALLERY: StudioProductPhoto[] = [
  { id: 'family', label: 'พวงกุญแจ 3 ทรง', url: '/promo/hero-keychains.jpg' },
  { id: 'nfc', label: 'แตะ NFC มือถือ', url: '/promo/nfc-keychain-tap.jpg' },
  { id: 'pets', label: 'น้องหมา-แมว', url: '/promo/product-pets.jpg' },
  { id: 'signature', label: 'ลายเซ็นบนไม้', url: '/promo/product-signature.jpg' },
  { id: 'giftbox', label: 'กล่องของขวัญคู่', url: '/promo/product-giftbox.jpg' },
  { id: 'shapes', label: 'ครบ 5 ทรงไม้', url: '/promo/product-shapes.jpg' },
  { id: 'coaster-sq', label: 'ที่รองแก้วเหลี่ยม', url: '/promo/product-coaster-square.jpg' },
  { id: 'coaster-rd', label: 'ที่รองแก้วกลม', url: '/promo/product-coaster-round.jpg' },
];

export interface BannerThemePalette {
  id: BannerThemeId;
  name: string;
  bg: string;
  bgAccent: string;
  bgSoft: string;
  ink: string;
  muted: string;
  accent: string;
  accentText: string;
  woodDark: string;
  cardBg: string;
  badgeBg: string;
  border: string;
}

export const BANNER_THEMES: Record<BannerThemeId, BannerThemePalette> = {
  'warm-craft': {
    id: 'warm-craft',
    name: 'อบอุ่นมินิมอล (ครีม-น้ำตาลไม้-ส้มอิฐ)',
    bg: '#FBF5EC',
    bgAccent: '#F2E5D2',
    bgSoft: '#EBD6BA',
    ink: '#3B2415',
    muted: '#745640',
    accent: '#C85A32',
    accentText: '#FFFFFF',
    woodDark: '#4F2E1A',
    cardBg: '#FFFFFF',
    badgeBg: '#FFF1E6',
    border: 'rgba(138, 86, 40, 0.16)',
  },
  'fair-pastel': {
    id: 'fair-pastel',
    name: 'สดใสงานแฟร์ (เหลืองครีม-น้ำตาล)',
    bg: '#FFFBEB',
    bgAccent: '#FEF3C7',
    bgSoft: '#FDE68A',
    ink: '#422006',
    muted: '#854D0E',
    accent: '#D97706',
    accentText: '#FFFFFF',
    woodDark: '#713F12',
    cardBg: '#FFFFFF',
    badgeBg: '#FEF9C3',
    border: 'rgba(180, 83, 9, 0.18)',
  },
  'premium-nfc': {
    id: 'premium-nfc',
    name: 'พรีเมียมคราฟต์ (น้ำตาลเข้ม-ทอง-ครีม)',
    bg: '#231710',
    bgAccent: '#332218',
    bgSoft: '#432D20',
    ink: '#FAF3E8',
    muted: '#D6C2AA',
    accent: '#D49B4B',
    accentText: '#1F130B',
    woodDark: '#140C07',
    cardBg: '#2E1F16',
    badgeBg: '#3D2A1E',
    border: 'rgba(212, 155, 75, 0.28)',
  },
};

export interface BannerContent {
  shopName: string;
  headline: string;
  subheadline: string;
  priceLabel: string;
  features: [string, string, string];
  contactLine: string;
  ctaText: string;
  theme: BannerThemeId;
  heroPhotoUrl: string;
  secondaryPhotoUrl: string;
  thirdPhotoUrl: string;
  showLineQr: boolean;
  lineId: string;
  lineAddUrl: string;
  customLineQrUrl: string;
}

export const DEFAULT_BANNER_CONTENT: BannerContent = {
  shopName: 'WoodCraft NFC Studio',
  headline: 'พวงกุญแจไม้เลเซอร์ คัสตอมลายได้ + ฝังชิป NFC',
  subheadline:
    'เปลี่ยนรูปถ่ายหรือลายเซ็นของคุณ เป็นพวงกุญแจไม้สุดน่ารักชิ้นเดียวในโลก แตะมือถือเปิดโปรไฟล์ เพลง หรือวิดีโอความทรงจำได้ทันที',
  priceLabel: 'เริ่มต้น 100.-',
  features: ['วาดรูป/ลายเซ็นเฉพาะคุณ', 'แตะ NFC เปิดลิงก์ได้ทันที', 'รอรับได้เลยใน 5 นาที'],
  contactLine: 'บูธงานเกษตรแฟร์  •  ส่งรูปสั่งทำล่วงหน้าได้ทาง LINE',
  ctaText: 'สแกน Add LINE สั่งทำ',
  theme: 'warm-craft',
  heroPhotoUrl: '/promo/hero-keychains.jpg',
  secondaryPhotoUrl: '/promo/nfc-keychain-tap.jpg',
  thirdPhotoUrl: '/promo/product-pets.jpg',
  showLineQr: true,
  lineId: '@woodcraft.nfc',
  lineAddUrl: 'https://line.me/ti/p/~@woodcraft.nfc',
  customLineQrUrl: '',
};

const LINE_GREEN = '#06C755';

function segmentThaiWords(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new Intl.Segmenter('th', { granularity: 'word' });
    return Array.from(seg.segment(text), (s) => s.segment);
  }
  return text.split(/(\s+)/);
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4,
): string[] {
  const words = segmentThaiWords(text.trim());
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current + word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current.trim()) {
        lines.push(current.trim());
      }
      if (ctx.measureText(word).width > maxWidth) {
        let piece = '';
        for (const ch of Array.from(word)) {
          if (ctx.measureText(piece + ch).width <= maxWidth) {
            piece += ch;
          } else {
            if (piece) lines.push(piece);
            piece = ch;
          }
        }
        current = piece;
      } else {
        current = word.trimStart();
      }
    }
    if (lines.length >= maxLines) break;
  }

  if (current.trim() && lines.length < maxLines) {
    lines.push(current.trim());
  }
  return lines;
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 4,
  align: CanvasTextAlign = 'left',
): number {
  const lines = wrapTextLines(ctx, text, maxWidth, maxLines);
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  lines.forEach((line, idx) => {
    ctx.fillText(line, x, y + idx * lineHeight);
  });
  return y + lines.length * lineHeight;
}

function drawRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  palette: BannerThemePalette,
  shadowBlur = 24,
) {
  ctx.save();
  ctx.shadowColor = 'rgba(40, 20, 8, 0.16)';
  ctx.shadowBlur = shadowBlur;
  ctx.shadowOffsetY = Math.round(shadowBlur * 0.35);
  ctx.fillStyle = palette.cardBg;
  drawRoundRect(ctx, x, y, w, h, radius);
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundRect(ctx, x, y, w, h, radius);
  ctx.clip();

  if (img && img.complete && img.naturalWidth > 0) {
    const imgRatio = img.naturalWidth / img.naturalHeight;
    const boxRatio = w / h;
    let dw = w;
    let dh = h;
    let dx = x;
    let dy = y;
    if (imgRatio > boxRatio) {
      dh = h;
      dw = h * imgRatio;
      dx = x - (dw - w) / 2;
    } else {
      dw = w;
      dh = w / imgRatio;
      dy = y - (dh - h) / 2;
    }
    ctx.drawImage(img, dx, dy, dw, dh);
  } else {
    ctx.fillStyle = palette.bgAccent;
    ctx.fillRect(x, y, w, h);
  }

  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  drawRoundRect(ctx, x, y, w, h, radius);
  ctx.stroke();
  ctx.restore();
}

function drawNfcWaveIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(2, size * 0.12);
  for (let i = 1; i <= 3; i++) {
    const r = size * (0.24 * i);
    ctx.beginPath();
    ctx.arc(cx - size * 0.2, cy, r, -Math.PI * 0.36, Math.PI * 0.36);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  bgColor: string,
  textColor: string,
  padX: number,
  padY: number,
  withNfcIcon = false,
): { w: number; h: number } {
  ctx.save();
  ctx.font = `600 ${fontSize}px "Prompt", "Kanit", sans-serif`;
  const textW = ctx.measureText(text).width;
  const iconSpace = withNfcIcon ? fontSize * 1.35 : 0;
  const w = textW + padX * 2 + iconSpace;
  const h = fontSize + padY * 2;

  ctx.fillStyle = bgColor;
  drawRoundRect(ctx, x, y, w, h, h / 2);
  ctx.fill();

  if (withNfcIcon) {
    drawNfcWaveIcon(ctx, x + padX + fontSize * 0.45, y + h / 2, fontSize * 0.9, textColor);
  }

  ctx.fillStyle = textColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX + iconSpace, y + h / 2 + 1);
  ctx.restore();
  return { w, h };
}

function drawLineQrCard(
  ctx: CanvasRenderingContext2D,
  qrImg: HTMLImageElement | undefined,
  lineId: string,
  x: number,
  y: number,
  w: number,
  h: number,
  subtitle = 'สแกน Add LINE',
) {
  ctx.save();
  ctx.shadowColor = 'rgba(20, 30, 15, 0.14)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = '#FFFFFF';
  drawRoundRect(ctx, x, y, w, h, Math.min(20, w * 0.12));
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(6, 199, 85, 0.45)';
  ctx.lineWidth = Math.max(2, w * 0.015);
  drawRoundRect(ctx, x, y, w, h, Math.min(20, w * 0.12));
  ctx.stroke();

  const pad = Math.round(w * 0.08);
  const badgeH = Math.min(34, Math.max(18, Math.round(h * 0.13)));

  // Green LINE header pill
  ctx.fillStyle = LINE_GREEN;
  drawRoundRect(ctx, x + pad, y + pad * 0.75, w - pad * 2, badgeH, badgeH / 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let badgeFontSize = Math.max(10, Math.round(badgeH * 0.52));
  const maxBadgeTextW = w - pad * 2.6;
  while (badgeFontSize > 9) {
    ctx.font = `700 ${badgeFontSize}px "Kanit", "Prompt", sans-serif`;
    if (ctx.measureText('LINE  •  ADD FRIEND').width <= maxBadgeTextW) break;
    badgeFontSize -= 0.5;
  }
  ctx.fillText('LINE  •  ADD FRIEND', x + w / 2, y + pad * 0.75 + badgeH / 2 + 0.5);

  // Scannable QR Code area (strictly high-contrast square)
  const labelHeight = Math.max(28, Math.round(h * 0.22));
  const availH = h - pad * 1.5 - badgeH - labelHeight;
  const qrSize = Math.max(40, Math.min(w - pad * 2, availH));
  const qrX = x + (w - qrSize) / 2;
  const qrY = y + pad * 0.95 + badgeH;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(qrX, qrY, qrSize, qrSize);
  if (qrImg && qrImg.complete && qrImg.naturalWidth > 0) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);
    ctx.imageSmoothingEnabled = true;
  } else {
    ctx.strokeStyle = '#d6d3d1';
    ctx.strokeRect(qrX + 4, qrY + 4, qrSize - 8, qrSize - 8);
  }

  // LINE ID + Subtitle
  const textCenterY = qrY + qrSize + (y + h - (qrY + qrSize)) / 2;
  ctx.fillStyle = '#14532d';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const idSize = Math.max(10, Math.min(20, Math.round(w * 0.1)));
  ctx.font = `700 ${idSize}px "Kanit", "Prompt", sans-serif`;
  ctx.fillText(lineId || '@woodcraft.nfc', x + w / 2, textCenterY - idSize * 0.45);

  ctx.fillStyle = '#57534e';
  ctx.font = `500 ${Math.max(9, Math.round(idSize * 0.74))}px "Prompt", sans-serif`;
  ctx.fillText(subtitle, x + w / 2, textCenterY + idSize * 0.58);
  ctx.restore();
}

function drawBackgroundDecor(ctx: CanvasRenderingContext2D, w: number, h: number, palette: BannerThemePalette) {
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.fillStyle = palette.bgAccent;
  ctx.beginPath();
  ctx.arc(w * 0.92, h * 0.14, Math.max(w, h) * 0.32, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = palette.bgSoft;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.arc(w * 0.06, h * 0.92, Math.max(w, h) * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function renderPromoBanner(
  ctx: CanvasRenderingContext2D,
  sizeId: BannerSizeId,
  content: BannerContent,
  images: {
    hero?: HTMLImageElement;
    secondary?: HTMLImageElement;
    third?: HTMLImageElement;
    lineQr?: HTMLImageElement;
  },
): void {
  const spec = BANNER_SIZES.find((s) => s.id === sizeId) ?? BANNER_SIZES[0];
  const palette = BANNER_THEMES[content.theme];
  const w = spec.width;
  const h = spec.height;

  drawBackgroundDecor(ctx, w, h, palette);

  if (sizeId === 'poster-a4') {
    // 1240 x 1754: Printable Booth Stand / A4-A3 Poster with 3-photo collage & large Add LINE QR Card
    const padX = 68;

    drawPill(ctx, `${content.shopName}  •  CUSTOM WOOD + NFC`, padX, 58, 22, palette.badgeBg, palette.accent, 24, 11, true);
    drawPill(ctx, content.priceLabel, w - padX - 245, 52, 34, palette.accent, palette.accentText, 30, 14);

    ctx.fillStyle = palette.ink;
    ctx.font = `700 62px "Kanit", "Prompt", sans-serif`;
    const afterHeadline = drawWrappedText(ctx, content.headline, padX, 138, w - padX * 2, 76, 2);

    ctx.fillStyle = palette.muted;
    ctx.font = `400 26px "Prompt", sans-serif`;
    const afterSub = drawWrappedText(ctx, content.subheadline, padX, afterHeadline + 14, w - padX * 2, 38, 3);

    // 3-Photo Bento Showcase Collage
    const gridY = Math.max(afterSub + 28, 415);
    const leftPhotoW = 675;
    const rightPhotoW = w - padX * 2 - leftPhotoW - 24;
    const gridH = 570;
    const rightTopH = 273;
    const rightBotH = gridH - rightTopH - 24;

    drawCoverImage(ctx, images.hero, padX, gridY, leftPhotoW, gridH, 32, palette, 28);
    drawCoverImage(ctx, images.secondary, padX + leftPhotoW + 24, gridY, rightPhotoW, rightTopH, 26, palette, 22);
    drawCoverImage(
      ctx,
      images.third,
      padX + leftPhotoW + 24,
      gridY + rightTopH + 24,
      rightPhotoW,
      rightBotH,
      26,
      palette,
      22,
    );

    // 3-Step Ordering Strip
    const stepsY = gridY + gridH + 34;
    const stepCardW = (w - padX * 2 - 36) / 3;
    const stepTitles = ['1. ส่งรูป / เซ็นชื่อ', '2. เลือกสไตล์ & NFC', '3. ยิงเลเซอร์รอรับ'];
    const stepSubs = [
      content.features[0] || 'การ์ตูนน่ารักหรือลายเซ็นจริง',
      content.features[1] || 'แตะมือถือเปิดลิงก์ได้ทันที',
      content.features[2] || 'รอรับหน้าร้านใน 5 นาที',
    ];

    for (let i = 0; i < 3; i++) {
      const sx = padX + i * (stepCardW + 18);
      ctx.save();
      ctx.fillStyle = palette.cardBg;
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 2;
      drawRoundRect(ctx, sx, stepsY, stepCardW, 136, 22);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = palette.accent;
      ctx.font = `700 24px "Kanit", sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(stepTitles[i], sx + 22, stepsY + 24);

      ctx.fillStyle = palette.muted;
      ctx.font = `500 20px "Prompt", sans-serif`;
      drawWrappedText(ctx, stepSubs[i], sx + 22, stepsY + 62, stepCardW - 44, 28, 2);
    }

    // Bottom Booth CTA + Large Scannable Add LINE QR Card
    const botY = stepsY + 170;
    const botH = h - botY - 56;
    ctx.save();
    ctx.fillStyle = palette.cardBg;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    drawRoundRect(ctx, padX, botY, w - padX * 2, botH, 32);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    if (content.showLineQr) {
      const qrBoxW = 290;
      const qrBoxH = botH - 44;
      drawLineQrCard(
        ctx,
        images.lineQr,
        content.lineId,
        w - padX - qrBoxW - 24,
        botY + 22,
        qrBoxW,
        qrBoxH,
        'สแกนส่งรูป / สั่งทำได้เลย',
      );

      const textMaxW = w - padX * 2 - qrBoxW - 96;
      drawPill(ctx, 'แอดไลน์สั่งทำ / ส่งรูปหน้าบูธ', padX + 36, botY + 42, 20, '#ECFDF5', '#047857', 20, 9);

      ctx.fillStyle = palette.ink;
      ctx.font = `700 44px "Kanit", sans-serif`;
      const afterCta = drawWrappedText(
        ctx,
        'สแกน QR Code ส่งรูปถ่าย หรือสอบถามคิวงานทาง LINE',
        padX + 36,
        botY + 105,
        textMaxW,
        56,
        2,
      );

      ctx.fillStyle = palette.muted;
      ctx.font = `500 24px "Prompt", sans-serif`;
      drawWrappedText(ctx, content.contactLine, padX + 36, afterCta + 20, textMaxW, 34, 2);

      drawPill(ctx, `LINE ID: ${content.lineId}`, padX + 36, botY + botH - 96, 24, LINE_GREEN, '#FFFFFF', 26, 13);
    } else {
      ctx.fillStyle = palette.ink;
      ctx.font = `700 46px "Kanit", sans-serif`;
      drawWrappedText(ctx, content.ctaText, padX + 44, botY + 56, w - padX * 2 - 88, 58, 2);
      ctx.fillStyle = palette.muted;
      ctx.font = `500 26px "Prompt", sans-serif`;
      drawWrappedText(ctx, content.contactLine, padX + 44, botY + 145, w - padX * 2 - 88, 36, 2);
    }
    return;
  }

  if (sizeId === 'fb-web') {
    // 1200 x 628: Left copy + compact Add LINE QR card, Right showcase collage
    const padX = 54;
    const leftW = 605;

    drawPill(ctx, `${content.shopName}  •  NFC SMART KEYCHAIN`, padX, 40, 17, palette.badgeBg, palette.accent, 18, 8, true);

    ctx.fillStyle = palette.ink;
    ctx.font = `700 44px "Kanit", "Prompt", sans-serif`;
    const afterHeadline = drawWrappedText(ctx, content.headline, padX, 98, leftW, 54, 2);

    ctx.fillStyle = palette.muted;
    ctx.font = `400 20px "Prompt", sans-serif`;
    const afterSub = drawWrappedText(ctx, content.subheadline, padX, afterHeadline + 12, leftW - 16, 28, 3);

    // Feature chips row
    let chipY = Math.max(afterSub + 16, 312);
    let chipX = padX;
    for (const feat of content.features) {
      if (!feat.trim()) continue;
      ctx.font = `600 13.5px "Prompt", "Kanit", sans-serif`;
      const estW = ctx.measureText(`✓ ${feat}`).width + 24;
      if (chipX > padX && chipX + estW > 650) {
        chipX = padX;
        chipY += 35;
      }
      const chip = drawPill(ctx, `✓ ${feat}`, chipX, chipY, 13.5, palette.cardBg, palette.ink, 12, 6);
      chipX += chip.w + 8;
    }

    if (content.showLineQr) {
      // Bottom row: Add LINE QR card + CTA + Contact
      drawLineQrCard(ctx, images.lineQr, content.lineId, padX, 412, 138, 174, 'สแกน Add LINE');
      const textStartX = padX + 158;
      drawPill(ctx, content.ctaText, textStartX, 444, 19, LINE_GREEN, '#FFFFFF', 22, 12);
      ctx.fillStyle = palette.muted;
      ctx.font = `500 16px "Prompt", sans-serif`;
      drawWrappedText(ctx, content.contactLine, textStartX, 504, 380, 24, 2);
    } else {
      const cta = drawPill(ctx, content.ctaText, padX, 514, 20, palette.accent, palette.accentText, 26, 13);
      ctx.fillStyle = palette.muted;
      ctx.font = `500 17px "Prompt", sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(content.contactLine, padX + cta.w + 18, 514 + cta.h / 2);
    }

    // Right Photos Collage
    drawCoverImage(ctx, images.hero, 700, 48, 442, 365, 28, palette, 28);
    drawCoverImage(ctx, images.secondary, 848, 352, 312, 228, 22, palette, 24);

    // Floating Price Badge
    ctx.save();
    ctx.fillStyle = palette.accent;
    ctx.shadowColor = 'rgba(0,0,0,0.18)';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(762, 435, 70, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = palette.accentText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 15px "Prompt", sans-serif`;
    ctx.fillText('ราคาพิเศษ', 762, 414);
    ctx.font = `700 26px "Kanit", sans-serif`;
    ctx.fillText(content.priceLabel, 762, 447);
    return;
  }

  if (sizeId === 'ig-square') {
    // 1080 x 1080: Editorial Top Header + Center Images + Bottom Feature Strip + QR Card
    const padX = 60;
    drawPill(ctx, `${content.shopName}  •  NFC KEYCHAIN`, padX, 46, 19, palette.badgeBg, palette.accent, 22, 10, true);
    drawPill(ctx, content.priceLabel, w - padX - 210, 44, 27, palette.accent, palette.accentText, 28, 11);

    ctx.fillStyle = palette.ink;
    ctx.font = `700 48px "Kanit", sans-serif`;
    const afterHeadline = drawWrappedText(ctx, content.headline, padX, 118, w - padX * 2, 58, 2);

    ctx.fillStyle = palette.muted;
    ctx.font = `400 22px "Prompt", sans-serif`;
    drawWrappedText(ctx, content.subheadline, padX, afterHeadline + 8, w - padX * 2, 30, 2);

    // Center Visuals
    drawCoverImage(ctx, images.hero, padX, 326, 650, 468, 30, palette, 28);
    drawCoverImage(ctx, images.secondary, 734, 326, 286, 468, 26, palette, 24);

    if (content.showLineQr) {
      // Bottom left: features + CTA + contact; Bottom right: Add LINE QR box
      const qrW = 176;
      const qrH = 216;
      drawLineQrCard(ctx, images.lineQr, content.lineId, w - padX - qrW, 822, qrW, qrH, 'สแกน Add LINE');

      let fx = padX;
      let fy = 828;
      for (const feat of content.features) {
        if (!feat.trim()) continue;
        ctx.font = `600 16px "Prompt", sans-serif`;
        const estW = ctx.measureText(`✓ ${feat}`).width + 30;
        if (fx > padX && fx + estW > w - padX - qrW - 24) {
          fx = padX;
          fy += 46;
        }
        const p = drawPill(ctx, `✓ ${feat}`, fx, fy, 16, palette.cardBg, palette.ink, 15, 8);
        fx += p.w + 10;
      }

      drawPill(ctx, `${content.ctaText}  ${content.lineId}`, padX, 932, 20, LINE_GREEN, '#FFFFFF', 24, 12);
      ctx.fillStyle = palette.muted;
      ctx.font = `500 18px "Prompt", sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(content.contactLine, padX, 996);
    } else {
      let fx = padX;
      for (const feat of content.features) {
        if (!feat.trim()) continue;
        const p = drawPill(ctx, `✓ ${feat}`, fx, 836, 18, palette.cardBg, palette.ink, 18, 10);
        fx += p.w + 12;
      }
      const cta = drawPill(ctx, content.ctaText, padX, 926, 22, palette.accent, palette.accentText, 28, 14);
      ctx.fillStyle = palette.ink;
      ctx.font = `600 21px "Prompt", sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(content.contactLine, w - padX, 926 + cta.h / 2);
    }
    return;
  }

  if (sizeId === 'story-tiktok') {
    // 1080 x 1920: Respect top 210px and bottom 250px safe zones!
    const padX = 72;
    const center = w / 2;

    const brandPillW = (() => {
      ctx.font = `600 24px "Prompt", sans-serif`;
      return ctx.measureText(content.shopName).width + 92;
    })();
    drawPill(ctx, content.shopName, center - brandPillW / 2, 210, 24, palette.badgeBg, palette.accent, 26, 12, true);

    ctx.fillStyle = palette.ink;
    ctx.font = `700 60px "Kanit", sans-serif`;
    const afterHeadline = drawWrappedText(ctx, content.headline, center, 286, w - padX * 2, 74, 3, 'center');

    ctx.fillStyle = palette.muted;
    ctx.font = `400 27px "Prompt", sans-serif`;
    drawWrappedText(ctx, content.subheadline, center, afterHeadline + 14, w - padX * 2 - 40, 38, 3, 'center');

    // Hero photos stacked cleanly
    drawCoverImage(ctx, images.hero, padX, 660, w - padX * 2, 480, 34, palette, 30);
    drawCoverImage(ctx, images.secondary, padX + 325, 1030, w - padX * 2 - 325, 275, 28, palette, 26);

    // Price badge
    ctx.save();
    ctx.fillStyle = palette.accent;
    ctx.shadowColor = 'rgba(0,0,0,0.22)';
    ctx.shadowBlur = 20;
    drawRoundRect(ctx, padX, 1090, 298, 134, 26);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = palette.accentText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 21px "Prompt", sans-serif`;
    ctx.fillText('คัสตอมครบชุด', padX + 149, 1134);
    ctx.font = `700 42px "Kanit", sans-serif`;
    ctx.fillText(content.priceLabel, padX + 149, 1184);

    if (content.showLineQr) {
      // Lower row inside safe zone: left features + LINE pill, right QR Card
      const qrW = 240;
      const qrH = 290;
      drawLineQrCard(ctx, images.lineQr, content.lineId, w - padX - qrW, 1345, qrW, qrH, 'สแกน Add LINE');

      let fy = 1350;
      for (const feat of content.features) {
        if (!feat.trim()) continue;
        drawPill(ctx, `✓  ${feat}`, padX, fy, 22, palette.cardBg, palette.ink, 22, 11);
        fy += 62;
      }
      drawPill(ctx, `${content.ctaText}`, padX, 1552, 23, LINE_GREEN, '#FFFFFF', 26, 13);

      ctx.fillStyle = palette.muted;
      ctx.font = `600 22px "Prompt", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(content.contactLine, center, 1665);
    } else {
      let fy = 1365;
      for (const feat of content.features) {
        if (!feat.trim()) continue;
        ctx.font = `600 24px "Prompt", sans-serif`;
        const pw = ctx.measureText(`✓  ${feat}`).width + 56;
        drawPill(ctx, `✓  ${feat}`, center - pw / 2, fy, 24, palette.cardBg, palette.ink, 28, 12);
        fy += 64;
      }

      ctx.font = `700 28px "Kanit", sans-serif`;
      const ctaW = ctx.measureText(content.ctaText).width + 80;
      drawPill(ctx, content.ctaText, center - ctaW / 2, 1585, 28, palette.accent, palette.accentText, 40, 16);

      ctx.fillStyle = palette.muted;
      ctx.font = `600 24px "Prompt", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(content.contactLine, center, 1676);
    }
    return;
  }

  if (sizeId === 'fb-cover') {
    // 1640 x 624: Keep bottom-left 220x220 safe for FB Page profile avatar!
    const textX = 265;
    const textW = content.showLineQr ? 610 : 730;

    drawPill(ctx, `${content.shopName}  •  CUSTOM WOOD + NFC`, textX, 58, 19, palette.badgeBg, palette.accent, 22, 9, true);

    ctx.fillStyle = palette.ink;
    ctx.font = `700 48px "Kanit", sans-serif`;
    const afterH = drawWrappedText(ctx, content.headline, textX, 122, textW, 60, 2);

    ctx.fillStyle = palette.muted;
    ctx.font = `400 22px "Prompt", sans-serif`;
    drawWrappedText(ctx, content.subheadline, textX, afterH + 12, textW - 10, 32, 3);

    let fx = textX;
    for (const feat of content.features.slice(0, 2)) {
      if (!feat.trim()) continue;
      const p = drawPill(ctx, `✓ ${feat}`, fx, 412, 17, palette.cardBg, palette.ink, 16, 8);
      fx += p.w + 10;
    }
    drawPill(ctx, content.priceLabel, fx, 412, 19, palette.accent, palette.accentText, 22, 8);

    ctx.fillStyle = palette.ink;
    ctx.font = `600 20px "Prompt", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(content.contactLine, textX, 498);

    if (content.showLineQr) {
      drawLineQrCard(ctx, images.lineQr, content.lineId, 895, 220, 178, 220, 'สแกน Add LINE');
      drawCoverImage(ctx, images.hero, 1100, 56, 485, 340, 26, palette, 26);
      drawCoverImage(ctx, images.secondary, 1245, 355, 340, 215, 22, palette, 22);
    } else {
      drawCoverImage(ctx, images.hero, 1045, 58, 535, 360, 28, palette, 26);
      drawCoverImage(ctx, images.secondary, 1210, 360, 355, 215, 22, palette, 22);
    }
    return;
  }

  if (sizeId === 'web-leaderboard') {
    // 728 x 90: Compact horizontal strip
    drawCoverImage(ctx, images.hero, 10, 8, 106, 74, 10, palette, 8);
    drawCoverImage(ctx, images.secondary, 122, 8, 74, 74, 10, palette, 8);

    const textX = 210;
    const maxTextW = 350;
    ctx.fillStyle = palette.accent;
    ctx.font = `700 12.5px "Prompt", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`${content.shopName}  •  ${content.priceLabel}`, textX, 12);

    ctx.fillStyle = palette.ink;
    let hSize = 18;
    while (hSize > 12) {
      ctx.font = `700 ${hSize}px "Kanit", sans-serif`;
      if (ctx.measureText(content.headline).width <= maxTextW) break;
      hSize -= 0.5;
    }
    ctx.fillText(content.headline, textX, 33);

    ctx.fillStyle = palette.muted;
    ctx.font = `500 12.5px "Prompt", sans-serif`;
    const lineTag = content.showLineQr ? `LINE: ${content.lineId}  •  ` : '';
    ctx.fillText(lineTag + content.features[0], textX, 62);

    const btnColor = content.showLineQr ? LINE_GREEN : palette.accent;
    const btnTextColor = content.showLineQr ? '#FFFFFF' : palette.accentText;
    const btnLabel = content.showLineQr ? 'Add LINE' : content.ctaText.split('/')[0].trim();
    drawPill(ctx, btnLabel, 584, 23, 14, btnColor, btnTextColor, 20, 12);
    return;
  }

  // web-mrec: 300 x 250
  drawCoverImage(ctx, images.hero, 14, 12, 272, 114, 14, palette, 10);
  drawPill(ctx, content.priceLabel, 22, 20, 12, palette.accent, palette.accentText, 10, 5);

  ctx.fillStyle = palette.ink;
  ctx.font = `700 18px "Kanit", sans-serif`;
  drawWrappedText(ctx, content.headline, 16, 134, 268, 22, 2);

  ctx.fillStyle = palette.muted;
  ctx.font = `500 12px "Prompt", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(content.showLineQr ? `LINE: ${content.lineId} • NFC แตะมือถือ` : `${content.shopName} • NFC`, 16, 184);

  const btnColor = content.showLineQr ? LINE_GREEN : palette.accent;
  const btnTextColor = content.showLineQr ? '#FFFFFF' : palette.accentText;
  const btnLabel = content.showLineQr ? `Add LINE ${content.lineId}` : content.ctaText.split('/')[0].trim();
  drawPill(ctx, btnLabel, 16, 206, 12.5, btnColor, btnTextColor, 14, 8, !content.showLineQr);
}

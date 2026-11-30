export type StyleId =
  | 'cute-doodle'
  | 'korean-outline'
  | 'chibi-sticker'
  | 'minimal-sketch'
  | 'full-sketch';

export interface StylePreset {
  id: StyleId;
  name: string;
  badge: string;
  description: string;
  defaultPrompt: string;
}

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'cute-doodle',
    name: 'จิบิแก้มป่องน่ารัก',
    badge: 'ขายดี • คน/สัตว์/วิว',
    description: 'หน้ากลมตาโตน่ารัก ขีดแก้ม ผมดำคม เก็บเอกลักษณ์ครบ ถ้าเป็นรูปวิว/สิ่งของจะวาดเป็นการ์ตูนน่ารักให้เอง',
    defaultPrompt: [
      'Redraw the reference photo into an adorable minimalist Korean doodle cartoon black-and-white line-art illustration like a cute LINE sticker for wooden keychain laser engraving.',
      'Adapt gracefully to the subject:',
      '- If the photo shows people or pets: draw soft round chubby cheeks, cute cartoon dot/round eyes (no eyelids, no realistic irises), subtle cheek blush dash marks, and a sweet gentle tiny smile without detailed teeth. Faithfully preserve hairstyle, bangs, glasses, mustache/beard, clothing collar, pose, and any pets in matching cute chibi doodle style; remove distracting crowds onto pure #FFFFFF.',
      '- If the photo shows scenery, a landmark, architecture, vehicle, flower, food, or an object (with no main person/pet): DO NOT invent fake faces or characters — redraw the entire scene or object as an adorable simplified storybook/LINE-sticker doodle with clean bold #000000 outlines on pure #FFFFFF.',
      'Universal laser rules:',
      '- Use clean, uniform bold pure solid BLACK (#000000) ink outlines on a completely pure flat solid WHITE (#FFFFFF) background with generous white margin.',
      '- STRICTLY NO gray shading, NO smooth gradients, NO cross-hatching, NO halftone dots, NO border frames, and NO text.',
    ].join('\n'),
  },
  {
    id: 'korean-outline',
    name: 'มินิมอลเกาหลีเส้นขาว',
    badge: 'ผมขาวคลีน • เลเซอร์ไว',
    description: 'เส้นขอบล้วนไม่ถมดำ ตาจุดจิ๋ว ไร้รูจมูก ทั้งคน สัตว์เลี้ยง และรูปวิว ยิงเลเซอร์ไวและคลีนบนไม้',
    defaultPrompt: [
      'Redraw the reference photo in an adorable minimalist Korean doodle black-and-white line-art style using ONLY clean unfilled white shapes outlined in black ink.',
      'Adapt gracefully to the subject:',
      '- If the photo shows people or pets: draw hair as clean hollow white outlines with minimal parted strand details (STRICTLY DO NOT fill hair solid black), soft round chubby face, tiny solid black dot eyes, NO nose and NO nostrils, tiny subtle cheek blush dash marks, and a sweet tiny gentle smile. Preserve exact haircut silhouette, glasses, accessories, pose, and pets; remove busy crowds onto pure #FFFFFF.',
      '- If the photo shows scenery, architecture, vehicle, flower, or an object: DO NOT invent fake faces — redraw the complete landscape, building, or object in clean hollow white minimalist Korean monoline outlines (NO solid black filled blocks) on pure #FFFFFF.',
      'Universal laser rules:',
      '- Use ONLY clean uniform medium-thick solid BLACK (#000000) ink lines on a pure flat solid WHITE (#FFFFFF) background.',
      '- STRICTLY NO solid black fill blocks, NO gray shading, NO cross-hatching, NO border frames, and NO text.',
    ].join('\n'),
  },
  {
    id: 'chibi-sticker',
    name: 'สติกเกอร์ไลน์เส้นหนา',
    badge: 'เส้นหนา • ชัดแม้ 3 ซม.',
    description: 'หน้ากลมแก้มป่อง เส้นหนาอวบ เห็นชัดแม้บนพวงกุญแจจิ๋ว 3 ซม. ใช้ได้ทั้งคน สัตว์ และวิว',
    defaultPrompt: [
      'Transform the reference photo into an adorable kawaii chunky LINE sticker doodle black-and-white line-art illustration optimized to remain crystal clear even on a tiny 3cm wooden keychain.',
      'Adapt gracefully to the subject:',
      '- If the photo shows people or pets: simplify into chunky rounded shapes with super round chubby cheeks, cute bold cartoon eyes, cheerful gentle smile, and recognizable hairstyle, bangs, glasses, hat, pose, or pets; remove distracting background clutter onto pure #FFFFFF.',
      '- If the photo shows scenery, a landmark, vehicle, food, or an object: DO NOT invent faces — redraw the entire scene or object as an adorable chunky extra-bold vector sticker icon with simplified clean curves readable at 30mm size on pure #FFFFFF.',
      'Universal laser rules:',
      '- Use extra-bold uniform pure solid BLACK (#000000) monoline outlines on a completely pure solid WHITE (#FFFFFF) background.',
      '- STRICTLY NO thin fragile lines, NO gray tones, NO gradients, NO cross-hatching, NO border frames, and NO text.',
    ].join('\n'),
  },
  {
    id: 'minimal-sketch',
    name: 'มินิมอลพอร์ตเทรต & วิว',
    badge: 'เรียบหรู • รูปคู่/วิว/รับปริญญา',
    description: 'คงสัดส่วนสมจริงขึ้น ลายเส้นสะอาดเรียบหรู เหมาะกับรูปคู่ ครอบครัว วิวทิวทัศน์ รับปริญญา และโลโก้',
    defaultPrompt: [
      'Redraw the reference photo as a clean, minimalist continuous-ink line-art illustration optimized for wood laser engraving.',
      'Adapt gracefully to the subject:',
      '- If the photo shows people, couples, families, graduation photos, or pets: preserve closer natural facial proportions, likeness, expression, outfits/gown, and pet fur silhouette using clean, graceful ink strokes without harsh aging lines or dark shadow blobs on clean #FFFFFF (keep only simple key scenic landmark contours if part of a travel portrait).',
      '- If the photo shows scenery, landscape, architecture, vehicle, flower, or logo: redraw the complete scenery, mountains, trees, buildings, water, or object as elegant minimalist travel/architectural ink line art on pure #FFFFFF.',
      'Universal laser rules:',
      '- Output ONLY pure solid BLACK (#000000) ink lines on a completely pure solid WHITE (#FFFFFF) background.',
      '- STRICTLY NO grayscale shading, NO soft gradients, NO heavy black shadow blobs, NO cross-hatching, NO border frame, and NO text.',
    ].join('\n'),
  },
  {
    id: 'full-sketch',
    name: 'สเก็ตช์เต็มภาพ (ปรับแสงเงา)',
    badge: 'ครบทั้งภาพ • มีมิติแสงเงา',
    description: 'เก็บองค์ประกอบเต็มทั้งภาพ (คน + ฉากหลัง/วิว) ปรับแสงเงาให้สมดุลเป็นลายเส้นปากกาสำหรับเลเซอร์ไม้',
    defaultPrompt: [
      'Convert the FULL-FRAME reference photo into a balanced, clean, high-contrast black-and-white pen-and-ink woodcut engraving sketch optimized for 1-bit wood laser engraving.',
      'Style & composition rules:',
      '- Keep the COMPLETE full photo composition including BOTH the main subject(s) and the full background scenery/architecture/environment — DO NOT remove or erase the background.',
      '- Rebalance lighting and exposure: lift muddy dark shadows, keep faces and key details bright and readable without crushed black patches, and clarify highlights cleanly.',
      '- Use crisp solid BLACK (#000000) ink outlines combined with clean, deliberate directional pen hatching strokes to express light, depth, foliage, sky, and textures.',
      '- Output ONLY pure solid BLACK (#000000) ink strokes on a pure solid WHITE (#FFFFFF) background — NO smooth gray shading, NO gradients, NO heavy mud/solid black shadow blobs, NO color, NO border box, and NO text.',
    ].join('\n'),
  },
];

export function getStylePreset(styleId: string): StylePreset {
  const normalizedId = styleId === 'chibi-cartoon' ? 'chibi-sticker' : styleId;
  return STYLE_PRESETS.find((s) => s.id === normalizedId) ?? STYLE_PRESETS[0];
}

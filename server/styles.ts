export type StyleId = 'cute-doodle' | 'korean-outline' | 'chibi-sticker' | 'minimal-sketch';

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
    badge: 'ขายดี • ผ่านการเทส',
    description: 'หน้ากลมตาโตน่ารัก ขีดแก้ม ผมดำคม เก็บทรงผม/แว่นตา/สัตว์เลี้ยงครบ ยิงเลเซอร์สวยชัดมาก',
    defaultPrompt: [
      'Redraw the subject (person, couple, or pet) from the reference photo into an adorable minimalist Korean chibi doodle black-and-white line-art illustration like a cute LINE sticker for wooden keychain laser engraving.',
      'Style rules:',
      '- Make faces super cute with soft round chubby cheeks, cute cartoon eyes (no eyelids, no realistic irises), subtle cheek blush dash marks, and a sweet gentle tiny smile without detailed teeth.',
      '- Faithfully preserve key identity traits from the photo: exact hairstyle and bangs, glasses, mustache/beard, clothing collar/pose, and any pets held in arms (also drawn in matching cute chibi doodle style with dot eyes).',
      '- Use clean, uniform bold pure solid BLACK (#000000) ink outlines on a pure flat solid WHITE (#FFFFFF) background.',
      '- Keep generous white margin around the subject cleanly centered.',
      '- STRICTLY NO gray shading, NO gradients, NO cross-hatching, NO halftone dots, NO background scenery, NO border frames, and NO text.',
    ].join('\n'),
  },
  {
    id: 'korean-outline',
    name: 'มินิมอลเกาหลีเส้นขาว',
    badge: 'ผมขาวคลีน • เลเซอร์ไว',
    description: 'สไตล์เกาหลีเส้นขอบล้วน ไม่ถมดำผม ตาจุดจิ๋ว ไร้รูจมูก ยิงเลเซอร์ไวและคลีนบนเนื้อไม้',
    defaultPrompt: [
      'Redraw the subject (person, couple, or pet) from the reference photo in an adorable minimalist Korean doodle black-and-white line-art style with HOLLOW WHITE UNFILLED hair.',
      'Style rules:',
      '- Draw hair as clean hollow white outlines with minimal parted strand details — STRICTLY DO NOT fill hair solid black.',
      '- Draw a soft round chubby chibi face with tiny solid black dot eyes, NO nose and NO nostrils, tiny subtle cheek blush dash marks, and a sweet tiny gentle smile without detailed teeth.',
      '- Faithfully preserve exact haircut silhouette, glasses, accessories, outfit collar, and any pets held in arms in matching clean minimalist outline style.',
      '- Use ONLY clean uniform medium-thick solid BLACK (#000000) ink lines on a pure flat solid WHITE (#FFFFFF) background.',
      '- STRICTLY NO solid black hair fill, NO gray shading, NO cross-hatching, NO background objects, NO frame, and NO text.',
    ].join('\n'),
  },
  {
    id: 'chibi-sticker',
    name: 'สติกเกอร์ไลน์เส้นหนา',
    badge: 'เส้นหนา • ชัดแม้ 3 ซม.',
    description: 'หน้ากลมแก้มป่อง เส้นหนาอวบ เห็นชัดแม้บนพวงกุญแจจิ๋ว 3 ซม.',
    defaultPrompt: [
      'Transform the person, couple, or pet from the reference photo into an adorable kawaii chubby LINE sticker doodle black-and-white line-art illustration optimized for tiny 3cm wooden keychain laser engraving.',
      'Style rules:',
      '- Simplify facial features and details into extra-bold, confident, chunky rounded shapes that remain crisp and legible even at 30mm keychain size.',
      '- Draw super round chubby cheeks, cute bold cartoon eyes, cheerful gentle smile, and simplified outfit contours.',
      '- Faithfully keep recognizable identity traits: hairstyle, bangs, glasses, hat, pose, or pets held in arms.',
      '- Use extra-bold pure solid BLACK (#000000) monoline outlines on a completely pure solid WHITE (#FFFFFF) background.',
      '- STRICTLY NO thin fragile lines, NO gray tones, NO gradients, NO cross-hatching, NO background clutter, NO frame, and NO text.',
    ].join('\n'),
  },
  {
    id: 'minimal-sketch',
    name: 'มินิมอลพอร์ตเทรต',
    badge: 'เรียบหรู • รูปคู่/รับปริญญา',
    description: 'คงสัดส่วนหน้าจริงขึ้นอีกระดับ เหมาะกับรูปคู่ ครอบครัว รับปริญญา สัตว์เลี้ยง และโลโก้',
    defaultPrompt: [
      'Redraw the subject from the reference photo as a clean, minimalist continuous-ink portrait line-art illustration optimized for wood laser engraving.',
      'Style rules:',
      '- Preserve closer natural facial proportions, likeness, expression, graduation gown/accessories, pet fur silhouette, or object contours using clean, deliberate ink strokes without harsh aging lines or scary shadows.',
      '- Simplify busy photographic textures so lines stay crisp and readable when laser-engraved on wood.',
      '- Output ONLY pure solid BLACK (#000000) ink lines on a completely pure solid WHITE (#FFFFFF) background.',
      '- STRICTLY NO grayscale shading, NO soft gradients, NO heavy black shadow blobs, NO cross-hatching, NO background scenery, NO frame, and NO text.',
    ].join('\n'),
  },
];

export function getStylePreset(styleId: string): StylePreset {
  const normalizedId = styleId === 'chibi-cartoon' ? 'chibi-sticker' : styleId;
  return STYLE_PRESETS.find((s) => s.id === normalizedId) ?? STYLE_PRESETS[0];
}

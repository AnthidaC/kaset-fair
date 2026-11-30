import type { NfcLinkItem } from '../types';

export const NTAG213_MAX_BYTES = 137;

export const NFC_LABEL_PRESETS = [
  'IG',
  'LINE',
  'TikTok',
  'Spotify',
  'YouTube',
  'Facebook',
  'ชิ้นที่ 1',
  'ชิ้นที่ 2',
  'ลิงก์อื่นๆ',
] as const;

const URI_PREFIXES = ['https://www.', 'http://www.', 'https://', 'http://', 'tel:', 'mailto:'];

/**
 * Estimates NDEF URI Record byte length for an NTAG213 chip (137 bytes user capacity).
 * Accounts for NDEF header + type + identifier code compression of common URL schemes.
 */
export function estimateNdefUriBytes(url: string): number {
  const trimmed = (url || '').trim();
  if (!trimmed) return 0;

  let rest = trimmed;
  const lower = trimmed.toLowerCase();
  for (const prefix of URI_PREFIXES) {
    if (lower.startsWith(prefix)) {
      rest = trimmed.slice(prefix.length);
      break;
    }
  }
  return 5 + new TextEncoder().encode(rest).length;
}

export function estimateTotalNtag213Bytes(links: NfcLinkItem[]): number {
  let total = 0;
  for (const item of links) {
    if (item?.url?.trim()) {
      total += estimateNdefUriBytes(item.url);
    }
  }
  return total;
}

export function normalizeOrderNfcLinks(order: { nfcLink?: string; nfcLinks?: NfcLinkItem[] }): NfcLinkItem[] {
  if (Array.isArray(order.nfcLinks) && order.nfcLinks.length > 0) {
    return order.nfcLinks
      .filter((item) => item && typeof item.url === 'string' && item.url.trim())
      .map((item) => ({ label: (item.label || '').trim(), url: item.url.trim() }));
  }
  const raw = (order.nfcLink || '').trim();
  if (!raw) return [];
  return [{ label: '', url: raw }];
}

export function formatNfcLinksSummary(links: NfcLinkItem[]): string {
  const cleaned = links
    .filter((l) => l && typeof l.url === 'string' && l.url.trim())
    .map((l) => ({ label: (l.label || '').trim(), url: l.url.trim() }));
  if (cleaned.length === 0) return '';
  if (cleaned.length === 1 && !cleaned[0].label) return cleaned[0].url;
  return cleaned.map((l) => (l.label ? `${l.label}: ${l.url}` : l.url)).join(' | ');
}

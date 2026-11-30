function tlv(tag: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${tag}${len}${value}`;
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Generates an EMVCo-compliant Thai PromptPay QR payload string.
 * Supports 10-digit mobile numbers, 13-digit National ID / Tax ID, and 15-digit e-Wallet IDs.
 */
export function buildPromptPayPayload(promptPayId: string, amount?: number): string | null {
  const digits = String(promptPayId || '').replace(/\D/g, '');
  let targetTag = '';
  let targetValue = '';

  if (digits.length === 10 && digits.startsWith('0')) {
    targetTag = '01';
    targetValue = `0066${digits.slice(1)}`;
  } else if (digits.length === 13) {
    targetTag = '02';
    targetValue = digits;
  } else if (digits.length === 15) {
    targetTag = '03';
    targetValue = digits;
  } else {
    return null;
  }

  const hasAmount = typeof amount === 'number' && Number.isFinite(amount) && amount > 0;
  const merchantInfo = tlv('00', 'A000000677010111') + tlv(targetTag, targetValue);

  const parts = [
    tlv('00', '01'),
    tlv('01', hasAmount ? '12' : '11'),
    tlv('29', merchantInfo),
    tlv('58', 'TH'),
    tlv('53', '764'),
  ];

  if (hasAmount) {
    parts.push(tlv('54', amount!.toFixed(2)));
  }

  const rawWithoutCrc = `${parts.join('')}6304`;
  return `${rawWithoutCrc}${crc16Ccitt(rawWithoutCrc)}`;
}

export function formatPromptPayIdDisplay(promptPayId: string): string {
  const d = String(promptPayId || '').replace(/\D/g, '');
  if (d.length === 10) {
    return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  }
  if (d.length === 13) {
    return `${d.slice(0, 1)}-${d.slice(1, 5)}-${d.slice(5, 10)}-${d.slice(10, 12)}-${d.slice(12)}`;
  }
  return promptPayId.trim();
}

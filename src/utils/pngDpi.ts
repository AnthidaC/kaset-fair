// Injects a PNG pHYs chunk immediately after IHDR so LightBurn & CAD tools open PNGs at exact physical mm size.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export async function addPngDpiMetadata(pngBlob: Blob, dpi: number): Promise<Blob> {
  const src = new Uint8Array(await pngBlob.arrayBuffer());
  // Verify PNG signature and IHDR
  if (src.length < 33 || src[0] !== 0x89 || src[1] !== 0x50 || src[2] !== 0x4e || src[3] !== 0x47) {
    return pngBlob;
  }

  // First chunk after 8-byte signature is IHDR (length 13 + 12 bytes wrapper = 25 bytes, ending at offset 33)
  const insertAt = 33;
  const ppm = Math.round(dpi / 0.0254); // pixels per meter (e.g., 600 DPI = 23622 px/m)

  // pHYs chunk: length(4)=9 + type(4)="pHYs" + data(9) + crc(4) = 21 bytes
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9, false); // data length
  chunk[4] = 0x70; // p
  chunk[5] = 0x48; // H
  chunk[6] = 0x59; // Y
  chunk[7] = 0x73; // s
  view.setUint32(8, ppm, false); // X pixels per unit
  view.setUint32(12, ppm, false); // Y pixels per unit
  chunk[16] = 1; // unit specifier: 1 = meter

  const crc = crc32(chunk.subarray(4, 17));
  view.setUint32(17, crc, false);

  const out = new Uint8Array(src.length + chunk.length);
  out.set(src.subarray(0, insertAt), 0);
  out.set(chunk, insertAt);
  out.set(src.subarray(insertAt), insertAt + chunk.length);

  return new Blob([out], { type: 'image/png' });
}

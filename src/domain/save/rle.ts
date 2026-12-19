import { isKnownBlockId } from '../../config/blocks';
import { base64UrlToBytes, bytesToBase64Url } from './base64';
import { MAX_LEGACY_BOUNDED_VOXELS } from './types';

function pushVarint(out: number[], value: number): void {
  let v = value;
  do {
    let byte = v & 0x7f;
    v = Math.floor(v / 128);
    if (v > 0) byte |= 0x80;
    out.push(byte);
  } while (v > 0);
}

/** Voxel data as base64url(varint run-length + u8 block id runs). */
export function encodeRle(data: Uint8Array): string {
  const bytes: number[] = [];
  let i = 0;
  while (i < data.length) {
    const id = data[i] ?? 0;
    let run = 1;
    while (i + run < data.length && data[i + run] === id) run++;
    pushVarint(bytes, run);
    bytes.push(id);
    i += run;
  }
  return bytesToBase64Url(Uint8Array.from(bytes));
}

/** Null on any corruption: bad base64, truncated/overflowing runs, unknown ids, length mismatch. */
export function decodeRle(text: string, expectedLength?: number): Uint8Array | null {
  const bytes = base64UrlToBytes(text);
  if (!bytes) return null;
  const out: number[] = [];
  let i = 0;
  while (i < bytes.length) {
    let run = 0;
    let shift = 1;
    let byte = 0;
    do {
      if (i >= bytes.length) return null;
      byte = bytes[i++] ?? 0;
      run += (byte & 0x7f) * shift;
      shift *= 128;
      if (shift > 128 ** 5) return null;
    } while (byte & 0x80);
    if (run <= 0 || i >= bytes.length) return null;
    const id = bytes[i++] ?? 0;
    if (!isKnownBlockId(id)) return null;
    if (expectedLength !== undefined && out.length + run > expectedLength) return null;
    // dataRle only ever holds a legacy bounded world; cap expansion there
    // so a crafted run cannot allocate toward the 1024^3 extent.
    if (out.length + run > MAX_LEGACY_BOUNDED_VOXELS) return null;
    for (let k = 0; k < run; k++) out.push(id);
  }
  if (expectedLength !== undefined && out.length !== expectedLength) return null;
  return Uint8Array.from(out);
}

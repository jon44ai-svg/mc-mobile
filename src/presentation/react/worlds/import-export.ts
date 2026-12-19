import type { WorldMeta } from '../../../application/ports';
import { CONFIG } from '../../../config/config';
import {
  MAX_EXPORT_CODE_CHARS,
  MAX_SAVE_CHARS,
  classifySave,
  decodeRle,
  decodeSave,
  encodeSave,
  importCode,
  LEGACY_WORLD_HEIGHT,
  type SaveSnapshot,
} from '../../../domain/save';
import { sanitizeWorldMeta } from './meta';

/** Legacy shell export wrapper. Import-only; new exports are VOXEL1. codes. */
export interface WorldExport {
  readonly kind: 'voxel-sandbox-world';
  readonly version: 1;
  readonly meta: WorldMeta;
  readonly data: string | null;
}

export function encodeWorldExport(meta: WorldMeta, data: string | null): string {
  const payload: WorldExport = { kind: 'voxel-sandbox-world', version: 1, meta, data };
  return JSON.stringify(payload);
}

export function decodeWorldExport(code: string): WorldExport | null {
  try {
    const raw: unknown = JSON.parse(code.trim());
    if (raw === null || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    if (obj['kind'] !== 'voxel-sandbox-world') return null;
    const meta = sanitizeWorldMeta(obj['meta']);
    if (!meta) return null;
    return {
      kind: 'voxel-sandbox-world',
      version: 1,
      meta,
      data: typeof obj['data'] === 'string' ? obj['data'] : null,
    };
  } catch {
    return null;
  }
}

export interface ParsedWorldImport {
  readonly meta: WorldMeta;
  /** Null only for a legacy meta-only export (world never played). */
  readonly snapshot: SaveSnapshot | null;
}

function validateImportMeta(meta: WorldMeta): WorldMeta | null {
  const clean = sanitizeWorldMeta(meta);
  // sanitizeWorldMeta coerces unsupported sizes; a coerced import would not
  // match its voxel data, so reject instead of silently resizing.
  if (!clean || clean.size !== meta.size) return null;
  return clean;
}

function validateImportSnapshot(meta: WorldMeta, snapshot: SaveSnapshot): ParsedWorldImport | null {
  if (snapshot.meta.size !== meta.size) return null;
  const classification = classifySave(encodeSave(snapshot), { size: meta.size, sizeY: CONFIG.world.sizeY });
  if (classification.status === 'migratable' && snapshot.dataRle !== undefined) {
    // Legacy RLE must match the claimed legacy size at height 40;
    // otherwise meta and voxels disagree (reject, do not coerce).
    const legacyVoxels = meta.size * meta.size * LEGACY_WORLD_HEIGHT;
    if (decodeRle(snapshot.dataRle, legacyVoxels) === null) return null;
  }
  return classification.status === 'ok' || classification.status === 'migratable' ? { meta, snapshot } : null;
}

// VOXEL1. / legacy wrapper / raw save JSON. Null on any defect, never partial.
export function parseWorldImport(code: string): ParsedWorldImport | null {
  // Cheap rejects first: never trim/scan a multi-megabyte paste to size it.
  if (code.length > MAX_EXPORT_CODE_CHARS) return null;
  const firstContent = code.search(/\S/);
  const isExportCode = firstContent >= 0 && code.startsWith('VOXEL1.', firstContent);
  if (!isExportCode && code.length > MAX_SAVE_CHARS) return null;
  const trimmed = code.trim();
  if (isExportCode) {
    const snapshot = importCode(trimmed);
    if (!snapshot) return null;
    const meta = validateImportMeta(snapshot.meta);
    return meta ? validateImportSnapshot(meta, snapshot) : null;
  }
  const legacy = decodeWorldExport(trimmed);
  if (legacy) {
    const meta = validateImportMeta(legacy.meta);
    if (!meta) return null;
    if (legacy.data === null) return { meta, snapshot: null };
    const snapshot = decodeSave(legacy.data);
    return snapshot ? validateImportSnapshot(meta, snapshot) : null;
  }
  const snapshot = decodeSave(trimmed);
  if (!snapshot) return null;
  const meta = validateImportMeta(snapshot.meta);
  return meta ? validateImportSnapshot(meta, snapshot) : null;
}

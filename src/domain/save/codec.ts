import { isKnownBlockId } from '../../config/blocks';
import { gameModePolicy } from '../../config/game-mode';
import type { GameMode } from '../contracts';
import type { World } from '../world';
import { base64UrlToBytes, bytesToBase64Url } from './base64';
import { withChecksum } from './checksum';
import { decodeRle, encodeRle } from './rle';
import {
  EXPORT_PREFIX,
  MAX_EXPORT_CODE_CHARS,
  MAX_SAVE_CHARS,
  SAVE_VERSION,
  type SaveSnapshot,
  type SnapshotInput,
} from './types';
import { validateSnapshot } from './validate';

/** Normalise before checksumming so the checksum covers the decoded shape. */
function normalizeSnapshotForChecksum(snapshot: Omit<SaveSnapshot, 'checksum'>): SaveSnapshot {
  const validated = validateSnapshot(snapshot);
  if (!validated) return withChecksum(snapshot);
  const { checksum: _ignored, ...rest } = validated;
  return withChecksum(rest);
}

export function snapshotFromWorld(world: World, input: SnapshotInput): SaveSnapshot {
  return normalizeSnapshotForChecksum({
    version: SAVE_VERSION,
    meta: input.meta,
    player: input.player,
    selectedSlot: input.selectedSlot,
    hotbar: [...input.hotbar],
    inventory: input.inventory.map((s) => (s ? { ...s } : null)),
    health: input.health,
    hunger: input.hunger,
    ...(input.dead !== undefined ? { dead: input.dead } : {}),
    timeOfDay: input.timeOfDay,
    ...(input.settings ? { settings: input.settings } : {}),
    ...(input.objectives !== undefined ? { objectives: input.objectives } : {}),
    ...(input.savedAt !== undefined ? { savedAt: input.savedAt } : {}),
    ...(input.entities !== undefined ? { entities: input.entities } : {}),
    ...(input.armor !== undefined ? { armor: input.armor.map((a) => (a ? { ...a } : null)) } : {}),
    ...(input.bedSpawn !== undefined ? { bedSpawn: input.bedSpawn } : {}),
    ...(input.chunkEdits !== undefined ? { chunkEdits: input.chunkEdits } : {}),
    ...(input.omitDataRle ? {} : { dataRle: encodeRle(world.data) }),
  });
}

/** Apply voxels to a bounded world. False without mutating on failure. */
export function applySaveToWorld(world: World, snapshot: SaveSnapshot): boolean {
  if (snapshot.dataRle !== undefined) {
    const data = decodeRle(snapshot.dataRle, world.data.length);
    return data !== null && world.loadData(data);
  }
  if (snapshot.edits) {
    const edits = snapshot.edits;
    world.transact(() => {
      for (const [index, id] of edits) {
        if (index < 0 || index >= world.data.length || !isKnownBlockId(id)) continue;
        const x = index % world.sx;
        const z = Math.floor(index / world.sx) % world.sz;
        const y = Math.floor(index / (world.sx * world.sz));
        world.set(x, y, z, id);
      }
    });
    return true;
  }
  return false;
}

/** Explicit `dead` wins; legacy saves infer it from health. Creative never dies. */
export function restoredDeadState(snapshot: SaveSnapshot, mode: GameMode): boolean {
  return gameModePolicy(mode).takesDamage && (snapshot.dead ?? snapshot.health <= 0);
}

// Throws over MAX_SAVE_CHARS: never write a save the loader would quarantine.
export function encodeSave(snapshot: SaveSnapshot): string {
  const { checksum: _ignored, ...rest } = snapshot;
  const text = JSON.stringify(normalizeSnapshotForChecksum(rest));
  if (text.length > MAX_SAVE_CHARS) {
    throw new Error(`save is ${text.length} chars, over the ${MAX_SAVE_CHARS} cap; not written`);
  }
  return text;
}

export function decodeSave(text: string): SaveSnapshot | null {
  if (text.length > MAX_SAVE_CHARS) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  return validateSnapshot(parsed);
}

export function exportCode(snapshot: SaveSnapshot): string {
  return EXPORT_PREFIX + bytesToBase64Url(new TextEncoder().encode(encodeSave(snapshot)));
}

export function importCode(code: string): SaveSnapshot | null {
  const clean = code.replace(/\s+/g, '');
  if (clean.length > MAX_EXPORT_CODE_CHARS) return null;
  if (!clean.startsWith(EXPORT_PREFIX)) return null;
  const bytes = base64UrlToBytes(clean.slice(EXPORT_PREFIX.length));
  if (!bytes) return null;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  return decodeSave(text);
}

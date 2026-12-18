import { sanitizeSettings, type Settings, type WorldMeta, type WorldPreset } from '../application/ports';
import { isKnownBlockId } from '../config/blocks';
import { itemDef } from '../config/items';
import type { GameMode, IWorldStore } from './contracts';
import { Inventory, type ItemStack } from './inventory';
import type { World } from './world';

/**
 * Versioned save snapshot + codec. Pure TypeScript: no DOM, no storage.
 * The storage adapter (infrastructure/storage) persists the encoded string;
 * export/import codes are the same payload with a `VOXEL1.` prefix.
 *
 * Encoding choice: full-world RLE snapshot, not seed+edit-diff. RLE
 * (varint run length + u8 block id, base64url) is simple and robust: it
 * survives generator changes, structure stamps and any future simulation
 * without needing a baseline/journal. Cost is size: measured RLE length
 * is ~15 KB for a 48^2 world and ~62 KB for 96x40x96 (368,640 voxels;
 * see tests/save-snapshot.test.ts). Export codes base64 the JSON again,
 * so a 96^2 code is ~85k chars - share those as files, not pastes.
 * That fits IndexedDB/localStorage easily and pastes as a world code,
 * though large worlds are better shared as files. `edits` is still
 * supported on decode/apply for diff-style saves produced elsewhere.
 *
 * Validation policy: corruption (bad JSON, unknown version, bad RLE,
 * unknown block ids, checksum mismatch) decodes to null, never throws.
 * Recoverable fields (health, selected slot, item counts, ...) are clamped
 * or dropped entry-wise so a mostly-good save still loads.
 */

export const SAVE_VERSION = 1;
export const EXPORT_PREFIX = 'VOXEL1.';
/**
 * Hard cap on stored/imported save text. A 96x96 export code is ~85k
 * chars, so 1M is >10x headroom while bounding parse/RLE work from a
 * hostile or accidental paste.
 */
export const MAX_SAVE_CHARS = 1_000_000;
const MAX_EDITS = 96 * 96 * 40; // one edit per voxel of the largest world

export interface SavePlayer {
  readonly pos: { readonly x: number; readonly y: number; readonly z: number };
  readonly yaw: number;
  readonly pitch: number;
}

export interface SaveSnapshot {
  readonly version: 1;
  readonly meta: WorldMeta;
  readonly player: SavePlayer;
  readonly selectedSlot: number;
  /** Item ids per hotbar slot (null = empty). */
  readonly hotbar: readonly (string | null)[];
  readonly inventory: readonly (ItemStack | null)[];
  readonly health: number;
  readonly hunger: number;
  /**
   * Death state at save time. Absent in pre-2026-12-18 saves, where
   * health <= 0 implies it (see restoredDeadState). Persisting it means
   * death -> quit/reload restores the death screen instead of a
   * zero-health-but-alive player.
   */
  readonly dead?: boolean;
  /** Day fraction in [0, 1). */
  readonly timeOfDay: number;
  /** Optional device/world settings captured with the save. */
  readonly settings?: Settings;
  /** Objective tracker state (opaque to the codec, validated by its owner). */
  readonly objectives?: unknown;
  /** Diff-style voxel edits: [flat index, block id]. */
  readonly edits?: readonly (readonly [number, number])[];
  /** Batch 1: block-entity sidecar (validated by BlockEntities.load). */
  readonly entities?: unknown;
  /** Batch 1: equipped armor stacks by slot. */
  readonly armor?: readonly (ItemStack | null)[];
  /** Batch 1: bed spawn point. */
  readonly bedSpawn?: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number };
  /** Batch 1 streaming: chunk edit diffs (validated by ChunkedWorld.loadEdits). */
  readonly chunkEdits?: unknown;
  /** Full-world RLE+base64url voxel data (see module doc). */
  readonly dataRle?: string;
  /** FNV-1a checksum over the payload fields; verified when present. */
  readonly checksum?: string;
  readonly savedAt?: number;
}

/** Everything snapshotFromWorld needs besides the voxels themselves. */
export interface SnapshotInput {
  readonly meta: WorldMeta;
  readonly player: SavePlayer;
  readonly selectedSlot: number;
  readonly hotbar: readonly (string | null)[];
  readonly inventory: readonly (ItemStack | null)[];
  readonly health: number;
  readonly hunger: number;
  readonly dead?: boolean;
  readonly timeOfDay: number;
  readonly settings?: Settings;
  readonly objectives?: unknown;
  readonly savedAt?: number;
  readonly entities?: unknown;
  readonly armor?: readonly (ItemStack | null)[];
  readonly bedSpawn?: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number };
  readonly chunkEdits?: unknown;
  /** Streaming worlds save seed+chunkEdits instead of full RLE. */
  readonly omitDataRle?: boolean;
}

const PRESETS: ReadonlySet<string> = new Set(['normal', 'flat', 'island', 'mountains']);
const MODES: ReadonlySet<string> = new Set(['creative', 'survival']);
const MAX_WORLD_SIZE = 256;

// --- base64url (manual: no btoa/atob dependency, identical everywhere) -----

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_REVERSE: ReadonlyMap<string, number> = new Map(Array.from(B64, (ch, i) => [ch, i]));

export function bytesToBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | (b >> 4)];
    if (i + 1 < bytes.length) out += B64[((b & 15) << 2) | (c >> 6)];
    if (i + 2 < bytes.length) out += B64[c & 63];
  }
  return out;
}

export function base64UrlToBytes(text: string): Uint8Array | null {
  const clean = text.replace(/=+$/, '');
  if (clean.length % 4 === 1) return null;
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const value = B64_REVERSE.get(ch);
    if (value === undefined) return null;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

// --- RLE voxel codec ---------------------------------------------------------

function pushVarint(out: number[], value: number): void {
  let v = value;
  do {
    let byte = v & 0x7f;
    v = Math.floor(v / 128);
    if (v > 0) byte |= 0x80;
    out.push(byte);
  } while (v > 0);
}

/** Encode voxel data as base64url(varint run-length + u8 block id runs). */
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

/**
 * Decode RLE voxel data. Returns null on any corruption: bad base64,
 * truncated/overflowing runs, unknown block ids, or a total length that
 * does not match `expectedLength` (when given).
 */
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
      if (shift > 128 ** 5) return null; // runaway varint
    } while (byte & 0x80);
    if (run <= 0 || i >= bytes.length) return null;
    const id = bytes[i++] ?? 0;
    if (!isKnownBlockId(id)) return null;
    if (expectedLength !== undefined && out.length + run > expectedLength) return null;
    if (out.length + run > MAX_WORLD_SIZE ** 3) return null;
    for (let k = 0; k < run; k++) out.push(id);
  }
  if (expectedLength !== undefined && out.length !== expectedLength) return null;
  return Uint8Array.from(out);
}

// --- snapshot build / apply --------------------------------------------------

function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Checksum over every payload field, settings/objectives/savedAt included
 * (they used to be tamper-invisible). `legacy` reproduces the pre-2026-12-18
 * field list so saves written before the widening still verify; they are
 * re-encoded with the full checksum on next save.
 */
function checksumOf(snapshot: Omit<SaveSnapshot, 'checksum'>, legacy = false): string {
  const fields: unknown[] = [
    snapshot.version,
    snapshot.meta,
    snapshot.player,
    snapshot.selectedSlot,
    snapshot.hotbar,
    snapshot.inventory,
    snapshot.health,
    snapshot.hunger,
    snapshot.timeOfDay,
    snapshot.edits ?? null,
    snapshot.dataRle ?? null,
    // Only appended when present so checksums of saves written before
    // `dead` existed still verify byte-for-byte.
    ...(snapshot.dead !== undefined ? [snapshot.dead] : []),
  ];
  if (!legacy) fields.push(snapshot.settings ?? null, snapshot.objectives ?? null, snapshot.savedAt ?? null);
  if (
    snapshot.entities !== undefined ||
    snapshot.armor !== undefined ||
    snapshot.bedSpawn !== undefined ||
    snapshot.chunkEdits !== undefined
  ) {
    fields.push(
      snapshot.entities ?? null,
      snapshot.armor ?? null,
      snapshot.bedSpawn ?? null,
      snapshot.chunkEdits ?? null,
    );
  }
  let text: string;
  try {
    text = JSON.stringify(fields);
  } catch {
    text = 'unserializable-payload';
  }
  return fnv1a(text);
}

function withChecksum(snapshot: Omit<SaveSnapshot, 'checksum'>): SaveSnapshot {
  return { ...snapshot, checksum: checksumOf(snapshot) };
}

/**
 * Normalise (clamp/pad/drop invalid entries) before checksumming, so the
 * checksum always covers exactly the shape decodeSave will reconstruct.
 */
function normalised(snapshot: Omit<SaveSnapshot, 'checksum'>): SaveSnapshot {
  const validated = validateSnapshot(snapshot);
  if (!validated) return withChecksum(snapshot);
  const { checksum: _ignored, ...rest } = validated;
  return withChecksum(rest);
}

/** Capture a full RLE snapshot of `world` plus player/meta state. */
export function snapshotFromWorld(world: World, input: SnapshotInput): SaveSnapshot {
  return normalised({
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

/**
 * Apply a snapshot's voxels to `world`. With dataRle the world must match
 * the snapshot's dimensions (meta.size x sy x meta.size; sy is taken from
 * the world, so a height mismatch fails the RLE length check). With only
 * edits, they are applied onto the current world (regenerate the baseline
 * from meta.seed/preset first). Returns false without mutating on failure.
 */
export function applySaveToWorld(world: World, snapshot: SaveSnapshot): boolean {
  if (snapshot.dataRle !== undefined) {
    const data = decodeRle(snapshot.dataRle, world.data.length);
    if (!data) return false;
    return world.loadData(data);
  }
  if (snapshot.edits) {
    world.transact(() => {
      for (const [index, id] of snapshot.edits ?? []) {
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

/**
 * Whether loading `snapshot` should restore the death state. Explicit
 * `dead` wins; legacy saves without it infer death from health <= 0.
 * Creative never dies, so a creative save never restores dead.
 */
export function restoredDeadState(snapshot: SaveSnapshot, mode: GameMode): boolean {
  if (mode !== 'survival') return false;
  return snapshot.dead ?? snapshot.health <= 0;
}

// --- encode / decode ---------------------------------------------------------

/** Serialise a snapshot to the stored JSON string (checksum refreshed). */
export function encodeSave(snapshot: SaveSnapshot): string {
  const { checksum: _ignored, ...rest } = snapshot;
  return JSON.stringify(normalised(rest));
}

/** Parse + validate a stored save. Corruption yields null, never a throw. */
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

/** Shareable world code: `VOXEL1.` + base64url(utf8 JSON). */
export function exportCode(snapshot: SaveSnapshot): string {
  const bytes = new TextEncoder().encode(encodeSave(snapshot));
  return EXPORT_PREFIX + bytesToBase64Url(bytes);
}

/** Parse a world code (whitespace-tolerant). Null on any corruption. */
export function importCode(code: string): SaveSnapshot | null {
  const clean = code.replace(/\s+/g, '');
  if (clean.length > MAX_SAVE_CHARS || !clean.startsWith(EXPORT_PREFIX)) return null;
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

// --- classification + quarantine --------------------------------------------

/**
 * Why a present-but-unloadable save cannot be used. Distinguishing these
 * from "absent" is the whole point: absent means "generate fresh", while
 * invalid means "quarantine and ask the user" — never silently overwrite.
 */
export type SaveInvalidReason = 'corrupt' | 'newer-version' | 'size-mismatch' | 'id-mismatch' | 'too-large';

export type SaveClassification =
  | { readonly status: 'absent' }
  | { readonly status: 'ok'; readonly snapshot: SaveSnapshot }
  | { readonly status: 'invalid'; readonly reason: SaveInvalidReason; readonly detail: string };

export interface SaveExpectation {
  readonly id?: string;
  readonly size?: number;
  /** World height for voxel-count checks (CONFIG.world.sizeY = 40). */
  readonly sizeY?: number;
}

/** Classify stored save text against the world it claims to belong to. */
export function classifySave(text: string | null | undefined, expected: SaveExpectation = {}): SaveClassification {
  if (text === null || text === undefined) return { status: 'absent' };
  if (text.length > MAX_SAVE_CHARS) {
    return { status: 'invalid', reason: 'too-large', detail: `save is ${text.length} chars (cap ${MAX_SAVE_CHARS})` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { status: 'invalid', reason: 'corrupt', detail: 'save is not valid JSON' };
  }
  if (isRecord(parsed) && typeof parsed['version'] === 'number' && parsed['version'] > SAVE_VERSION) {
    return {
      status: 'invalid',
      reason: 'newer-version',
      detail: `save version ${parsed['version']} is newer than supported version ${SAVE_VERSION}`,
    };
  }
  const snapshot = decodeSave(text);
  if (!snapshot) return { status: 'invalid', reason: 'corrupt', detail: 'save failed validation/checksum' };
  if (expected.id !== undefined && snapshot.meta.id !== expected.id) {
    return {
      status: 'invalid',
      reason: 'id-mismatch',
      detail: `save belongs to world ${snapshot.meta.id}, not ${expected.id}`,
    };
  }
  if (expected.size !== undefined && snapshot.meta.size !== expected.size) {
    return {
      status: 'invalid',
      reason: 'size-mismatch',
      detail: `save is for a ${snapshot.meta.size}x${snapshot.meta.size} world, not ${expected.size}x${expected.size}`,
    };
  }
  if (expected.sizeY !== undefined) {
    const voxels = snapshot.meta.size * snapshot.meta.size * expected.sizeY;
    if (snapshot.dataRle !== undefined && decodeRle(snapshot.dataRle, voxels) === null) {
      return {
        status: 'invalid',
        reason: 'size-mismatch',
        detail: `voxel data does not match ${snapshot.meta.size}x${expected.sizeY}x${snapshot.meta.size}`,
      };
    }
    if (snapshot.edits?.some(([index]) => index >= voxels)) {
      return { status: 'invalid', reason: 'size-mismatch', detail: 'edit index outside the world' };
    }
  }
  return { status: 'ok', snapshot };
}

/** Store key holding the quarantined copy of a world's unloadable save. */
export function quarantineKey(worldId: string): string {
  return `${worldId}:quarantine`;
}

/**
 * Copy an unloadable save to its quarantine key. The original is left
 * untouched; the quarantine mirrors the latest invalid original so the
 * export/delete/fresh-start choices always act on current bytes.
 */
export async function quarantineSave(store: IWorldStore, worldId: string, raw: string): Promise<void> {
  await store.save(quarantineKey(worldId), raw);
}

export function loadQuarantinedSave(store: IWorldStore, worldId: string): Promise<string | null> {
  return store.load(quarantineKey(worldId));
}

export function deleteQuarantinedSave(store: IWorldStore, worldId: string): Promise<void> {
  return store.remove(quarantineKey(worldId));
}

/**
 * User chose "start fresh": quarantine the unloadable original (if any),
 * then remove only the original so the next save writes a fresh world.
 * The quarantined copy survives until explicitly deleted/exported.
 */
export async function discardSaveForFreshStart(
  store: IWorldStore,
  worldId: string,
  expected: SaveExpectation = {},
): Promise<SaveClassification> {
  const raw = await store.load(worldId);
  const classification = classifySave(raw, { ...expected, id: worldId });
  if (classification.status === 'invalid' && raw !== null) await quarantineSave(store, worldId, raw);
  if (classification.status !== 'absent') await store.remove(worldId);
  return classification;
}

// --- validation --------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function validateMeta(value: unknown): WorldMeta | null {
  if (!isRecord(value)) return null;
  const { id, name, seed, size, preset, mode, createdAt, updatedAt } = value;
  if (typeof id !== 'string' || id.length === 0) return null;
  if (typeof name !== 'string') return null;
  if (finiteNumber(seed) === null) return null;
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0 || size > MAX_WORLD_SIZE) return null;
  if (typeof preset !== 'string' || !PRESETS.has(preset)) return null;
  if (typeof mode !== 'string' || !MODES.has(mode)) return null;
  if (finiteNumber(createdAt) === null || finiteNumber(updatedAt) === null) return null;
  return {
    id,
    name,
    seed: Math.floor(seed as number),
    size,
    preset: preset as WorldPreset,
    mode: mode as GameMode,
    createdAt: createdAt as number,
    updatedAt: updatedAt as number,
  };
}

function validateSnapshot(value: unknown): SaveSnapshot | null {
  if (!isRecord(value)) return null;
  if (value['version'] !== SAVE_VERSION) return null; // unknown/newer version
  const meta = validateMeta(value['meta']);
  if (!meta) return null;

  const playerRaw = value['player'];
  if (!isRecord(playerRaw) || !isRecord(playerRaw['pos'])) return null;
  const px = finiteNumber(playerRaw['pos']['x']);
  const py = finiteNumber(playerRaw['pos']['y']);
  const pz = finiteNumber(playerRaw['pos']['z']);
  const yaw = finiteNumber(playerRaw['yaw']);
  const pitch = finiteNumber(playerRaw['pitch']);
  if (px === null || py === null || pz === null || yaw === null || pitch === null) return null;

  const hotbarRaw = value['hotbar'];
  const hotbar: (string | null)[] = Array.isArray(hotbarRaw)
    ? hotbarRaw.slice(0, 9).map((entry) => (typeof entry === 'string' && itemDef(entry) ? entry : null))
    : [];
  while (hotbar.length < 9) hotbar.push(null);

  const selectedRaw = finiteNumber(value['selectedSlot']) ?? 0;
  const selectedSlot = clamp(Math.floor(selectedRaw), 0, hotbar.length - 1);

  const inventoryRaw = value['inventory'];
  const inventoryLength = Array.isArray(inventoryRaw) && inventoryRaw.length > 0 ? inventoryRaw.length : 36;
  const inventory = Inventory.deserialize(inventoryRaw, Math.min(inventoryLength, 36)).serialize();

  const dead = typeof value['dead'] === 'boolean' ? value['dead'] : undefined;
  // A dead player has no health; normalise so the two never disagree.
  const health = dead === true ? 0 : clamp(finiteNumber(value['health']) ?? 20, 0, 20);
  const hunger = clamp(finiteNumber(value['hunger']) ?? 20, 0, 20);
  const timeRaw = finiteNumber(value['timeOfDay']) ?? 0.32;
  const timeOfDay = ((timeRaw % 1) + 1) % 1;

  let edits: [number, number][] | undefined;
  if (value['edits'] !== undefined) {
    if (!Array.isArray(value['edits']) || value['edits'].length > MAX_EDITS) return null;
    edits = [];
    for (const entry of value['edits']) {
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const [index, id] = entry as [unknown, unknown];
      if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) continue;
      if (typeof id !== 'number' || !isKnownBlockId(id)) continue; // drop unknown ids
      edits.push([index, id]);
    }
  }

  let dataRle: string | undefined;
  if (value['dataRle'] !== undefined) {
    if (typeof value['dataRle'] !== 'string') return null;
    // Validate now (unknown block ids / bad runs = corruption). Length is
    // checked against the target world in applySaveToWorld.
    if (decodeRle(value['dataRle']) === null) return null;
    dataRle = value['dataRle'];
  }
  if (dataRle === undefined && edits === undefined && value['chunkEdits'] === undefined) return null;

  const settings = isRecord(value['settings']) ? sanitizeSettings(value['settings']) : undefined;
  const armor =
    value['armor'] !== undefined
      ? Inventory.deserialize(value['armor'], 4)
          .serialize()
          .map((stack) => (stack && itemDef(stack.itemId)?.armorSlot ? stack : null))
      : undefined;
  let bedSpawn: SaveSnapshot['bedSpawn'];
  if (isRecord(value['bedSpawn'])) {
    const bx = finiteNumber(value['bedSpawn']['x']);
    const by = finiteNumber(value['bedSpawn']['y']);
    const bz = finiteNumber(value['bedSpawn']['z']);
    const byaw = finiteNumber(value['bedSpawn']['yaw']) ?? 0;
    if (bx !== null && by !== null && bz !== null) bedSpawn = { x: bx, y: by, z: bz, yaw: byaw };
  }
  const savedAt = finiteNumber(value['savedAt']) ?? undefined;

  const snapshot: Omit<SaveSnapshot, 'checksum'> = {
    version: SAVE_VERSION,
    meta,
    player: {
      pos: { x: px, y: py, z: pz },
      yaw,
      pitch: clamp(pitch, -1.55, 1.55),
    },
    selectedSlot,
    hotbar,
    inventory: [...inventory],
    health,
    hunger,
    ...(dead !== undefined ? { dead } : {}),
    timeOfDay,
    ...(settings ? { settings } : {}),
    ...(value['objectives'] !== undefined ? { objectives: value['objectives'] } : {}),
    ...(edits ? { edits } : {}),
    ...(dataRle !== undefined ? { dataRle } : {}),
    ...(value['entities'] !== undefined ? { entities: value['entities'] } : {}),
    ...(armor !== undefined ? { armor } : {}),
    ...(bedSpawn !== undefined ? { bedSpawn } : {}),
    ...(value['chunkEdits'] !== undefined ? { chunkEdits: value['chunkEdits'] } : {}),
    ...(savedAt !== undefined ? { savedAt } : {}),
  };

  const checksum = value['checksum'];
  if (checksum !== undefined) {
    if (typeof checksum !== 'string') return null;
    if (checksum !== checksumOf(snapshot) && checksum !== checksumOf(snapshot, true)) return null;
    return { ...snapshot, checksum };
  }
  return snapshot;
}

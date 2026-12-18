import type { SaveSnapshot } from './types';

function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Checksum over every payload field. `legacy` reproduces the pre-2026-12-18
 * field list so older saves still verify and upgrade on re-encode.
 */
export function checksumOf(snapshot: Omit<SaveSnapshot, 'checksum'>, legacy = false): string {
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

export function withChecksum(snapshot: Omit<SaveSnapshot, 'checksum'>): SaveSnapshot {
  return { ...snapshot, checksum: checksumOf(snapshot) };
}

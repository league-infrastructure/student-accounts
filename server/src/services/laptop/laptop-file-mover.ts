/**
 * LaptopFileMover — moves a renamed student's synced files in the roster
 * bucket from `students/<old>/` to `students/<new>/` (SUC-012). Mirrors the
 * retired `league-helper rename` (drive/, journal/, cold/).
 *
 * Copy everything first, delete originals only when every copy succeeded.
 * Idempotent: objects already present at the destination with the same size
 * and ETag are skipped, so a re-run finishes a partial move. `config.json`
 * is never moved; the caller rewrites the new one and locks the old one.
 * No knowledge of users or audit.
 */

import { ROSTER_PREFIX, type RosterClient } from './laptop-roster.client.js';
import { assertValidRosterId } from './roster-ids.js';

export interface MoveResult {
  /** Objects present at the destination after this run that were copied now. */
  copied: number;
  /** Original objects removed. */
  deleted: number;
  /** Objects that could not be copied or deleted. */
  failed: number;
}

const CONFIG_NAME = 'config.json';

export async function moveRosterPrefix(
  roster: RosterClient,
  oldId: string,
  newId: string,
): Promise<MoveResult> {
  assertValidRosterId(oldId);
  assertValidRosterId(newId);
  if (oldId === newId) return { copied: 0, deleted: 0, failed: 0 };

  const oldPrefix = `${ROSTER_PREFIX}${oldId}/`;
  const newPrefix = `${ROSTER_PREFIX}${newId}/`;

  const sources = (await roster.listObjects(oldPrefix)).filter(
    (o) => o.key !== `${oldPrefix}${CONFIG_NAME}`,
  );
  const existing = new Map(
    (await roster.listObjects(newPrefix)).map((o) => [o.key, o] as const),
  );

  let copied = 0;
  let failed = 0;
  const safeToDelete: string[] = [];
  for (const src of sources) {
    const dst = `${newPrefix}${src.key.slice(oldPrefix.length)}`;
    const have = existing.get(dst);
    if (have && have.size === src.size && have.etag === src.etag) {
      safeToDelete.push(src.key);
      continue;
    }
    try {
      await roster.copyObject(src.key, dst);
      copied++;
      safeToDelete.push(src.key);
    } catch {
      failed++;
    }
  }

  // Originals go only after every copy succeeded.
  if (failed > 0) return { copied, deleted: 0, failed };

  let deleted = 0;
  try {
    const notDeleted = await roster.deleteObjects(safeToDelete);
    failed += notDeleted.length;
    deleted = safeToDelete.length - notDeleted.length;
  } catch {
    failed += safeToDelete.length;
  }
  return { copied, deleted, failed };
}

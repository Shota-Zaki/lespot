import { readdirSync, readFileSync } from 'node:fs';
import type { D1Database } from '../../worker/d1';
import { createNodeD1 } from '../../scripts/node-d1';

/** migrations/ をすべて適用した D1 相当のDB（node:sqlite） */
export function createMigratedD1(): D1Database {
  const db = createNodeD1();
  for (const file of readdirSync('migrations').sort())
    db.sqlite.exec(readFileSync(`migrations/${file}`, 'utf8'));
  return db;
}

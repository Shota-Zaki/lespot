/**
 * Register (upsert) the records in data/prepared-spots.json into the live
 * Upstash Redis dataset through the same admin API that /admin.html uses.
 *
 * Usage (run by the operator on their own machine):
 *   LESPOT_ADMIN_TOKEN=... npm run data:register            # dry run, shows the diff only
 *   LESPOT_ADMIN_TOKEN=... npm run data:register -- --apply # backup, then save
 *
 * The admin key is read from the environment only. Never put it in a file,
 * URL, chat, or the repository.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import {
  parseDataset,
  type Dataset,
  type Spot,
} from '../src/lib/validation.js';

type Stored = { revision: number; data: Dataset };

const base = (
  process.env.LESPOT_BASE_URL ?? 'https://lespot-lac.vercel.app'
).replace(/\/$/, '');
const token = process.env.LESPOT_ADMIN_TOKEN;
const apply = process.argv.includes('--apply');
const inputPath =
  process.env.LESPOT_PREPARED_FILE ?? 'data/prepared-spots.json';

function fail(message: string): never {
  console.error(`エラー: ${message}`);
  process.exit(1);
}

async function adminRequest(
  method: 'GET' | 'PUT',
  body?: unknown,
): Promise<Stored> {
  const response = await fetch(`${base}/api/admin/spots`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json', Origin: base } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!response.ok) {
    fail(
      `${method} /api/admin/spots が ${response.status} で失敗しました: ${String(payload.error ?? '')}`,
    );
  }
  return payload as unknown as Stored;
}

function same(a: Spot, b: Spot): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function main() {
  if (!token)
    fail(
      '環境変数 LESPOT_ADMIN_TOKEN を設定してください（値は表示・保存しません）。',
    );

  const prepared = parseDataset(JSON.parse(await readFile(inputPath, 'utf8')));
  const current = await adminRequest('GET');
  console.log(
    `現在のDB: revision ${current.revision}、${current.data.spots.length}件`,
  );

  const byId = new Map(current.data.spots.map((s) => [s.id, s]));
  const added: string[] = [];
  const updated: string[] = [];
  for (const spot of prepared.spots) {
    const existing = byId.get(spot.id);
    if (!existing) added.push(spot.id);
    else if (!same(existing, spot)) updated.push(spot.id);
    byId.set(spot.id, spot);
  }
  // Keep the DB order, then append new records in prepared-file order.
  const nextSpots = [
    ...current.data.spots.map((s) => byId.get(s.id)!),
    ...prepared.spots.filter((s) => added.includes(s.id)),
  ];
  const next = parseDataset({ schemaVersion: 1, spots: nextSpots });

  console.log(`追加 ${added.length}件: ${added.join(', ') || 'なし'}`);
  console.log(`更新 ${updated.length}件: ${updated.join(', ') || 'なし'}`);
  console.log(`保存後: ${next.spots.length}件（削除はしません）`);

  if (!apply) {
    console.log(
      'ドライランです。保存するには --apply を付けて再実行してください。',
    );
    return;
  }
  if (added.length + updated.length === 0) {
    console.log('変更がないため保存しません。');
    return;
  }

  await mkdir('backups', { recursive: true });
  const backupPath = `backups/lespot-db-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  await writeFile(backupPath, JSON.stringify(current, null, 2));
  console.log(`バックアップを保存しました: ${backupPath}`);

  const saved = await adminRequest('PUT', {
    revision: current.revision,
    data: next,
  });
  console.log(
    `保存しました: revision ${saved.revision}、${saved.data.spots.length}件`,
  );

  const publicResponse = await fetch(`${base}/api/spots`, {
    cache: 'no-store',
  });
  const published = (await publicResponse.json()) as Dataset;
  const publicIds = new Set(published.spots.map((s) => s.id));
  const missing = prepared.spots
    .filter((s) => !publicIds.has(s.id))
    .map((s) => s.id);
  if (missing.length) {
    fail(
      `公開APIにまだ出ていないIDがあります（キャッシュの可能性）: ${missing.join(', ')}`,
    );
  }
  console.log(
    `公開API /api/spots で ${published.spots.length}件を確認しました。`,
  );
}

await main();

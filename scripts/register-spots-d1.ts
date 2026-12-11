/**
 * data/spots/ のスポット（1件1ファイル）を、wrangler のログインで本番D1へ登録（追加・更新）する。
 * 管理キー（LESPOT_ADMIN_TOKEN）は使わない。DBにあってファイルに無いスポットは消さない。
 * 書き込みの中身は worker/spotStore.ts の replaceStored と同じ（scripts/spot-register-sql.ts）。
 * 追加の手順は docs/ADDING_SPOTS.md。
 *
 * 使い方（オーナーが、`npx wrangler login` 済みの自分のPCで実行する）:
 *   npm run data:register:d1                    # ドライラン。差分を表示するだけ
 *   npm run data:register:d1 -- --apply         # バックアップを取ってから保存
 *   npm run data:register:d1 -- --local [--apply]  # ローカルのD1（.wrangler/）に向ける
 *   （--local では --persist-to <フォルダ> も wrangler にそのまま渡す。検証用の空のDBに使う）
 *
 * D1の無料枠のため、読み込みと書き込みはそれぞれ1回の `wrangler d1 execute` にまとめる。
 * 保存後の確認で公開API /api/spots を見る。接続先は LESPOT_BASE_URL で変えられる
 * （--local のときは LESPOT_BASE_URL を指定したときだけ確認する）。
 */
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseDataset, type Dataset } from '../src/lib/validation';
import { loadSpotDataset, SPOTS_DIR } from './spot-files';
import {
  buildRegisterSql,
  describeWrite,
  judgeWrite,
  normalizeSpots,
  NOT_YET_CONFIRMED,
  parseWranglerJson,
  planRegistration,
  type StoredSpotRow,
} from './spot-register-sql';

type MetaRow = { revision: number; write_token: string; updated_at: string };
type QueryResult = { results: unknown[]; success?: boolean };
type WranglerRun = {
  ok: boolean;
  results: QueryResult[] | null;
  detail: string;
};

const DATABASE = 'lespot';
const WRANGLER = resolve('node_modules/wrangler/bin/wrangler.js');
/** 公開APIはWorkerの中で最大60秒使い回すので、出ていなければこれだけ待って1回だけ見直す */
const PUBLIC_CACHE_WAIT_MS = 65_000;

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const local = args.includes('--local');
const persistAt = args.indexOf('--persist-to');
const persistTo = persistAt >= 0 ? args[persistAt + 1] : undefined;
const target = local ? '--local' : '--remote';
const targetArgs = persistTo ? [target, '--persist-to', persistTo] : [target];
const spotsDir = process.env.LESPOT_SPOTS_DIR ?? SPOTS_DIR;
const baseUrl = (
  process.env.LESPOT_BASE_URL ?? (local ? '' : 'https://lespot.zakkolab.com')
).replace(/\/$/, '');

function checkArgs(): void {
  if (persistAt >= 0 && (!local || !persistTo || persistTo.startsWith('--')))
    throw new Error(
      '--persist-to <フォルダ> は --local と一緒に、フォルダを付けて指定してください。',
    );
  if (!existsSync(WRANGLER))
    throw new Error(
      'wrangler が見つかりません。リポジトリで npm ci を実行してください。',
    );
}

/**
 * wrangler d1 execute を1回だけ動かす。失敗しても投げずに結果を返す。
 * stdout にはスピナーの表示が混ざることがあるので parseWranglerJson で JSON だけを読む。
 */
function runWrangler(input: string[]): WranglerRun {
  const run = spawnSync(
    process.execPath,
    [WRANGLER, 'd1', 'execute', DATABASE, ...targetArgs, '--json', ...input],
    {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  const stdout = run.stdout ?? '';
  const results = parseWranglerJson(stdout) as QueryResult[] | null;
  const detail =
    [stdout.trim(), (run.stderr ?? '').trim()].filter(Boolean).join('\n') ||
    String(run.error ?? '');
  return { ok: run.status === 0 && results !== null, results, detail };
}

/** 読み込み用。失敗したら投げる */
function execute(input: string[]): QueryResult[] {
  const run = runWrangler(input);
  if (!run.ok || !run.results)
    throw new Error(
      `wrangler d1 execute ${DATABASE} ${target} が失敗しました（ログインは npx wrangler login）。\n${run.detail}`,
    );
  return run.results;
}

function readDatabase(): { meta: MetaRow | null; rows: StoredSpotRow[] } {
  const [meta, spots] = execute([
    '--command',
    'SELECT revision, write_token, updated_at FROM dataset_meta WHERE id = 1; SELECT id, position, data FROM spots ORDER BY position',
  ]);
  if (!meta || !spots)
    throw new Error('D1の読み込み結果の形が想定と違います。');
  return {
    meta: (meta.results[0] as MetaRow | undefined) ?? null,
    rows: spots.results as StoredSpotRow[],
  };
}

function saveBackup(meta: MetaRow | null, rows: StoredSpotRow[]): string {
  mkdirSync('backups', { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const path = `backups/d1-${local ? 'local' : 'remote'}-spots-${stamp}.json`;
  writeFileSync(
    path,
    JSON.stringify(
      { database: DATABASE, target, dataset_meta: meta, spots: rows },
      null,
      2,
    ),
  );
  return path;
}

/**
 * SQLをOSの一時フォルダのファイルに書き、1回の execute で流して、ファイルを消す。
 * 反映したかどうかは wrangler の出力ではなく、後の verifyDatabase で判定する。
 * 本番（--remote --file）は D1 の import で流れ、途中で失敗すれば元の状態に戻る（wrangler の表示）。
 */
function writeDatabase(statements: string[]): WranglerRun {
  const dir = mkdtempSync(join(tmpdir(), 'lespot-register-'));
  try {
    const file = join(dir, 'register.sql');
    writeFileSync(file, `${statements.join('\n')}\n`);
    return runWrangler(['--file', file, '--yes']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeSummary(run: WranglerRun): string {
  const summary = run.results?.[0]?.results[0];
  return summary && typeof summary === 'object' && 'Rows written' in summary
    ? `（${JSON.stringify(summary)}）`
    : '';
}

/** 書いた後の D1 を読み直し、自分の書き込みが入ったかを確かめる */
function verifyDatabase(
  before: MetaRow | null,
  token: string,
  expectedCount: number,
  write: WranglerRun,
): void {
  const wranglerNote = write.ok ? '' : `\nwrangler の出力:\n${write.detail}`;
  let after: MetaRow | null;
  let count: number | undefined;
  try {
    const [meta, total] = execute([
      '--command',
      'SELECT revision, write_token FROM dataset_meta WHERE id = 1; SELECT COUNT(*) AS count FROM spots',
    ]);
    after = (meta?.results[0] as MetaRow | undefined) ?? null;
    count = (total?.results[0] as { count: number } | undefined)?.count;
  } catch (error) {
    throw new Error(
      `${NOT_YET_CONFIRMED}\n確認の読み込みに失敗しました: ${error instanceof Error ? error.message : String(error)}${wranglerNote}`,
      { cause: error },
    );
  }
  const verdict = judgeWrite({
    before,
    after,
    count,
    expectedCount,
    writeOk: write.ok,
    token,
  });
  const { ok, message } = describeWrite(verdict, write.ok);
  if (!ok) throw new Error(`${message}${wranglerNote}`);
  if (verdict.kind === 'applied' && verdict.outputUnread)
    console.warn(`注意: ${wranglerNote.trim()}`);
  console.log(`${message}${writeSummary(write)}`);
}

async function missingInPublicApi(ids: string[]): Promise<string[]> {
  const response = await fetch(`${baseUrl}/api/spots`, { cache: 'no-store' });
  if (!response.ok)
    throw new Error(`公開API /api/spots が ${response.status} を返しました。`);
  const published = (await response.json()) as Dataset;
  const publicIds = new Set(published.spots.map((s) => s.id));
  console.log(`公開API /api/spots: ${published.spots.length}件`);
  return ids.filter((id) => !publicIds.has(id));
}

async function verifyPublicApi(ids: string[]): Promise<void> {
  if (!baseUrl) {
    console.log(
      '公開APIの確認は省きます（--local。確認するなら LESPOT_BASE_URL を指定）。',
    );
    return;
  }
  const done = 'DB への書き込みは済んでいます。再実行は不要です。';
  try {
    let missing = await missingInPublicApi(ids);
    if (missing.length) {
      console.log(
        `公開APIにまだ出ていないIDが${missing.length}件あります。キャッシュが切れるまで待って見直します。`,
      );
      await new Promise((wait) => setTimeout(wait, PUBLIC_CACHE_WAIT_MS));
      missing = await missingInPublicApi(ids);
    }
    if (missing.length)
      throw new Error(`公開APIに出ていないIDがあります: ${missing.join(', ')}`);
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\n${done}`,
      { cause: error },
    );
  }
  console.log(`公開APIで data/spots の${ids.length}件を確認しました。`);
}

async function main() {
  checkArgs();
  const prepared = parseDataset(loadSpotDataset(spotsDir));
  console.log(`${spotsDir}/: ${prepared.spots.length}件`);

  const { meta, rows } = readDatabase();
  console.log(
    `今のD1（${local ? 'ローカル' : '本番'}）: ${meta ? `revision ${meta.revision}` : 'dataset_meta なし（空のDB）'}、${rows.length}件`,
  );

  const plan = planRegistration(rows, prepared.spots, normalizeSpots);

  console.log(
    `追加 ${plan.added.length}件: ${plan.added.join(', ') || 'なし'}`,
  );
  console.log(
    `更新 ${plan.updated.length}件: ${plan.updated.join(', ') || 'なし'}`,
  );
  if (plan.reordered.length)
    console.log(
      `並び順だけ書き直す ${plan.reordered.length}件: ${plan.reordered.join(', ')}`,
    );
  console.log(
    `保存後: ${plan.next.length}件（削除はしません）。書き込む行: スポット${plan.writes.length}行`,
  );

  if (plan.writes.length === 0) {
    console.log('変更がないため保存しません。');
    return;
  }
  if (!apply) {
    console.log(
      'ドライランです。保存するには --apply を付けて再実行してください。',
    );
    return;
  }

  const token = randomUUID();
  const statements = buildRegisterSql(plan.writes, {
    revision: meta ? meta.revision : null,
    token,
    now: new Date().toISOString(),
  });
  console.log(`バックアップを保存しました: ${saveBackup(meta, rows)}`);
  const write = writeDatabase(statements);
  verifyDatabase(meta, token, plan.next.length, write);
  await verifyPublicApi(prepared.spots.map((s) => s.id));
}

main().catch((error: unknown) => {
  console.error(
    `エラー: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
});

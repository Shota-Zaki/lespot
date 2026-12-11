/**
 * data/spots/ を本番D1へ wrangler で登録するときの、差分の計算とSQLの組み立て（純粋関数）。
 * 書き込みの中身は worker/spotStore.ts の replaceStored と同じにする（削除だけはしない）。
 * CLI は scripts/register-spots-d1.ts。テストは tests/register-spots-d1.test.ts。
 */
import { parseDataset, type Spot } from '../src/lib/validation';

/**
 * 保存後の全スポットを、管理APIの保存（replaceStored）と同じ検査・正規化に通す。
 * 旧形式の行（旧カテゴリ名、seatScale など）は normalizeLegacySpot で新形式になる。
 */
export function normalizeSpots(spots: unknown[]): Spot[] {
  return parseDataset({ schemaVersion: 1, spots }).spots;
}

/** D1 の spots テーブルの1行（読むのは id・position・data だけ） */
export type StoredSpotRow = { id: string; position: number; data: string };

/** 書き込む1件。position は保存後の並び順 */
export type SpotWrite = { spot: Spot; position: number };

export type RegisterPlan = {
  /** DBに無く、新しく入れるスポットのID（data/spots の順） */
  added: string[];
  /** DBにあり、内容が変わるスポットのID */
  updated: string[];
  /** 内容は同じで、並び順（position）だけ書き直すスポットのID */
  reordered: string[];
  /** 保存後の全スポット（既存の並び順のまま、新しいものを末尾に足す） */
  next: Spot[];
  /** 実際に書く行。空なら何も書かない */
  writes: SpotWrite[];
};

/** D1 の1つのSQL文の長さの上限（100KB、https://developers.cloudflare.com/d1/platform/limits/） */
export const MAX_STATEMENT_BYTES = 100_000;

/**
 * 今のDBの行と data/spots のスポットから、保存後の並びと書く行を求める。
 * DBにあってファイルに無いスポットは残す（削除しない）。
 * normalize には、保存後の全スポットを管理APIの保存（replaceStored）と同じ検査・正規化に
 * 通す関数を渡す（CLI では parseDataset）。DBにだけ残すスポットも正規化した値で比べ、書く。
 */
export function planRegistration(
  rows: readonly StoredSpotRow[],
  prepared: readonly Spot[],
  normalize: (spots: unknown[]) => Spot[] = (spots) => spots as Spot[],
): RegisterPlan {
  const ordered = [...rows].sort((a, b) => a.position - b.position);
  const stored = new Map(ordered.map((row) => [row.id, row]));
  const preparedById = new Map(prepared.map((spot) => [spot.id, spot]));

  const kept: unknown[] = ordered.map(
    (row) => preparedById.get(row.id) ?? (JSON.parse(row.data) as unknown),
  );
  const newSpots = prepared.filter((spot) => !stored.has(spot.id));
  const next = normalize([...kept, ...newSpots]);

  const added = newSpots.map((spot) => spot.id);
  const updated: string[] = [];
  const reordered: string[] = [];
  const writes: SpotWrite[] = [];
  next.forEach((spot, position) => {
    const before = stored.get(spot.id);
    const data = JSON.stringify(spot);
    if (before && before.position === position && before.data === data) return;
    writes.push({ spot, position });
    if (!before) return;
    if (before.data !== data) updated.push(spot.id);
    else reordered.push(spot.id);
  });
  return { added, updated, reordered, next, writes };
}

/** SQLの文字列リテラル。単一引用符を二重にする。NUL文字は SQLite の文字列を途中で切るので拒否する */
export function sqlString(value: string): string {
  if (value.includes('\u0000'))
    throw new Error('NUL文字を含む値はSQLに書けません');
  return `'${value.replaceAll("'", "''")}'`;
}

/** SQLの数値リテラル。NaN・Infinity は拒否する */
export function sqlNumber(value: number): string {
  if (!Number.isFinite(value))
    throw new Error(`SQLに書けない数値です: ${value}`);
  return String(value);
}

export type WriteOptions = {
  /** 今の dataset_meta.revision。行が無い（空のDB）ときは null */
  revision: number | null;
  /** この書き込みだけの write_token（毎回ちがう値） */
  token: string;
  /** updated_at に入れる時刻（ISO 8601） */
  now: string;
};

/**
 * replaceStored と同じ書き込みを、1つのSQLファイル用の文に組み立てる。
 * 先頭で dataset_meta を revision+1・新しい write_token にし、各 INSERT はその token のときだけ入る。
 * 先頭の文が効かなければ（別の保存が先に入った）、後続は何も書かない。
 */
export function buildRegisterSql(
  writes: readonly SpotWrite[],
  { revision, token, now }: WriteOptions,
): string[] {
  const meta =
    revision === null
      ? `INSERT INTO dataset_meta (id, revision, write_token, updated_at) SELECT 1, 1, ${sqlString(token)}, ${sqlString(now)} WHERE NOT EXISTS (SELECT 1 FROM dataset_meta);`
      : `UPDATE dataset_meta SET revision = ${sqlNumber(revision + 1)}, write_token = ${sqlString(token)}, updated_at = ${sqlString(now)} WHERE id = 1 AND revision = ${sqlNumber(revision)};`;
  const mine = `WHERE (SELECT write_token FROM dataset_meta WHERE id = 1) = ${sqlString(token)}`;
  const inserts = writes.map(({ spot, position }) => {
    const values = [
      sqlString(spot.id),
      sqlNumber(position),
      sqlString(spot.category),
      sqlNumber(spot.lat),
      sqlNumber(spot.lon),
      sqlString(JSON.stringify(spot)),
    ].join(', ');
    const sql = `INSERT INTO spots (id, position, category, lat, lon, data) SELECT ${values} ${mine} ON CONFLICT(id) DO UPDATE SET position = excluded.position, category = excluded.category, lat = excluded.lat, lon = excluded.lon, data = excluded.data;`;
    const bytes = new TextEncoder().encode(sql).length;
    if (bytes > MAX_STATEMENT_BYTES)
      throw new Error(
        `スポット ${spot.id} のSQL文が ${bytes} バイトあり、D1の1文の上限（${MAX_STATEMENT_BYTES} バイト）を超えます。説明などの長さを確かめてください。`,
      );
    return sql;
  });
  return [meta, ...inserts];
}

/**
 * `wrangler d1 execute --json` の stdout から結果の配列を取り出す。
 * --remote --file では、--json でもアップロードのスピナー（"Checking if file needs uploading" など）が
 * 先に stdout へ出る。行頭の "[" から行頭の "]" までを、外側から順に JSON として読む
 * （前後に別の行があっても読める。CRLF も可）。読めなければ null。
 * （WRANGLER_LOG=error にすると、--json の結果そのものが出なくなるので使わない。wrangler 4.171.0 で確認）
 */
export function parseWranglerJson(stdout: string): unknown[] | null {
  const lines = stdout.split(/\r?\n/);
  const opens = lines.flatMap((line, i) => (line.startsWith('[') ? [i] : []));
  const closes = lines.flatMap((line, i) =>
    line.trimEnd().endsWith(']') ? [i] : [],
  );
  for (const open of opens) {
    for (const close of [...closes].reverse()) {
      if (close < open) break;
      try {
        const parsed: unknown = JSON.parse(
          lines.slice(open, close + 1).join('\n'),
        );
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // 次の候補を試す
      }
    }
  }
  return null;
}

/** dataset_meta の1行（判定に使う列だけ）。行が無ければ null */
export type MetaState = { revision: number; write_token: string } | null;

export type WriteCheck = {
  /** 書く前に読んだ dataset_meta */
  before: MetaState;
  /** 書いた後に読み直した dataset_meta */
  after: MetaState;
  /** 書いた後の spots の件数 */
  count: number | undefined;
  /** 保存後に想定する件数 */
  expectedCount: number;
  /** wrangler の書き込みが終了コード0で、出力の JSON も読めたか */
  writeOk: boolean;
  /** この書き込みの write_token */
  token: string;
};

export type WriteVerdict =
  | { kind: 'applied'; revision: number; count: number; outputUnread: boolean }
  | { kind: 'unchanged' }
  | { kind: 'conflict'; revision: number | null }
  | {
      kind: 'mismatch';
      revision: number;
      expectedRevision: number;
      count: number | undefined;
      expectedCount: number;
    };

/**
 * 書いた後の D1 から、今回の書き込みがどうなったかを判定する。
 * - applied：write_token が今回のもの（件数・revision も想定どおり）
 * - unchanged：revision と write_token が書く前のまま（何も書かれていない）
 * - conflict：別の write_token・revision になっている（別の保存が入った）
 * - mismatch：write_token は今回のものだが、revision か件数が想定と違う
 */
export function judgeWrite({
  before,
  after,
  count,
  expectedCount,
  writeOk,
  token,
}: WriteCheck): WriteVerdict {
  const expectedRevision = (before?.revision ?? 0) + 1;
  if (after && after.write_token === token) {
    if (after.revision !== expectedRevision || count !== expectedCount)
      return {
        kind: 'mismatch',
        revision: after.revision,
        expectedRevision,
        count,
        expectedCount,
      };
    return {
      kind: 'applied',
      revision: after.revision,
      count,
      outputUnread: !writeOk,
    };
  }
  const same =
    before === null
      ? after === null
      : after !== null &&
        after.revision === before.revision &&
        after.write_token === before.write_token;
  if (same) return { kind: 'unchanged' };
  return { kind: 'conflict', revision: after?.revision ?? null };
}

/** 反映を確かめられないときの案内（wrangler の出力が読めない、確認の読み込みが失敗した） */
export const NOT_YET_CONFIRMED =
  'まだ反映が確認できません。しばらくしてからドライランで差分を見てください（0なら再実行は不要、残っていれば --apply を再実行してよい）。';

/** 判定を、利用者に出す文と成否にする */
export function describeWrite(
  verdict: WriteVerdict,
  writeOk: boolean,
): { ok: boolean; message: string } {
  switch (verdict.kind) {
    case 'applied':
      return {
        ok: true,
        message: `保存しました: revision ${verdict.revision}、${verdict.count}件${
          verdict.outputUnread
            ? '（wrangler の出力は読めませんでしたが、D1 には反映されています）'
            : ''
        }`,
      };
    case 'unchanged':
      return {
        ok: false,
        message: writeOk
          ? '書き込まれませんでした。D1 は元のままです。再実行してよいです。'
          : NOT_YET_CONFIRMED,
      };
    case 'conflict':
      return {
        ok: false,
        message: `書き込みは反映されていません。書いた後の write_token が別のものになっています（revision ${verdict.revision ?? 'なし'}）。ドライランで確かめてください。`,
      };
    case 'mismatch':
      return {
        ok: false,
        message: `保存後のD1が想定と違います: revision ${verdict.revision}（想定 ${verdict.expectedRevision}）、${verdict.count}件（想定 ${verdict.expectedCount}件）`,
      };
  }
}

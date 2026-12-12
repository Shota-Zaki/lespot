import { z } from 'zod';
import { categorySchema, costSchema } from '../src/lib/validation';
import {
  CONFIRMS_TO_PUBLISH,
  MAX_SUBMISSION_NAME_LENGTH,
  MAX_SUBMISSION_NOTE_LENGTH,
  SUBMISSION_BOUNDS,
  WRONG_REPORTS_TO_HIDE,
  type ListedSubmission,
  type PublicSubmission,
  type SubmissionStatus,
  type SubmissionVote,
} from '../src/lib/submissionRules';
import { storedAuthorName } from '../src/lib/userContentRules';
import type { D1Database, D1PreparedStatement } from './d1';
import { PUBLIC_CACHE_MS } from './http';
import type { SessionUser } from './session';

// 利用者のスポット投稿・確認・報告の D1 読み書き（I-32）。
// 1リクエストあたりの読み書き行数を小さく保つ（docs/CLOUDFLARE.md の無料枠の決まり）。

/** 仮：1時間に投稿できる件数（インスタンス内で数える） */
export const MAX_SUBMISSIONS_PER_HOUR = 5;
/** 仮：1時間に確認・報告できる回数（合わせて数える。インスタンス内で数える） */
export const MAX_SUBMISSION_VOTES_PER_HOUR = 60;
/** 仮：1人が同時に持てる確認待ちの投稿の件数 */
export const MAX_PENDING_PER_USER = 20;
/** 仮：1時間に投稿を試せる回数（上限で断られた分も数える。D1 の読み込みを止めるため） */
export const MAX_SUBMISSION_TRIES_PER_HOUR = 30;
/** 仮：1時間に投稿を取り消せる回数 */
export const MAX_SUBMISSION_DELETES_PER_HOUR = 60;
/** 仮：1時間に確認待ちの一覧を読める回数 */
export const MAX_PENDING_READS_PER_HOUR = 120;
/** 仮：確認待ちの一覧で返す、ほかの人の投稿の件数（古い順） */
export const PENDING_LIST_LIMIT = 50;
/** 仮：確認待ちの一覧で返す、自分の投稿の件数（確認待ち・非公開と、公開中のそれぞれ。新しい順） */
export const OWN_LIST_LIMIT = 50;
/** 仮：公開済みの一覧で返す件数（新しい順） */
export const PUBLISHED_LIST_LIMIT = 500;
/** 仮：管理画面の一覧で返す件数（状態ごと） */
export const ADMIN_LIST_LIMIT = 200;

const trimmed = (max: number, min: number) =>
  z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(min).max(max));

/** 写真・URL・出典などは受け付けない（strict で余分な項目を拒否する） */
export const submissionInputSchema = z
  .object({
    name: trimmed(MAX_SUBMISSION_NAME_LENGTH, 1),
    category: categorySchema,
    lat: z.number().min(SUBMISSION_BOUNDS.minLat).max(SUBMISSION_BOUNDS.maxLat),
    lon: z.number().min(SUBMISSION_BOUNDS.minLon).max(SUBMISSION_BOUNDS.maxLon),
    cost: costSchema.default('unknown'),
    note: trimmed(MAX_SUBMISSION_NOTE_LENGTH, 0).default(''),
  })
  .strict();

export type SubmissionInput = z.infer<typeof submissionInputSchema>;

export interface AdminSubmission extends PublicSubmission {
  status: SubmissionStatus;
  createdAt: string;
  confirms: number;
  wrongs: number;
}

interface Row {
  id: string;
  author_name: string;
  name: string;
  category: PublicSubmission['category'];
  lat: number;
  lon: number;
  cost: PublicSubmission['cost'];
  note: string;
  published_by: 'users' | 'admin' | null;
}

const PUBLIC_COLUMNS =
  'id, author_name, name, category, lat, lon, cost, note, published_by';

function toPublic(row: Row): PublicSubmission {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    lat: row.lat,
    lon: row.lon,
    cost: row.cost,
    note: row.note,
    authorName: row.author_name,
    publishedBy: row.published_by ?? null,
  };
}

// ---- 公開済みの一覧 ----

/**
 * 公開済みの一覧の応答を同じ Worker インスタンス内で60秒だけ使い回し、D1 の読み込み行数を抑える。
 * このファイルの中で状態を変えたときは必ず消す（別インスタンスでは最大60秒古い内容が出る）。
 */
let publishedCache: { body: string; expires: number } | null = null;

export function clearSubmissionsCache(): void {
  publishedCache = null;
}

/** 公開済みの投稿の一覧（JSON の文字列）。利用者のIDは含めない */
export async function publishedSubmissionsBody(
  db: D1Database,
  now = Date.now(),
): Promise<string> {
  if (!publishedCache || publishedCache.expires <= now) {
    const { results } = await db
      .prepare(
        `SELECT ${PUBLIC_COLUMNS} FROM submissions WHERE status = 'published' ORDER BY created_at DESC LIMIT ?`,
      )
      .bind(PUBLISHED_LIST_LIMIT)
      .all<Row>();
    publishedCache = {
      body: JSON.stringify({ submissions: results.map(toPublic) }),
      expires: now + PUBLIC_CACHE_MS,
    };
  }
  return publishedCache.body;
}

// ---- ログイン中の利用者 ----

interface ListedRow extends Row {
  user_id: string;
  status: SubmissionStatus;
  created_at: string;
  confirms: number;
  my_vote: SubmissionVote | null;
}

const LISTED_COLUMNS = `s.id, s.user_id, s.author_name, s.name, s.category, s.lat, s.lon, s.cost, s.note,
              s.published_by, s.status, s.created_at,
              (SELECT COUNT(*) FROM submission_votes v
                WHERE v.submission_id = s.id AND v.kind = 'confirm') AS confirms,
              (SELECT kind FROM submission_votes v
                WHERE v.submission_id = s.id AND v.user_id = ?) AS my_vote`;

/**
 * 「確認待ち」の画面に出す投稿。先に自分の投稿（確認待ち・非公開 → 公開中。それぞれ新しい順）、
 * 次にほかの人の確認待ち（古い順。長く待っている投稿が埋もれないようにする）。
 * 自分の公開中の投稿が多くても、取り消したい確認待ちが埋もれないよう、自分の投稿は2つに分けて読む。
 *
 * 問い合わせは4つ。どれも索引の順に読むだけで並べ替えをせず、LIMIT の件数だけ読む
 * （自分の投稿は状態ごとに submissions_user、ほかの人の確認待ちは submissions_status_created）。
 * 自分の確認待ちと非公開は別々に読み、ここで新しい順に混ぜて OWN_LIST_LIMIT 件にする
 * （状態を IN でまとめると、本人のその状態の行を全部読んで並べ替えるため）。
 * 4つは1回の batch で送り、同じ時点の結果にする（読む間に状態が変わって、同じ投稿が
 * 2回返ることがない。D1 との往復も1回）。票の数の副問い合わせは、返す行のぶんだけ動く。
 */
export async function listForUser(
  db: D1Database,
  userId: string,
): Promise<ListedSubmission[]> {
  const own = (status: SubmissionStatus) =>
    db
      .prepare(
        `SELECT ${LISTED_COLUMNS}
           FROM submissions s
          WHERE s.user_id = ? AND s.status = ?
          ORDER BY s.created_at DESC LIMIT ?`,
      )
      .bind(userId, userId, status, OWN_LIST_LIMIT);
  const [pending = [], hidden = [], shown = [], others = []] = (
    await db.batch([
      own('pending'),
      own('hidden'),
      own('published'),
      db
        .prepare(
          `SELECT ${LISTED_COLUMNS}
           FROM submissions s
          WHERE s.status = 'pending' AND s.user_id <> ?
          ORDER BY s.created_at ASC LIMIT ?`,
        )
        .bind(userId, userId, PENDING_LIST_LIMIT),
    ])
  ).map((result) => result.results as ListedRow[]);
  // created_at は ISO 8601 の文字列なので、文字列の比較で新しい順に並ぶ
  const waiting = [...pending, ...hidden]
    .sort((a, b) =>
      a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0,
    )
    .slice(0, OWN_LIST_LIMIT);
  return [...waiting, ...shown, ...others].map((row) => ({
    ...toPublic(row),
    status: row.status,
    createdAt: row.created_at,
    mine: row.user_id === userId,
    myVote: row.my_vote ?? null,
    confirms: row.confirms,
  }));
}

/** 投稿を確認待ちとして保存する。確認待ちが上限に達していれば null */
export async function createSubmission(
  db: D1Database,
  user: SessionUser,
  input: SubmissionInput,
  now = new Date(),
  id: string = crypto.randomUUID(),
): Promise<ListedSubmission | null> {
  const pending = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM submissions WHERE user_id = ? AND status = 'pending'",
    )
    .bind(user.id)
    .first<{ n: number }>();
  if ((pending?.n ?? 0) >= MAX_PENDING_PER_USER) return null;
  const createdAt = now.toISOString();
  // 口コミと同じ整え方（前後の空白を除き、40文字まで）
  const authorName = storedAuthorName(user.name);
  await db
    .prepare(
      `INSERT INTO submissions (id, user_id, author_name, name, category, lat, lon, cost, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      user.id,
      authorName,
      input.name,
      input.category,
      input.lat,
      input.lon,
      input.cost,
      input.note,
      createdAt,
    )
    .run();
  return {
    id,
    name: input.name,
    category: input.category,
    lat: input.lat,
    lon: input.lon,
    cost: input.cost,
    note: input.note,
    authorName,
    publishedBy: null,
    status: 'pending',
    createdAt,
    mine: true,
    myVote: null,
    confirms: 0,
  };
}

export type VoteResult =
  | { ok: true; status: SubmissionStatus; confirms: number }
  | { ok: false; reason: 'not_found' | 'own' };

/**
 * 確認または「間違っている」の票を入れる。同じ人の2回目は上書きで、数は増えない。
 * 本人の投稿と、非公開の投稿には入れられない。
 *
 * 同時に押されても数え間違えないよう、票を入れる・数える・状態を切り替えるを1つのトランザクションで行う。
 * 切り替えは「数が足りていて、まだ切り替わっていないときだけ」の条件付き UPDATE にしている
 * （SQL の作りで防いでいる。実物の D1 での同時実行は測っていない）。
 */
export async function voteOnSubmission(
  db: D1Database,
  userId: string,
  submissionId: string,
  kind: SubmissionVote,
  now = new Date().toISOString(),
): Promise<VoteResult> {
  const target = await db
    .prepare('SELECT user_id, status FROM submissions WHERE id = ?')
    .bind(submissionId)
    .first<{ user_id: string; status: SubmissionStatus }>();
  if (!target || target.status === 'hidden')
    return { ok: false, reason: 'not_found' };
  if (target.user_id === userId) return { ok: false, reason: 'own' };

  const insertVote = db
    .prepare(
      // 直前に取り消された・非公開になった投稿には入れない（WHERE EXISTS で確かめ直す）
      `INSERT INTO submission_votes (submission_id, user_id, kind, created_at)
       SELECT ?, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM submissions
                      WHERE id = ? AND user_id <> ? AND status <> 'hidden')
       ON CONFLICT (submission_id, user_id)
       DO UPDATE SET kind = excluded.kind, created_at = excluded.created_at`,
    )
    .bind(submissionId, userId, kind, now, submissionId, userId);
  const switchStatus =
    kind === 'confirm'
      ? db
          .prepare(
            `UPDATE submissions
                SET status = 'published', published_by = 'users', published_at = ?
              WHERE id = ? AND status = 'pending'
                AND (SELECT COUNT(*) FROM submission_votes
                      WHERE submission_id = ? AND kind = 'confirm') >= ?`,
          )
          .bind(now, submissionId, submissionId, CONFIRMS_TO_PUBLISH)
      : db
          .prepare(
            `UPDATE submissions SET status = 'hidden'
              WHERE id = ? AND status IN ('pending', 'published')
                AND (SELECT COUNT(*) FROM submission_votes
                      WHERE submission_id = ? AND kind = 'wrong') >= ?`,
          )
          .bind(submissionId, submissionId, WRONG_REPORTS_TO_HIDE);
  const readBack = db
    .prepare(
      `SELECT status,
              (SELECT COUNT(*) FROM submission_votes
                WHERE submission_id = ? AND kind = 'confirm') AS confirms
         FROM submissions WHERE id = ?`,
    )
    .bind(submissionId, submissionId);

  const [inserted, switched, after] = await db.batch([
    insertVote,
    switchStatus,
    readBack,
  ]);
  // 票が入らなかった（直前に取り消された・非公開になった）
  if (inserted?.meta.changes !== 1) return { ok: false, reason: 'not_found' };
  const row = after?.results[0] as
    { status: SubmissionStatus; confirms: number } | undefined;
  if (!row) return { ok: false, reason: 'not_found' };
  // 公開・非公開に切り替わったときは、公開一覧を作り直す
  if (switched?.meta.changes === 1) clearSubmissionsCache();
  return { ok: true, status: row.status, confirms: row.confirms };
}

/** 本人の投稿だけ取り消せる（状態を問わない）。消せたら true */
export async function deleteOwnSubmission(
  db: D1Database,
  userId: string,
  submissionId: string,
): Promise<boolean> {
  const [, deleted] = await db.batch([
    db
      .prepare(
        'DELETE FROM submission_votes WHERE submission_id IN (SELECT id FROM submissions WHERE id = ? AND user_id = ?)',
      )
      .bind(submissionId, userId),
    db
      .prepare('DELETE FROM submissions WHERE id = ? AND user_id = ?')
      .bind(submissionId, userId),
  ]);
  if (deleted?.meta.changes !== 1) return false;
  clearSubmissionsCache();
  return true;
}

// ---- 運営者 ----

interface AdminRow extends Row {
  status: SubmissionStatus;
  created_at: string;
  confirms: number;
  wrongs: number;
}

/**
 * 運営者に見せる投稿と、確認・報告の数。
 * 判断が要るものが必ず見えるよう、非公開（判断待ち）→ 確認待ち → 公開中 の順に、状態ごとに読む。
 * 非公開と確認待ちは古い順（長く待っているものから）、公開中は新しい順。
 * どれも索引（submissions_status_created）の順に LIMIT の件数だけ読む。
 */
export async function listSubmissionsForAdmin(
  db: D1Database,
): Promise<AdminSubmission[]> {
  const read = (status: SubmissionStatus, order: 'ASC' | 'DESC') =>
    db
      .prepare(
        `SELECT s.id, s.author_name, s.name, s.category, s.lat, s.lon, s.cost, s.note,
                s.status, s.published_by, s.created_at,
                (SELECT COUNT(*) FROM submission_votes v
                  WHERE v.submission_id = s.id AND v.kind = 'confirm') AS confirms,
                (SELECT COUNT(*) FROM submission_votes v
                  WHERE v.submission_id = s.id AND v.kind = 'wrong') AS wrongs
           FROM submissions s
          WHERE s.status = ?
          ORDER BY s.created_at ${order} LIMIT ?`,
      )
      .bind(status, ADMIN_LIST_LIMIT)
      .all<AdminRow>();
  const groups = await Promise.all([
    read('hidden', 'ASC'),
    read('pending', 'ASC'),
    read('published', 'DESC'),
  ]);
  return groups
    .flatMap((group) => group.results)
    .map((row) => ({
      ...toPublic(row),
      status: row.status,
      createdAt: row.created_at,
      confirms: row.confirms,
      wrongs: row.wrongs,
    }));
}

/**
 * 運営者が投稿を公開・非公開・削除する。投稿が無ければ false。
 * 公開するときは「間違っている」の報告を消す（残すと、次の報告1件でまた非公開になる）。
 */
export async function moderateSubmission(
  db: D1Database,
  submissionId: string,
  action: 'publish' | 'hide' | 'delete',
  now = new Date().toISOString(),
): Promise<boolean> {
  const row = await db
    .prepare('SELECT status FROM submissions WHERE id = ?')
    .bind(submissionId)
    .first<{ status: SubmissionStatus }>();
  if (!row) return false;
  let statements: D1PreparedStatement[];
  if (action === 'publish')
    statements = [
      db
        .prepare(
          "UPDATE submissions SET status = 'published', published_by = 'admin', published_at = ? WHERE id = ? AND status <> 'published'",
        )
        .bind(now, submissionId),
      db
        .prepare(
          "DELETE FROM submission_votes WHERE submission_id = ? AND kind = 'wrong'",
        )
        .bind(submissionId),
    ];
  else if (action === 'hide')
    statements = [
      db
        .prepare("UPDATE submissions SET status = 'hidden' WHERE id = ?")
        .bind(submissionId),
    ];
  else
    statements = [
      db
        .prepare('DELETE FROM submission_votes WHERE submission_id = ?')
        .bind(submissionId),
      db.prepare('DELETE FROM submissions WHERE id = ?').bind(submissionId),
    ];
  await db.batch(statements);
  clearSubmissionsCache();
  return true;
}

// ---- アカウント削除 ----

/**
 * 本人の投稿・確認・報告と、本人の投稿に付いた票を消す文。
 * アカウント削除（userContent.ts の deleteAccount）が、ほかのテーブルと同じトランザクションで実行する。
 */
export function accountSubmissionDeletes(
  db: D1Database,
  userId: string,
): D1PreparedStatement[] {
  return [
    db
      .prepare(
        'DELETE FROM submission_votes WHERE user_id = ? OR submission_id IN (SELECT id FROM submissions WHERE user_id = ?)',
      )
      .bind(userId, userId),
    db.prepare('DELETE FROM submissions WHERE user_id = ?').bind(userId),
  ];
}

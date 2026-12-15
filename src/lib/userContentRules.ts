// お気に入り・口コミ・投稿者名・確認や通報ができるアカウントの決まり。画面と Worker の両方で使う。
// 定数と純粋な関数だけを置く（zod・React・window を読まない）。
// 件数や文字数は仮置き。変えるときはオーナーに確認する。

/** 1人が保存できるお気に入りの上限 */
export const MAX_FAVORITES = 200;
/** 口コミの文字数の上限 */
export const MAX_REVIEW_LENGTH = 400;
/** 口コミ・投稿に付ける投稿者名の文字数の上限 */
export const MAX_AUTHOR_NAME_LENGTH = 40;
/** アカウントの名前が空のときに、投稿者名として保存する名前 */
export const FALLBACK_AUTHOR_NAME = '利用者';

/** アカウントの名前を投稿者名の形に整える（前後の空白を除き、上限で切る）。空のときは空文字を返す */
export function trimAuthorName(name: string): string {
  return name.trim().slice(0, MAX_AUTHOR_NAME_LENGTH);
}

/** 口コミ・投稿と一緒に保存する投稿者名。整えた結果が空なら「利用者」にする */
export function storedAuthorName(name: string): string {
  return trimAuthorName(name) || FALLBACK_AUTHOR_NAME;
}

/**
 * 仮：投稿の確認・報告と口コミの通報ができるのは、作成からこの時間がたったアカウントだけ
 * （要件書6章、2026-12-12 決定。複数のアカウントでの水増し対策）。投稿・口コミ・お気に入りには使わない
 */
export const MIN_ACCOUNT_AGE_HOURS = 24;
const MIN_ACCOUNT_AGE_MS = MIN_ACCOUNT_AGE_HOURS * 60 * 60 * 1000;

/** 作成から間もないアカウントの確認・報告・通報を断るときの文 */
export const NEW_ACCOUNT_MESSAGE = `確認・報告・通報は、アカウントを作ってから${MIN_ACCOUNT_AGE_HOURS}時間たつとできます。時間をおいてください`;

/** これより小さい数は秒とみなす（ミリ秒なら 1973 年、秒なら 5138 年に当たる境目） */
const SECONDS_BELOW = 1e11;
const NUMERIC = /^\d+(?:\.\d+)?$/;
/** タイムゾーンの付いた ISO 8601 の日時 */
const ISO_WITH_ZONE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
/** SQLite の datetime() の形（タイムゾーンなし。UTC とみなす） */
const SQLITE_DATETIME =
  /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/;

function fromNumber(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  return value < SECONDS_BELOW ? value * 1000 : value;
}

function fromString(value: string): number | null {
  const text = value.trim();
  if (NUMERIC.test(text)) return fromNumber(Number(text));
  const sqlite = SQLITE_DATETIME.exec(text);
  const iso = sqlite ? `${sqlite[1]}T${sqlite[2]}Z` : text;
  if (!sqlite && !ISO_WITH_ZONE.test(text)) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/**
 * アカウントの作成日時（Better Auth の user.createdAt）をミリ秒にする。
 * D1 には ISO 文字列で入り、セッションからは Date（D1 を読んだとき）か文字列（Cookie のキャッシュ）で来る。
 * 念のため秒・ミリ秒の数と SQLite の日時の形も読む。読めなければ null
 */
export function accountCreatedAtMs(value: unknown): number | null {
  if (value instanceof Date) return fromNumber(value.getTime());
  if (typeof value === 'number') return fromNumber(value);
  if (typeof value === 'string') return fromString(value);
  return null;
}

/**
 * 作成から MIN_ACCOUNT_AGE_HOURS 以上たったアカウントか。
 * 作成日時が分からない・今より未来のときは false（確認・報告・通報を受け付けない側に倒す）
 */
export function accountOldEnough(
  createdAtMs: number | null | undefined,
  nowMs: number,
): boolean {
  if (createdAtMs == null || !Number.isFinite(createdAtMs)) return false;
  if (createdAtMs > nowMs) return false;
  return nowMs - createdAtMs >= MIN_ACCOUNT_AGE_MS;
}

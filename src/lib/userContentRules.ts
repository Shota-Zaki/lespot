// お気に入り・口コミ・投稿者名の決まり。画面と Worker の両方で使う。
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

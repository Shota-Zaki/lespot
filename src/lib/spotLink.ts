import { SPOT_ID_PATTERN } from './validation';

/**
 * 個別スポットを共有するURL（I-22）の読み書き。
 * URLに書くのはスポットIDだけ。現在地・地図の中心・検索の起点・絞り込みは書かない。
 * window には触らず、文字列を受け取って文字列を返す。
 */

/** クエリの名前。`/?spot=<スポットID>` */
export const SPOT_PARAM = 'spot';

export type SpotLink =
  /** `spot` が無い */
  | { kind: 'none' }
  /** `spot` はあるが、IDの形ではない（値は持たない。画面に描かせないため） */
  | { kind: 'invalid' }
  /** IDの形に合う。そのスポットがあるかどうかは呼び出し側で確かめる */
  | { kind: 'spot'; id: string };

/** クエリ文字列（`location.search` の形）から `spot` を読む。複数あるときは最初の1つを使う */
export function readSpotParam(search: string): SpotLink {
  const value = new URLSearchParams(search).get(SPOT_PARAM);
  if (value === null) return { kind: 'none' };
  return SPOT_ID_PATTERN.test(value)
    ? { kind: 'spot', id: value }
    : { kind: 'invalid' };
}

function isSpotPair(pair: string): boolean {
  return new URLSearchParams(pair).has(SPOT_PARAM);
}

/**
 * 今のURL（`location.href` の形）の `spot` だけを入れ替える。id が null なら外す。
 * ほかのクエリは文字列のまま残し（並びも書き方も変えない）、ハッシュも変えない。
 * IDの形に合わない id は書かず、外すだけにする。
 */
export function withSpotParam(href: string, id: string | null): string {
  const url = new URL(href);
  const pairs = url.search
    .replace(/^\?/, '')
    .split('&')
    .filter((pair) => pair !== '' && !isSpotPair(pair));
  if (id !== null && SPOT_ID_PATTERN.test(id))
    pairs.push(`${SPOT_PARAM}=${id}`);
  const search = pairs.length > 0 ? `?${pairs.join('&')}` : '';
  return `${url.origin}${url.pathname}${search}${url.hash}`;
}

/**
 * 共有用のURL。origin と `/?spot=<id>` だけで作り、ほかのクエリ・ハッシュ・座標は含めない。
 * IDの形に合わないときは null。
 */
export function buildShareUrl(origin: string, id: string): string | null {
  if (!SPOT_ID_PATTERN.test(id)) return null;
  return `${new URL(origin).origin}/?${SPOT_PARAM}=${id}`;
}

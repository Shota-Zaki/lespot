import type { SpotCategory } from './validation';

// 利用者のスポット投稿（I-32）の決まり。画面と Worker の両方で使う。
// 「仮」と書いた値は、要件書で決まっていないため実装時に置いた値。変えるときはオーナーに確認する。

/** 公開に必要な確認の数（要件書6章の決定：投稿者を除く、異なる3アカウント） */
export const CONFIRMS_TO_PUBLISH = 3;
/** 仮：この数のアカウントから「間違っている」と報告されたら非公開にする */
export const WRONG_REPORTS_TO_HIDE = 3;
/** 仮：スポットの名前の文字数の上限 */
export const MAX_SUBMISSION_NAME_LENGTH = 60;
/** 仮：メモ（目印や行き方）の文字数の上限 */
export const MAX_SUBMISSION_NOTE_LENGTH = 200;

/** 投稿できる場所の範囲。既存のスポットと同じ名古屋周辺（要件書1章の仮定） */
export const SUBMISSION_BOUNDS = {
  minLat: 34.8,
  maxLat: 35.5,
  minLon: 136.5,
  maxLon: 137.3,
} as const;

export function isInSubmissionBounds(point: {
  lat: number;
  lon: number;
}): boolean {
  return (
    point.lat >= SUBMISSION_BOUNDS.minLat &&
    point.lat <= SUBMISSION_BOUNDS.maxLat &&
    point.lon >= SUBMISSION_BOUNDS.minLon &&
    point.lon <= SUBMISSION_BOUNDS.maxLon
  );
}

export type SubmissionCost = 'free' | 'paid' | 'unknown';
export type SubmissionStatus = 'pending' | 'published' | 'hidden';
export type SubmissionVote = 'confirm' | 'wrong';

/** 公開済みの投稿。出典・確認日は持たない（運営者のスポットとは別のもの） */
export interface PublicSubmission {
  id: string;
  name: string;
  category: SpotCategory;
  lat: number;
  lon: number;
  cost: SubmissionCost;
  note: string;
  authorName: string;
  /**
   * 最後に何で公開されたか。users＝利用者3人の確認、admin＝運営者の承認。
   * 一度も公開されていなければ null。公開のあとで非公開になっても、値は残る
   * （いま公開中かどうかは、この値ではなく status で決まる）。
   * どちらの場合も、出典の確認はしていない。
   */
  publishedBy: 'users' | 'admin' | null;
}

/** ログイン中の利用者に見せる投稿（確認待ちと、自分の投稿） */
export interface ListedSubmission extends PublicSubmission {
  status: SubmissionStatus;
  createdAt: string;
  /** 自分の投稿か */
  mine: boolean;
  /** 自分が入れた票（入れていなければ null） */
  myVote: SubmissionVote | null;
  /** 確認の数 */
  confirms: number;
}

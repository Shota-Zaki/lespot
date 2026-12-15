// 管理キーの失敗の数（worker/adminAuth.ts が使う）。インスタンス内のメモリだけで数え、D1 を使わない。
// 利用者ごとの回数制限（worker/limiter.ts）とは別の Map にする。共有すると、多くの送信元から1回ずつ
// 送られたときに limiter.ts の全消去が走り、締め出しも利用者の1時間の上限も消えてしまうため。

/** 覚えておく送信元の数の上限。超えたら、期限切れを消し、それでも多ければ期限の早い順に消す（全消去はしない） */
export const MAX_FAILURE_KEYS = 5000;

/** Map の並び（入れた順）は期限の早い順。期限が変わるときは消してから入れ直して、この並びを保つ */
const failures = new Map<string, { count: number; resetAt: number }>();

function makeRoom(now: number): void {
  for (const [key, entry] of failures)
    if (entry.resetAt <= now) failures.delete(key);
  for (const key of failures.keys()) {
    if (failures.size < MAX_FAILURE_KEYS) break;
    failures.delete(key);
  }
}

/**
 * 比較の前に、失敗を1回分先に数える（同期。並列に届いた要求も、ここで1件ずつ数えられる）。
 * すでに limit 回に達していれば数えずに null。数えたときは、その期間の区切り（リセットの時刻）を返す。
 * 比較が成功したら、返した値を releaseFailure に渡して、この1回分だけを戻す。
 */
export function reserveFailure(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): number | null {
  let entry = failures.get(key);
  if (entry && entry.resetAt <= now) {
    failures.delete(key);
    entry = undefined;
  }
  if (!entry) {
    if (failures.size >= MAX_FAILURE_KEYS) makeRoom(now);
    entry = { count: 0, resetAt: now + windowMs };
    failures.set(key, entry);
  }
  if (entry.count >= limit) return null;
  entry.count += 1;
  return entry.resetAt;
}

/**
 * reserveFailure で先に数えた1回分を戻す。期間が変わっていたら戻さない。
 * 戻して0になったら消す（成功の要求で期間が始まったままにせず、期間をその IP の最初の失敗から数えるため）
 */
export function releaseFailure(key: string, resetAt: number): void {
  const entry = failures.get(key);
  if (!entry || entry.resetAt !== resetAt) return;
  entry.count = Math.max(0, entry.count - 1);
  if (entry.count === 0) failures.delete(key);
}

/** テスト用 */
export function clearAdminAuthFailures(): void {
  failures.clear();
}

/** テスト用：覚えている送信元の数 */
export function adminAuthFailureKeyCount(): number {
  return failures.size;
}

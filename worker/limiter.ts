// 利用者ごとの回数制限。インスタンス内のメモリだけで数え、D1 を読み書きしない。
// Worker は複数のインスタンスで動くことがあるため、厳密な上限ではない。
// 同じ人が短い時間に書き込みを繰り返して、D1 の無料枠を使い切るのを防ぐためのもの。

const MAX_KEYS = 5000;
const windows = new Map<string, { used: number; resetAt: number }>();

/** amount を使えるなら記録して true。期間内の上限を超えるなら false（記録しない） */
export function spend(
  key: string,
  amount: number,
  limit: number,
  windowMs: number,
  now = Date.now(),
): boolean {
  return spendInWindow(key, amount, limit, windowMs, now) !== null;
}

/**
 * spend と同じ。使えたときは、その期間の区切り（リセットされる時刻）を返す。使えなければ null。
 * 返した値を refund に渡すと、同じ期間のうちだけ戻せる。
 */
export function spendInWindow(
  key: string,
  amount: number,
  limit: number,
  windowMs: number,
  now = Date.now(),
): number | null {
  let entry = windows.get(key);
  if (!entry || entry.resetAt <= now) {
    if (windows.size >= MAX_KEYS) {
      for (const [k, v] of windows) if (v.resetAt <= now) windows.delete(k);
      if (windows.size >= MAX_KEYS) windows.clear();
    }
    entry = { used: 0, resetAt: now + windowMs };
    windows.set(key, entry);
  }
  if (entry.used + amount > limit) return null;
  entry.used += amount;
  return entry.resetAt;
}

/** key がいまの期間で limit まで使い切っているか。記録はしない（期間が過ぎていれば false） */
export function exhausted(
  key: string,
  limit: number,
  now = Date.now(),
): boolean {
  const entry = windows.get(key);
  return Boolean(entry && entry.resetAt > now && entry.used >= limit);
}

/**
 * spendInWindow で使った分を戻す（上限などで断り、実際には書き込まなかったとき）。
 * resetAt は spendInWindow が返した値。期間が変わっていたら戻さない
 * （待っている間に次の期間が始まっていると、新しい期間の分を減らしてしまうため）。
 */
export function refund(key: string, amount: number, resetAt: number): void {
  const entry = windows.get(key);
  if (entry && entry.resetAt === resetAt)
    entry.used = Math.max(0, entry.used - amount);
}

export function clearLimits(): void {
  windows.clear();
}

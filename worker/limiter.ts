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
  let entry = windows.get(key);
  if (!entry || entry.resetAt <= now) {
    if (windows.size >= MAX_KEYS) {
      for (const [k, v] of windows) if (v.resetAt <= now) windows.delete(k);
      if (windows.size >= MAX_KEYS) windows.clear();
    }
    entry = { used: 0, resetAt: now + windowMs };
    windows.set(key, entry);
  }
  if (entry.used + amount > limit) return false;
  entry.used += amount;
  return true;
}

/** spend で使った分を戻す（上限などで断り、実際には書き込まなかったとき） */
export function refund(key: string, amount: number, now = Date.now()): void {
  const entry = windows.get(key);
  if (entry && entry.resetAt > now)
    entry.used = Math.max(0, entry.used - amount);
}

export function clearLimits(): void {
  windows.clear();
}

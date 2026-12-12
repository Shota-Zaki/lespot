// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_FAILURE_KEYS,
  adminAuthFailureKeyCount,
  clearAdminAuthFailures,
  releaseFailure,
  reserveFailure,
} from '../worker/adminAuthFailures';
import { clearLimits, spend } from '../worker/limiter';

// E2：管理キーの失敗の数（worker/adminAuthFailures.ts）の単体テスト。

const HOUR = 60 * 60 * 1000;
const T0 = 1_000_000;

beforeEach(() => {
  clearAdminAuthFailures();
  clearLimits();
});

describe('reserveFailure・releaseFailure', () => {
  it('limit 回までは数えて期限を返し、limit 回に達したら null（数えない）', () => {
    for (let i = 0; i < 3; i++)
      expect(reserveFailure('k', 3, HOUR, T0 + i)).toBe(T0 + HOUR);
    expect(reserveFailure('k', 3, HOUR, T0 + 10)).toBeNull();
    expect(reserveFailure('k', 3, HOUR, T0 + 11)).toBeNull();
    // 戻すと1回分だけ空く（null のときに数えていれば空かない）
    releaseFailure('k', T0 + HOUR);
    expect(reserveFailure('k', 3, HOUR, T0 + 12)).toBe(T0 + HOUR);
    expect(reserveFailure('k', 3, HOUR, T0 + 13)).toBeNull();
  });

  it('期限ちょうどで数え直す（期限は最初の失敗から）', () => {
    for (let i = 0; i < 2; i++) reserveFailure('k', 2, HOUR, T0 + i * 1000);
    expect(reserveFailure('k', 2, HOUR, T0 + HOUR - 1)).toBeNull();
    expect(reserveFailure('k', 2, HOUR, T0 + HOUR)).toBe(T0 + 2 * HOUR);
  });

  it('期間が変わった後の releaseFailure は、新しい期間の数を減らさない', () => {
    const old = reserveFailure('k', 1, HOUR, T0)!;
    expect(reserveFailure('k', 1, HOUR, T0 + HOUR)).toBe(T0 + 2 * HOUR);
    releaseFailure('k', old);
    expect(reserveFailure('k', 1, HOUR, T0 + HOUR + 1)).toBeNull();
  });

  it('知らないキーの releaseFailure は何もしない。数は 0 より下がらない', () => {
    releaseFailure('none', T0);
    expect(adminAuthFailureKeyCount()).toBe(0);
    const resetAt = reserveFailure('k', 2, HOUR, T0)!;
    reserveFailure('k', 2, HOUR, T0);
    releaseFailure('k', resetAt);
    expect(adminAuthFailureKeyCount()).toBe(1);
    releaseFailure('k', resetAt);
    releaseFailure('k', resetAt);
    expect(adminAuthFailureKeyCount()).toBe(0);
  });

  it('戻して0になったら消し、期間は次の失敗から始まる（成功の要求で期間を始めない）', () => {
    const first = reserveFailure('k', 2, HOUR, T0)!;
    releaseFailure('k', first);
    expect(adminAuthFailureKeyCount()).toBe(0);
    // 55分後から失敗。期間はここから1時間
    const later = T0 + 55 * 60 * 1000;
    expect(reserveFailure('k', 2, HOUR, later)).toBe(later + HOUR);
    expect(reserveFailure('k', 2, HOUR, later + 1)).toBe(later + HOUR);
    expect(reserveFailure('k', 2, HOUR, later + 2)).toBeNull();
    // 最初の成功から1時間たっても、締め出しは続く
    expect(reserveFailure('k', 2, HOUR, T0 + HOUR + 1)).toBeNull();
    expect(reserveFailure('k', 2, HOUR, later + HOUR)).toBe(later + 2 * HOUR);
  });

  it('失敗が残っているときの戻しでは消さない（期間は最初の失敗のまま）', () => {
    reserveFailure('k', 3, HOUR, T0);
    const resetAt = reserveFailure('k', 3, HOUR, T0 + 1000)!;
    releaseFailure('k', resetAt);
    expect(adminAuthFailureKeyCount()).toBe(1);
    expect(reserveFailure('k', 3, HOUR, T0 + 2000)).toBe(T0 + HOUR);
  });
});

describe('あふれたとき', () => {
  it('上限を超えたら、全消去せず期限の早い順に消す', () => {
    for (let i = 0; i < MAX_FAILURE_KEYS; i++)
      reserveFailure(`k${i}`, 1, HOUR, T0 + i);
    expect(adminAuthFailureKeyCount()).toBe(MAX_FAILURE_KEYS);
    reserveFailure('new', 1, HOUR, T0 + MAX_FAILURE_KEYS);
    expect(adminAuthFailureKeyCount()).toBe(MAX_FAILURE_KEYS);
    // 一番古い k0 だけが消え（数え直しになり）、k1 以降は締め出しのまま
    expect(reserveFailure('k0', 1, HOUR, T0 + MAX_FAILURE_KEYS + 1)).not.toBe(
      null,
    );
    expect(reserveFailure('k2', 1, HOUR, T0 + MAX_FAILURE_KEYS + 2)).toBeNull();
    expect(
      reserveFailure(
        `k${MAX_FAILURE_KEYS - 1}`,
        1,
        HOUR,
        T0 + MAX_FAILURE_KEYS + 3,
      ),
    ).toBeNull();
    expect(
      reserveFailure('new', 1, HOUR, T0 + MAX_FAILURE_KEYS + 4),
    ).toBeNull();
  });

  it('期限切れがあれば、まず期限切れだけを消す', () => {
    for (let i = 0; i < MAX_FAILURE_KEYS; i++)
      reserveFailure(`k${i}`, 1, i < 10 ? 1 : HOUR, T0);
    reserveFailure('new', 1, HOUR, T0 + 5);
    expect(adminAuthFailureKeyCount()).toBe(MAX_FAILURE_KEYS - 10 + 1);
    expect(reserveFailure('k10', 1, HOUR, T0 + 6)).toBeNull();
  });

  it('管理の失敗のキーが大量にあっても、利用者ごとの回数制限（limiter.ts）は消えない', () => {
    for (let i = 0; i < 3; i++) expect(spend('user:u1', 1, 3, HOUR)).toBe(true);
    expect(spend('user:u1', 1, 3, HOUR)).toBe(false);
    for (let i = 0; i < MAX_FAILURE_KEYS * 2; i++)
      reserveFailure(`admin-auth-failures:${i}`, 10, HOUR);
    expect(spend('user:u1', 1, 3, HOUR)).toBe(false);
  });
});

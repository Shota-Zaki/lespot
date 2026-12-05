import { useEffect, useRef, useState } from 'react';
import { changeFavorites, fetchFavorites } from '../lib/userApi';

// お気に入り（保存済みの場所）。
// ログインしていない間は端末内（localStorage）に保存する。
// ログインするとアカウントに保存し、端末内の分はアカウントへ引き継いでから消す。

const STORAGE_KEY = 'lespot.favorites.v1';
const SPOT_ID = /^[a-z0-9-]{1,64}$/;
const MAX_LOCAL = 200;

export function loadLocalFavorites(): string[] {
  try {
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) ?? '[]',
    );
    if (!Array.isArray(parsed)) return [];
    const ids = parsed.filter(
      (id): id is string => typeof id === 'string' && SPOT_ID.test(id),
    );
    return [...new Set(ids)].slice(0, MAX_LOCAL);
  } catch {
    return [];
  }
}

function saveLocalFavorites(ids: string[]): void {
  try {
    if (ids.length === 0) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // 保存できない端末（プライベートブラウズなど）では、開いている間だけ覚える
  }
}

export interface Favorites {
  ids: string[];
  has: (spotId: string) => boolean;
  /** 保存・保存解除を切り替える。失敗したら元に戻し、理由を返す */
  toggle: (spotId: string) => Promise<string | null>;
}

export function useFavorites(signedIn: boolean): Favorites {
  const [ids, setIds] = useState<string[]>(() => loadLocalFavorites());
  const idsRef = useRef(ids);
  /** アカウントの一覧を読み込めたら true。それまでは端末内の一覧として扱う */
  const syncedRef = useRef(false);
  /** アカウントの一覧を読み込んでいる間の処理。終わるまで保存の操作を待たせる */
  const syncing = useRef<Promise<void> | null>(null);
  useEffect(() => {
    idsRef.current = ids;
  }, [ids]);

  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    syncing.current = (async () => {
      try {
        const local = loadLocalFavorites();
        const server = await fetchFavorites();
        // 端末内の分は、アカウントの上限に収まる数だけ引き継ぐ（収まらない分は引き継がない）
        const missing = local
          .filter((id) => !server.includes(id))
          .slice(0, Math.max(0, MAX_LOCAL - server.length));
        const merged =
          missing.length > 0 ? await changeFavorites({ add: missing }) : server;
        if (cancelled) return;
        saveLocalFavorites([]);
        idsRef.current = merged;
        syncedRef.current = true;
        setIds(merged);
      } catch {
        // アカウントの一覧を読めないときは、端末内の一覧のまま使う
      }
    })();
    return () => {
      cancelled = true;
      syncing.current = null;
      // ログアウト・アカウント削除のあとは端末内の一覧に戻す
      syncedRef.current = false;
      setIds(loadLocalFavorites());
    };
  }, [signedIn]);

  async function toggle(spotId: string): Promise<string | null> {
    // ログイン直後の読み込み中に押された分は、読み込みが終わってからアカウントへ反映する。
    // 待たずに端末内へ書くと、読み込みの完了時に上書きされて消える。
    if (signedIn && !syncedRef.current && syncing.current)
      await syncing.current;
    const before = idsRef.current;
    const saved = before.includes(spotId);
    const next = saved
      ? before.filter((id) => id !== spotId)
      : [...before, spotId];
    if (!saved && next.length > MAX_LOCAL)
      return '保存できる件数の上限に達しています';
    setIds(next);
    if (!(signedIn && syncedRef.current)) {
      saveLocalFavorites(next);
      return null;
    }
    try {
      setIds(
        await changeFavorites(saved ? { remove: [spotId] } : { add: [spotId] }),
      );
      return null;
    } catch (error) {
      setIds(before);
      return error instanceof Error ? error.message : '保存できませんでした';
    }
  }

  return { ids, has: (spotId) => ids.includes(spotId), toggle };
}

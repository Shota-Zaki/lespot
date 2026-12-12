import { useCallback, useEffect, useRef, useState } from 'react';
import {
  hasSignInHint,
  loadAuthState,
  type AuthState,
} from '../lib/authClient';

/**
 * 確かめている間の表示。
 * keepSignedIn：ログイン中ならそのまま（お気に入りが端末内の分に戻らないように）、それ以外は loading。
 * loading：いったん loading にする（ログアウト・アカウント削除の後など）。
 */
export type AuthCheckMode = 'keepSignedIn' | 'loading';

export interface AuthControls {
  /** ログイン状態。null は「まだ確かめていない」 */
  auth: AuthState | null;
  /** ログイン状態を確かめ直す */
  checkAuth: (mode: AuthCheckMode) => void;
}

/**
 * ログイン状態と、それを確かめ直す関数。
 * ログインしたことがある端末だけ起動時に確かめる（それ以外は呼び出し元が checkAuth を呼んだときに確かめる）。
 * 最後に出した確認の応答だけを反映し、それより前に出した確認の応答と、アンマウントした後の応答は捨てる。
 */
export function useAuth(): AuthControls {
  const [auth, setAuth] = useState<AuthState | null>(null);
  /** 最後に出した確認の番号。応答はこの番号と同じときだけ反映する */
  const latestRequest = useRef(0);

  const request = useCallback(() => {
    latestRequest.current += 1;
    const id = latestRequest.current;
    void loadAuthState().then((state) => {
      if (latestRequest.current === id) setAuth(state);
    });
  }, []);

  useEffect(() => {
    if (hasSignInHint()) request();
    return () => {
      // 出ている確認の応答をすべて捨てる
      latestRequest.current += 1;
    };
  }, [request]);

  const checkAuth = useCallback(
    (mode: AuthCheckMode) => {
      setAuth((current) =>
        mode === 'keepSignedIn' && current?.status === 'signedIn'
          ? current
          : { status: 'loading' },
      );
      request();
    },
    [request],
  );

  return { auth, checkAuth };
}

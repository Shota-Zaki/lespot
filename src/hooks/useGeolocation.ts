import { useCallback, useEffect, useRef, useState } from 'react';
import { coordinatesSchema, type Coordinates } from '../lib/validation';

export interface LocatedPoint extends Coordinates {
  accuracy: number;
}

export interface LocateCallbackMeta {
  shouldFocusCamera: boolean;
}

export interface LocateOptions {
  silentIfUnsupported?: boolean;
}

const HIGH_ACCURACY_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 8000,
  maximumAge: 15000,
};

const LOW_ACCURACY_FALLBACK_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 10000,
  maximumAge: 60000,
};

export function useGeolocation(
  onLocated: (point: LocatedPoint, meta: LocateCallbackMeta) => void,
) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const requestId = useRef(0);
  const watchId = useRef<number | null>(null);
  const toastTimer = useRef<number | null>(null);
  const statusTimer = useRef<number | null>(null);
  const onLocatedRef = useRef(onLocated);

  useEffect(() => {
    onLocatedRef.current = onLocated;
  }, [onLocated]);

  const clearWatch = useCallback((): void => {
    if (
      watchId.current !== null &&
      typeof navigator !== 'undefined' &&
      navigator.geolocation &&
      typeof navigator.geolocation.clearWatch === 'function'
    ) {
      navigator.geolocation.clearWatch(watchId.current);
    }
    watchId.current = null;
  }, []);

  const clearToastTimer = useCallback((): void => {
    if (toastTimer.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(toastTimer.current);
      toastTimer.current = null;
    }
  }, []);

  const clearStatusTimer = useCallback((): void => {
    if (statusTimer.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(statusTimer.current);
      statusTimer.current = null;
    }
  }, []);

  const showTransientToast = useCallback(
    (text: string): void => {
      clearToastTimer();
      setToastMessage(text);
      if (typeof window !== 'undefined') {
        toastTimer.current = window.setTimeout(() => {
          setToastMessage(null);
          toastTimer.current = null;
        }, 4000);
      }
    },
    [clearToastTimer],
  );

  useEffect(
    () => () => {
      requestId.current++;
      clearWatch();
      clearToastTimer();
      clearStatusTimer();
    },
    [clearWatch, clearToastTimer, clearStatusTimer],
  );

  const cancel = useCallback((): void => {
    requestId.current++;
    clearWatch();
    clearToastTimer();
    clearStatusTimer();
    setPending(false);
    setMessage('');
    setToastMessage(null);
  }, [clearWatch, clearToastTimer, clearStatusTimer]);

  const startRealtimeWatch = useCallback(
    (id: number): void => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.geolocation ||
        typeof navigator.geolocation.watchPosition !== 'function'
      ) {
        return;
      }
      clearWatch();
      watchId.current = navigator.geolocation.watchPosition(
        (pos) => {
          if (id !== requestId.current) return;
          const parsed = coordinatesSchema.safeParse({
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
          });
          if (!parsed.success) return;
          const accuracy =
            typeof pos.coords.accuracy === 'number' &&
            Number.isFinite(pos.coords.accuracy) &&
            pos.coords.accuracy > 0
              ? pos.coords.accuracy
              : 30;
          // 位置情報の継続更新時はカメラを強制移動せず、マーカー座標と誤差半径のみ更新
          onLocatedRef.current(
            { ...parsed.data, accuracy },
            { shouldFocusCamera: false },
          );
        },
        () => {
          // watchPositionの一時エラーは無視し、直前の現在地を維持
        },
        LOW_ACCURACY_FALLBACK_OPTIONS,
      );
    },
    [clearWatch],
  );

  const handleSuccess = useCallback(
    (id: number, pos: GeolocationPosition): void => {
      if (id !== requestId.current) return;
      setPending(false);
      clearStatusTimer();
      const result = coordinatesSchema.safeParse({
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
      });
      if (!result.success) {
        const msg =
          '現在地を取得できなかったため栄周辺を表示しています。地域を選んで探せます。';
        setMessage(msg);
        showTransientToast(msg);
        return;
      }
      const accuracy =
        typeof pos.coords.accuracy === 'number' &&
        Number.isFinite(pos.coords.accuracy) &&
        pos.coords.accuracy > 0
          ? pos.coords.accuracy
          : 30;
      onLocatedRef.current(
        { ...result.data, accuracy },
        { shouldFocusCamera: true },
      );
      setMessage('現在地を中心に表示しました。');
      if (typeof window !== 'undefined') {
        statusTimer.current = window.setTimeout(() => {
          setMessage('');
          statusTimer.current = null;
        }, 3500);
      }
      startRealtimeWatch(id);
    },
    [clearStatusTimer, showTransientToast, startRealtimeWatch],
  );

  const handleFinalError = useCallback(
    (id: number, error: GeolocationPositionError | { code: number }): void => {
      if (id !== requestId.current) return;
      setPending(false);
      clearStatusTimer();
      const deniedMsg =
        '位置情報が許可されていません（オフのため栄周辺を表示しています。ブラウザ設定から許可すると現在地から探せます）';
      const unavailableMsg =
        '現在地を取得できませんでした（栄周辺を表示しています。もう一度お試しいただくか地域を選択してください）';
      const nextMsg = error.code === 1 ? deniedMsg : unavailableMsg;
      setMessage(nextMsg);
      showTransientToast(nextMsg);
    },
    [clearStatusTimer, showTransientToast],
  );

  const locate = useCallback(
    (options?: LocateOptions): void => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        if (options?.silentIfUnsupported) return;
        const msg =
          'この環境は位置情報に対応していないため栄周辺を表示しています。';
        setMessage(msg);
        showTransientToast(msg);
        return;
      }
      const id = ++requestId.current;
      clearStatusTimer();
      setPending(true);
      setMessage('現在地を確認しています…');

      // 1. まず高精度（GPS優先）で取得を試行
      navigator.geolocation.getCurrentPosition(
        (pos) => handleSuccess(id, pos),
        (err) => {
          if (id !== requestId.current) return;
          // 2. TIMEOUT (code 3) または POSITION_UNAVAILABLE (code 2) の場合、低精度（Wi-Fi/IP）へ自動フォールバック
          if (err.code === 2 || err.code === 3) {
            navigator.geolocation.getCurrentPosition(
              (fallbackPos) => handleSuccess(id, fallbackPos),
              (fallbackErr) => handleFinalError(id, fallbackErr),
              LOW_ACCURACY_FALLBACK_OPTIONS,
            );
            return;
          }
          handleFinalError(id, err);
        },
        HIGH_ACCURACY_OPTIONS,
      );
    },
    [clearStatusTimer, handleFinalError, handleSuccess, showTransientToast],
  );

  const dismissToast = useCallback(() => setToastMessage(null), []);

  return {
    pending,
    message,
    toastMessage,
    dismissToast,
    locate,
    cancel,
  };
}

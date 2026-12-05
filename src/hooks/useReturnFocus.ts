import { useCallback, useState } from 'react';

/**
 * 2段階の確認で「やめる」を押した後、確認を開いた元のボタンへフォーカスを戻す。
 * 「やめる」を押すとそのボタンが消え、フォーカスが行き場を失うため。
 *
 * setReturnFocusTo(key) で戻り先を決め、ボタンには ref={returnFocusRef(key)} を渡す。
 * フォーカスを戻したら戻り先を忘れるので、後で描き直し・読み込み直しでボタンが
 * 作り直されても、フォーカスを奪わない。
 */
export function useReturnFocus(): {
  setReturnFocusTo: (key: string | null) => void;
  returnFocusRef: (
    key: string,
  ) => ((element: HTMLElement | null) => void) | undefined;
} {
  const [target, setTarget] = useState<string | null>(null);
  const focusAndForget = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    element.focus();
    setTarget(null);
  }, []);
  return {
    setReturnFocusTo: setTarget,
    returnFocusRef: (key) => (target === key ? focusAndForget : undefined),
  };
}

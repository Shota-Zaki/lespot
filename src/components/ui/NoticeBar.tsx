import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import styles from './NoticeBar.module.css';

/** 自動で消える知らせを出しておく長さ */
export const NOTICE_AUTO_DISMISS_MS = 8000;

export interface Notice {
  /** 出すたびに変わる番号。同じ文をもう一度出したときも、長さを数え直すために使う */
  id: number;
  text: string;
  /** 読み逃しても困らない知らせだけ true。false は「通知を閉じる」を押すまで残る */
  autoDismiss: boolean;
}

/** まだ画面にあり、フォーカスを受けられそうか */
function canFocus(element: HTMLElement): boolean {
  return (
    element.isConnected &&
    !element.matches(':disabled') &&
    !element.closest('[inert]')
  );
}

/**
 * 画面の知らせ（トースト）。出す知らせは呼び出し側が決め、ここは次を受け持つ。
 *
 * - 表示：role="status" の中に、文と「通知を閉じる」。知らせが無いときは何も描かない。
 * - 自動で消える知らせは 8 秒で onDismiss を呼ぶ。ポインターが載っている間と、
 *   中にフォーカスがある間は数えず、外れてから 8 秒を数え直す。
 * - 中にフォーカスがある状態で知らせが無くなったら、入る直前にフォーカスがあった要素へ戻す。
 *   それが無い・押せないときは fallbackFocus が返す要素へ移す（body に落とさない）。
 * - 置き場所（CSS）。lift は、スマホ幅でパネルの上に置くときの、画面の下端からの px。
 *   null のときと PC の幅では、既定の位置。
 *
 * 状態はメモリだけに持つ（URL・ログ・ストレージに書かない）。
 */
export function NoticeBar({
  notice,
  onDismiss,
  fallbackFocus,
  lift,
}: {
  notice: Notice | null;
  onDismiss: () => void;
  fallbackFocus: () => HTMLElement | null;
  lift: number | null;
}) {
  /** 知らせの中にフォーカスがあるか。要素が消えるときは blur が届かないので、true のまま残る */
  const focusInside = useRef(false);
  /** 知らせに入る直前にフォーカスがあった要素 */
  const returnTarget = useRef<HTMLElement | null>(null);
  const shown = notice !== null;

  useLayoutEffect(() => {
    if (shown || !focusInside.current) return;
    focusInside.current = false;
    const previous = returnTarget.current;
    returnTarget.current = null;
    // 消えた要素にあったフォーカスは body に落ちている。ほかへ移っていれば動かさない
    const active = document.activeElement;
    if (active && active !== document.body) return;
    if (previous && canFocus(previous)) {
      previous.focus({ preventScroll: true });
      if (document.activeElement === previous) return;
    }
    fallbackFocus()?.focus({ preventScroll: true });
  }, [shown, fallbackFocus]);

  if (!notice) return null;
  return (
    <ShownNotice
      notice={notice}
      onDismiss={onDismiss}
      lift={lift}
      onFocusEnter={(from) => {
        // ほかのタブやアプリから戻ったときにも focus が届く。もう中にいるなら、戻り先を覚え直さない
        if (focusInside.current) return;
        focusInside.current = true;
        returnTarget.current = from;
      }}
      onFocusLeave={() => {
        focusInside.current = false;
        returnTarget.current = null;
      }}
    />
  );
}

/** 出ている間だけ描く部分。ポインターとフォーカスの状態は、知らせが無くなると一緒に捨てる */
function ShownNotice({
  notice,
  onDismiss,
  lift,
  onFocusEnter,
  onFocusLeave,
}: {
  notice: Notice;
  onDismiss: () => void;
  lift: number | null;
  onFocusEnter: (from: HTMLElement | null) => void;
  onFocusLeave: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const { id, autoDismiss } = notice;
  useEffect(() => {
    if (!autoDismiss || hovered || focused) return;
    let live = true;
    const timer = window.setTimeout(() => {
      // 止めた後（別の知らせに置き換わった後など）に動いても、何も消さない
      if (live) onDismissRef.current();
    }, NOTICE_AUTO_DISMISS_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [id, autoDismiss, hovered, focused]);

  return (
    <div
      className={`${styles.bar} ${lift !== null ? styles.lifted : ''}`}
      style={
        lift !== null
          ? ({ '--notice-lift': `${lift}px` } as CSSProperties)
          : undefined
      }
      role="status"
      aria-live="polite"
      data-notice-bar=""
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={(event) => {
        setFocused(true);
        const from = event.relatedTarget;
        // 知らせの中での移動では、戻り先を覚え直さない
        if (from instanceof Node && event.currentTarget.contains(from)) return;
        onFocusEnter(from instanceof HTMLElement ? from : null);
      }}
      onBlur={(event) => {
        const to = event.relatedTarget;
        if (to instanceof Node && event.currentTarget.contains(to)) return;
        // ほかのタブやアプリへ移っただけのときは、フォーカスは中に残っている
        if (event.currentTarget.contains(document.activeElement)) return;
        setFocused(false);
        onFocusLeave();
      }}
    >
      <span>{notice.text}</span>
      <button
        type="button"
        className={styles.close}
        aria-label="通知を閉じる"
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  );
}

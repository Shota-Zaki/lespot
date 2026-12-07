import { useEffect, useRef, type RefObject } from 'react';

/**
 * 押されたのが Escape だけか。IME で変換中の Escape（変換の取り消し）と、
 * 修飾キー（Shift・Ctrl・Alt・Meta）付きの Escape は除く。
 * KeyboardEvent でも React の KeyboardEvent でも使える。
 */
export function isPlainEscape(event: {
  key: string;
  keyCode?: number;
  nativeEvent?: { isComposing?: boolean };
  isComposing?: boolean;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
}): boolean {
  if (event.key !== 'Escape') return false;
  if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey)
    return false;
  const composing = event.isComposing ?? event.nativeEvent?.isComposing;
  return !composing && event.keyCode !== 229;
}

const TABBABLE = [
  'a[href]',
  'area[href]',
  'button',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'summary',
  '[tabindex]',
].join(',');

/**
 * 画面に出ているか（display: none・visibility: hidden・hidden 属性・閉じた details の中は除く）。
 * 閉じた details でも、その details の見出し（summary）は出ている。
 */
function isShown(element: Element, root: Element): boolean {
  let child: Element | null = null;
  for (
    let node: Element | null = element;
    node && node !== root.parentElement;
    child = node, node = node.parentElement
  ) {
    if (node.hasAttribute('hidden')) return false;
    const style = getComputedStyle(node);
    if (style.display === 'none') return false;
    if (node === element && style.visibility === 'hidden') return false;
    if (
      node !== element &&
      node instanceof HTMLDetailsElement &&
      !node.open &&
      child !== node.querySelector(':scope > summary')
    )
      return false;
  }
  return true;
}

/**
 * Tab で移れる要素を、文書の順に数え直す。
 * 除くもの：押せない要素（disabled な fieldset の中を含む）、非表示、閉じた details の中、tabindex="-1"。
 * 扱わないもの：contenteditable、radio のグループ（1つずつ数える）、tabindex が1以上の並び順
 * （シートの中では使っていない）。
 */
function tabbables(root: Element): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled') &&
      !element.closest('[inert]') &&
      isShown(element, root),
  );
}

/** 後から読み上げる通知（トースト）。inert にすると読み上げられなくなるので残す */
function isLiveRegion(element: Element): boolean {
  const role = element.getAttribute('role');
  return (
    role === 'status' || role === 'alert' || element.hasAttribute('aria-live')
  );
}

/**
 * role="dialog" のシート（モーダル）のキーボード操作とフォーカスを受け持つ（WAI-ARIA の Dialog）。
 * 返す ref を role="dialog" の要素に付け、aria-labelledby の見出しには tabIndex={-1} を付ける。
 *
 * - 開いたら見出し（無ければシートそのもの）へフォーカスし、閉じたら開いた元へ戻す。
 *   開いた元が消えていれば fallbackFocus が返す要素へ戻す。
 *   どちらも、フォーカスが body かシートの中にあるときだけ（ほかへ移した後は奪わない）。
 * - シートの外（画面のほかの部分）に inert を付け、Tab・Shift+Tab はシートの中で折り返す
 *   （数える範囲は tabbables を参照）
 * - Escape で onEscape を呼ぶ（確認が出ているときは確認を閉じるなど、呼び出し側が決める）
 *
 * inert は、シートから body までの各階層で、シート側以外の兄弟に付ける。そのうち通知
 * （role="status"・role="alert"・aria-live）そのものと、開いている間に後から出た要素には付けない。
 * 通知を読み上げるため。それでも Tab はシートの中から出ない。
 */
export function useModalSheet(
  onEscape: () => void,
  fallbackFocus?: () => HTMLElement | null,
): RefObject<HTMLDivElement | null> {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onEscapeRef = useRef(onEscape);
  const fallbackRef = useRef(fallbackFocus);
  /** 開いた元。StrictMode で effect が2回動いても、最初に覚えたものを使う */
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    onEscapeRef.current = onEscape;
    fallbackRef.current = fallbackFocus;
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const doc = dialog.ownerDocument;

    if (!openerRef.current) {
      const active = doc.activeElement;
      openerRef.current =
        active instanceof HTMLElement && active !== doc.body ? active : null;
    }

    // シートと、その祖先以外（シート以外の画面全体）を inert にする。
    // もともと inert のものは覚えておかず、閉じたときも外さない。
    const madeInert: Element[] = [];
    for (
      let node: Element = dialog;
      node.parentElement && node !== doc.body;
      node = node.parentElement
    ) {
      for (const sibling of Array.from(node.parentElement.children)) {
        if (
          sibling === node ||
          sibling.hasAttribute('inert') ||
          sibling.tagName === 'SCRIPT' ||
          isLiveRegion(sibling)
        )
          continue;
        sibling.setAttribute('inert', '');
        madeInert.push(sibling);
      }
    }

    const labelId = dialog.getAttribute('aria-labelledby');
    const labelled = labelId ? doc.getElementById(labelId) : null;
    const heading = labelled && dialog.contains(labelled) ? labelled : dialog;
    if (heading === dialog && !dialog.hasAttribute('tabindex'))
      dialog.setAttribute('tabindex', '-1');
    heading.focus();

    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || !dialog) return;
      if (isPlainEscape(event)) {
        event.preventDefault();
        onEscapeRef.current();
        return;
      }
      if (event.key !== 'Tab' || event.isComposing) return;
      // Tab はすべてここで動かす（ブラウザに任せると、シートの外やアドレスバーへ出る）
      event.preventDefault();
      const items = tabbables(dialog);
      if (items.length === 0) {
        heading.focus();
        return;
      }
      const index = items.indexOf(doc.activeElement as HTMLElement);
      const next = event.shiftKey
        ? index <= 0
          ? items[items.length - 1]
          : items[index - 1]
        : index < 0 || index === items.length - 1
          ? items[0]
          : items[index + 1];
      next?.focus();
    }
    doc.addEventListener('keydown', onKeyDown);

    return () => {
      doc.removeEventListener('keydown', onKeyDown);
      for (const element of madeInert) element.removeAttribute('inert');
      const active = doc.activeElement;
      if (active && active !== doc.body && !dialog.contains(active)) return;
      const opener = openerRef.current;
      const target = opener?.isConnected ? opener : fallbackRef.current?.();
      target?.focus({ preventScroll: true });
    };
  }, []);

  return dialogRef;
}

/**
 * ref に渡すと、その要素が画面に出たときにフォーカスを移す。
 * 2段階の確認で実行しないほう（「やめる」）へ移すのに使う。
 * 同じ関数を渡し続けている間は、描き直しで何度もフォーカスを奪わない。
 * 「やめる」の後に元のボタンへ戻すときは、戻した後に忘れる useReturnFocus を使う
 * （これを使うと、ボタンが作り直されるたびにフォーカスを奪う）。
 */
export function focusOnMount(element: HTMLElement | null): void {
  element?.focus();
}

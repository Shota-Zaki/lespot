/** スマホ幅（799px 以下。CSS の作りの切り替えと同じ）か。幅を判定できない環境では false */
export function isPhoneWidth(): boolean {
  return window.matchMedia?.('(max-width: 799px)').matches ?? false;
}

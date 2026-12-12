/** 画面上の箱（getBoundingClientRect の左・上・右・下） */
export interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 2つの箱が重なるか。辺で接するだけは重ならない */
export function boxesOverlap(a: ScreenBox, b: ScreenBox): boolean {
  return (
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  );
}

/**
 * 箱 inner が箱 outer の内側に収まるか（辺で接するのも内側）。
 * 端の小数の誤差を吸うため、tolerance（px）までのはみ出しは内側とみなす。
 */
export function boxInside(
  outer: ScreenBox,
  inner: ScreenBox,
  tolerance = 1,
): boolean {
  return (
    inner.left >= outer.left - tolerance &&
    inner.top >= outer.top - tolerance &&
    inner.right <= outer.right + tolerance &&
    inner.bottom <= outer.bottom + tolerance
  );
}

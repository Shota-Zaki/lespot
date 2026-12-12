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

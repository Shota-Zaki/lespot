import { useLayoutEffect, type RefObject } from 'react';
import { boxInside } from '../lib/boxOverlap';

/**
 * シートの外にあって、シートに完全に覆われることがある部品に付ける印（JSX では data-sheet-coverable=""）。
 * 右上の列、「このエリアを検索」、下のバー、現在地ボタン、地図の警告の「地図を再読み込み」、ズームのつまみ、
 * 「投稿の続きを書く」。
 * 印を付け忘れた部品は対象外になるので、新しく地図の上に置く部品にも付ける（design.md）。
 */
const COVERABLE = 'data-sheet-coverable';
/** 覆われた部品に付ける印。CSS（App.module.css、799px 以下だけ）が visibility: hidden にする */
const COVERED = 'data-sheet-covered';
const PHONE_QUERY = '(max-width: 799px)';

type Layer = { top: Element; z: number };
/** 1回の測定で使う、シートの箱と層 */
type SheetFrame = { sheet: HTMLElement; box: DOMRect; layer: Layer };

/**
 * 部品が属する層：シートと同じ親（.shell）の直下の祖先と、その z-index（auto は 0）。
 * .shell の中に無い部品は比べられないので null
 */
function layerOf(element: Element, shell: Element): Layer | null {
  let top = element;
  while (top.parentElement !== shell) {
    if (!top.parentElement) return null;
    top = top.parentElement;
  }
  const z = Number.parseInt(getComputedStyle(top).zIndex, 10);
  return { top, z: Number.isNaN(z) ? 0 : z };
}

/** 層 a が層 b より後ろか（z-index が小さい。同じなら DOM で先にある方が後ろ） */
function isBehind(a: Layer, b: Layer): boolean {
  if (a.z !== b.z) return a.z < b.z;
  return (
    a.top !== b.top &&
    Boolean(
      a.top.compareDocumentPosition(b.top) & Node.DOCUMENT_POSITION_FOLLOWING,
    )
  );
}

/** シートの箱と層を測る。シートが .shell の中に無ければ null（何も隠さない） */
function frameOf(sheet: HTMLElement): SheetFrame | null {
  const shell = sheet.parentElement;
  const layer = shell ? layerOf(sheet, shell) : null;
  if (!layer) return null;
  return { sheet, box: sheet.getBoundingClientRect(), layer };
}

function coveredBy(frame: SheetFrame, candidate: HTMLElement): boolean {
  const shell = frame.sheet.parentElement;
  if (!shell || frame.sheet.contains(candidate)) return false;
  const box = candidate.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return false;
  if (!boxInside(frame.box, box)) return false;
  // .shell に届かない部品は「後ろ」とみなさない（隠さない）
  const layer = layerOf(candidate, shell);
  return layer !== null && isBehind(layer, frame.layer);
}

function clearCovered(): void {
  document
    .querySelectorAll(`[${COVERED}]`)
    .forEach((element) => element.removeAttribute(COVERED));
}

/**
 * スマホ幅（799px 以下）で、描いているシートに完全に覆われた部品（箱がシートの箱の内側に収まり、
 * 層がシートより後ろ）を描かず、フォーカスもさせない（WCAG 2.4.11。2026-12-12）。部分的に見えている部品は隠さない。
 * 隠す部品にフォーカスがあれば、先にシートの見出しへ移す（body に落とさない）。
 * シートが無くなると、同じ描画（layout effect の後片付け）で隠すのを解く。PC の幅では測らず、隠さない。
 *
 * 測り直すのは、layout が変わったとき（呼び出し側が渡す文字列。パネルの種類・大きさ・部品の出し入れ）、
 * シートの大きさの変化（ResizeObserver）、画面の大きさ・向き（resize）、幅の判定の切り替え、
 * 地図の中の部品の出し入れ（地図の警告など。childList だけで、地図の移動では測らない）。
 * 箱の値はメモリの中で比べるだけで、どこにも書かない。
 */
export function useSheetCover(
  sheetRef: RefObject<HTMLElement | null>,
  layout: string | null,
): void {
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (layout === null || !sheet) return;
    const phone =
      typeof window.matchMedia === 'function'
        ? window.matchMedia(PHONE_QUERY)
        : null;
    const measure = (): void => {
      const candidates = Array.from(
        document.querySelectorAll<HTMLElement>(`[${COVERABLE}]`),
      );
      // 幅を判定できない環境と PC の幅では隠さない。シートの箱と層は1回の測定で1度だけ測る
      const frame = phone?.matches === true ? frameOf(sheet) : null;
      const covered = frame
        ? candidates.filter((candidate) => coveredBy(frame, candidate))
        : [];
      const active = document.activeElement;
      if (covered.some((candidate) => candidate.contains(active)))
        sheet
          .querySelector<HTMLElement>('h2[tabindex="-1"]')
          ?.focus({ preventScroll: true });
      for (const candidate of candidates)
        candidate.toggleAttribute(COVERED, covered.includes(candidate));
    };
    measure();
    const resized =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(measure);
    resized?.observe(sheet);
    const map = document.getElementById('spot-map');
    const changed =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver(measure);
    if (map) changed?.observe(map, { childList: true, subtree: true });
    window.addEventListener('resize', measure);
    phone?.addEventListener('change', measure);
    return () => {
      resized?.disconnect();
      changed?.disconnect();
      window.removeEventListener('resize', measure);
      phone?.removeEventListener('change', measure);
      clearCovered();
    };
  }, [sheetRef, layout]);
}

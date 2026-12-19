import { afterEach, describe, expect, it } from 'vitest';
import {
  chooseClearOfSheetTop,
  liftClearOfSheetTop,
  type SheetTopPlaces,
} from '../src/lib/sheetTopPlacement';

// 知らせ（トースト）をシートの上端の帯（つまみ・見出し・×）に重ねない置き場所（改善案 C6 で App.tsx から移した）。
// jsdom は箱を測らないので、getBoundingClientRect・clientHeight・scrollTop を差し替えて確かめる。

/** 入れ物の高さ（390×844 のスマホ幅と同じ） */
const FRAME_HEIGHT = 844;

function box(top: number, bottom: number): DOMRect {
  return new DOMRect(0, top, 390, bottom - top);
}

function stubBox(element: Element, top: number, bottom: number): void {
  element.getBoundingClientRect = () => box(top, bottom);
}

interface Layout {
  /** 入れ物の上端（画面の上から） */
  frameTop?: number;
  sheetTop: number;
  sheetBottom: number;
  /** 各部品の下端。undefined の部品は描かない */
  gripBottom?: number;
  titleBottom?: number;
  closeBottom?: number;
  /** シートの中身のスクロール量 */
  scrollTop?: number;
}

/** 入れ物（frame）とシート（つまみ・ヘッダーの見出しと ×）を作る。座標は画面の上から */
function build(layout: Layout): { sheet: HTMLElement; frame: HTMLElement } {
  const frame = document.createElement('div');
  const sheet = document.createElement('section');
  frame.append(sheet);
  document.body.append(frame);
  Object.defineProperty(frame, 'clientHeight', { value: FRAME_HEIGHT });
  stubBox(frame, layout.frameTop ?? 0, (layout.frameTop ?? 0) + FRAME_HEIGHT);
  stubBox(sheet, layout.sheetTop, layout.sheetBottom);
  Object.defineProperty(sheet, 'scrollTop', {
    value: layout.scrollTop ?? 0,
  });
  if (layout.gripBottom !== undefined) {
    const grip = document.createElement('button');
    grip.className = 'sheetGrip';
    stubBox(grip, layout.sheetTop, layout.gripBottom);
    sheet.append(grip);
  }
  if (layout.titleBottom !== undefined || layout.closeBottom !== undefined) {
    const header = document.createElement('header');
    sheet.append(header);
    if (layout.titleBottom !== undefined) {
      const title = document.createElement('h2');
      stubBox(title, layout.sheetTop, layout.titleBottom);
      header.append(title);
    }
    if (layout.closeBottom !== undefined) {
      const close = document.createElement('button');
      stubBox(close, layout.sheetTop, layout.closeBottom);
      header.append(close);
    }
  }
  return { sheet, frame };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('liftClearOfSheetTop', () => {
  // 既定の位置の下端：844 − max(12, 安全域) − 134 ＝ 698（安全域 0 のとき）

  it('帯が無い（つまみ・見出し・× が無い）ときは、既定の位置のまま', () => {
    const { sheet, frame } = build({ sheetTop: 600, sheetBottom: 844 });
    expect(liftClearOfSheetTop(sheet, frame, 50, 0)).toEqual({
      defaultClear: true,
    });
  });

  it('既定の位置が帯より下で重ならないときは、既定の位置のまま', () => {
    // 帯は 300〜350。知らせは 648〜698
    const { sheet, frame } = build({
      sheetTop: 300,
      sheetBottom: 844,
      gripBottom: 320,
      titleBottom: 350,
      closeBottom: 340,
    });
    expect(liftClearOfSheetTop(sheet, frame, 50, 0)).toEqual({
      defaultClear: true,
    });
  });

  it('シートの上端が既定の位置の下端より下なら、既定の位置のまま', () => {
    const { sheet, frame } = build({
      sheetTop: 700,
      sheetBottom: 844,
      titleBottom: 740,
    });
    expect(liftClearOfSheetTop(sheet, frame, 50, 0)).toEqual({
      defaultClear: true,
    });
  });

  it('帯の下に 8px 以上残して置けるときは、below と belowTight の両方を返す', () => {
    // 帯は 600〜650（見出し）。帯の下に置くと下端は 650＋8＋50＝708、lift は 844−708＝136
    const { sheet, frame } = build({
      sheetTop: 600,
      sheetBottom: 844,
      gripBottom: 620,
      titleBottom: 650,
      closeBottom: 640,
    });
    expect(liftClearOfSheetTop(sheet, frame, 50, 0)).toEqual({
      defaultClear: false,
      below: 136,
      belowTight: 136,
    });
  });

  it('下の間を 0 まで縮めれば置けるときは、belowTight だけを返す', () => {
    // シートの下端 712：708 ≤ 712 だが 708 > 712 − 8
    const { sheet, frame } = build({
      sheetTop: 600,
      sheetBottom: 712,
      titleBottom: 650,
    });
    expect(liftClearOfSheetTop(sheet, frame, 50, 0)).toEqual({
      defaultClear: false,
      below: undefined,
      belowTight: 136,
    });
  });

  it('帯の下に収まらないときは、below も belowTight も返さない', () => {
    const { sheet, frame } = build({
      sheetTop: 600,
      sheetBottom: 700,
      titleBottom: 650,
    });
    expect(liftClearOfSheetTop(sheet, frame, 50, 0)).toEqual({
      defaultClear: false,
      below: undefined,
      belowTight: undefined,
    });
  });

  it('画面の下の安全域も、既定の位置と下の余白に入れる', () => {
    // 帯は 500〜550、知らせの高さ 100。帯の下に置くと下端 550＋8＋100＝658、lift は 844−658＝186
    const { sheet, frame } = build({
      sheetTop: 500,
      sheetBottom: 844,
      titleBottom: 550,
    });
    // 安全域 0：既定の位置 598〜698 は帯に重ならない
    expect(liftClearOfSheetTop(sheet, frame, 100, 0)).toEqual({
      defaultClear: true,
    });
    // 安全域 100：既定の位置は 510〜610（帯に重なる）。床は min(844, 844−100)＝744、658 ≤ 744−8
    expect(liftClearOfSheetTop(sheet, frame, 100, 100)).toEqual({
      defaultClear: false,
      below: 186,
      belowTight: 186,
    });
    // 安全域 200：既定の位置は 410〜510（帯に重なる）。床は 644 で、658 > 644 なので置けない
    expect(liftClearOfSheetTop(sheet, frame, 100, 200)).toEqual({
      defaultClear: false,
      below: undefined,
      belowTight: undefined,
    });
  });

  it('部品の下端はシートの中身の座標（scrollTop を足す）で、入れ物の上端からの位置で測る', () => {
    // 入れ物の上端が画面の 50px。見出しの見えている下端は 680（スクロール 20 で中身の座標は 700）
    // 入れ物の中では、シートの上端 600、帯の下端 650。上の「8px 以上残して置ける」と同じ結果になる
    const { sheet, frame } = build({
      frameTop: 50,
      sheetTop: 650,
      sheetBottom: 894,
      titleBottom: 680,
      scrollTop: 20,
    });
    expect(liftClearOfSheetTop(sheet, frame, 50, 0)).toEqual({
      defaultClear: false,
      below: 136,
      belowTight: 136,
    });
  });

  it('シートの直下でない見出し・× は帯に入れない', () => {
    const { sheet, frame } = build({ sheetTop: 600, sheetBottom: 844 });
    const nested = document.createElement('div');
    const header = document.createElement('header');
    const title = document.createElement('h2');
    stubBox(title, 600, 650);
    header.append(title);
    nested.append(header);
    sheet.append(nested);
    expect(liftClearOfSheetTop(sheet, frame, 50, 0)).toEqual({
      defaultClear: true,
    });
  });
});

describe('chooseClearOfSheetTop', () => {
  it('既定の位置が帯に重ならないときは null（既定の位置）', () => {
    expect(
      chooseClearOfSheetTop(
        { defaultClear: true, below: 10, belowTight: 20 },
        30,
      ),
    ).toBeNull();
  });

  it('帯のすぐ下（8px 残す）を、パネルの上より先に選ぶ', () => {
    expect(
      chooseClearOfSheetTop(
        { defaultClear: false, below: 10, belowTight: 20 },
        30,
      ),
    ).toBe(10);
  });

  it('帯のすぐ下に置けなければ、パネルの上（above）', () => {
    expect(
      chooseClearOfSheetTop(
        { defaultClear: false, below: undefined, belowTight: 20 },
        30,
      ),
    ).toBe(30);
  });

  it('パネルの上にも置けなければ、下の間を 0 まで縮めた帯のすぐ下', () => {
    expect(
      chooseClearOfSheetTop(
        { defaultClear: false, below: undefined, belowTight: 20 },
        undefined,
      ),
    ).toBe(20);
  });

  it('どれにも置けなければ null（既定の位置）', () => {
    expect(
      chooseClearOfSheetTop(
        { defaultClear: false, below: undefined, belowTight: undefined },
        undefined,
      ),
    ).toBeNull();
  });

  it('lift が 0 でも置き場所として使う（null にしない）', () => {
    expect(chooseClearOfSheetTop({ defaultClear: false, below: 0 }, 30)).toBe(
      0,
    );
  });

  it('渡した置き場所の候補を書き換えない', () => {
    const places: SheetTopPlaces = {
      defaultClear: false,
      below: undefined,
      belowTight: 20,
    };
    const copy = structuredClone(places);
    chooseClearOfSheetTop(places, undefined);
    expect(places).toEqual(copy);
  });
});

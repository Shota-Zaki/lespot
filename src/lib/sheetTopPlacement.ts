// スマホ幅で、知らせ（トースト）をシートの上端の帯（つまみ・見出し・×）に重ねない置き場所を求める。
// App.tsx から移した（改善案 C6）。中身は変えていない。

/** スマホ幅の知らせの既定の位置：下端は画面の下から max(この px, 安全域)＋NOTICE_DEFAULT_RAISE（CSS と同じ式） */
const NOTICE_DEFAULT_INSET = 12;
/** 同じく、上の max に足す px（12＋134＝146px） */
const NOTICE_DEFAULT_RAISE = 134;
/** シートの上端の帯（つまみ・見出し・×）のすぐ下に置く知らせの上端と、帯の下端のあいだ（px） */
const NOTICE_BAND_GAP = 8;
/** 帯の下に置く知らせの下端と、パネルの下端・画面の下端（安全域を含む）のあいだに要る最小の間（px） */
const NOTICE_BOTTOM_CLEARANCE = 8;

/** スマホ幅で、知らせをシートの上端の帯に重ねないための置き場所の候補（liftClearOfSheetTop の結果） */
export interface SheetTopPlaces {
  /** 既定の位置が帯に重ならない（帯が無いときも true） */
  defaultClear: boolean;
  /** 帯のすぐ下に置くときの lift。下端をシートの下端・画面の下端から 8px 以上内側に置けるときだけ */
  below?: number;
  /** 同じく、下の間を 0 まで縮めれば置けるときの lift（ほかに帯を守れる置き場所が無いときの手） */
  belowTight?: number;
}

/**
 * スマホ幅で、知らせ（高さ height）をシートの上端の帯に重ねない置き場所の候補。
 * 帯は、シートの上端から、つまみ・見出し・ヘッダーの × の下端のうち、いちばん下まで
 * （見出しの下の小見出しや設備の行は含めない）。シートの中身をスクロールしても変わらないよう、
 * 部品の下端はシートの中身の座標（scrollTop を足す）で求める。
 * 既定の位置は CSS と同じ「画面の下から max(12px, 安全域)＋134px」。safe は安全域の px。
 */
export function liftClearOfSheetTop(
  sheet: HTMLElement,
  frame: HTMLElement,
  height: number,
  safe: number,
): SheetTopPlaces {
  const frameTop = frame.getBoundingClientRect().top;
  const sheetRect = sheet.getBoundingClientRect();
  const parts = sheet.querySelectorAll(
    ':scope > .sheetGrip, :scope > header h2, :scope > header > button',
  );
  const bandTop = sheetRect.top - frameTop;
  const bandBottom = Math.max(
    bandTop,
    ...Array.from(
      parts,
      (part) =>
        part.getBoundingClientRect().bottom + sheet.scrollTop - frameTop,
    ),
  );
  const defaultBottom =
    frame.clientHeight -
    Math.max(NOTICE_DEFAULT_INSET, safe) -
    NOTICE_DEFAULT_RAISE;
  if (
    bandBottom <= bandTop ||
    defaultBottom <= bandTop ||
    defaultBottom - height >= bandBottom
  )
    return { defaultClear: true };
  const belowBottom = bandBottom + NOTICE_BAND_GAP + height;
  const floor = Math.min(
    sheetRect.bottom - frameTop,
    frame.clientHeight - safe,
  );
  const lift = frame.clientHeight - belowBottom;
  return {
    defaultClear: false,
    below: belowBottom <= floor - NOTICE_BOTTOM_CLEARANCE ? lift : undefined,
    belowTight: belowBottom <= floor ? lift : undefined,
  };
}

/**
 * パネルの上（地図の中心のまわりを避けて）に置けなかったときの置き場所（lift、null は既定の位置）。
 * 2. 既定の位置（帯に重ならないとき）→ 3. 帯のすぐ下（下に 8px 残す）
 * → 4. パネルの上（above。地図の中心のまわりに重なってもよい。置けないときは undefined）
 * → 5. 帯のすぐ下（下の間を 0 まで縮める）→ 6. 既定の位置（帯に重なることがある）
 */
export function chooseClearOfSheetTop(
  places: SheetTopPlaces,
  above: number | undefined,
): number | null {
  if (places.defaultClear) return null;
  return places.below ?? above ?? places.belowTight ?? null;
}

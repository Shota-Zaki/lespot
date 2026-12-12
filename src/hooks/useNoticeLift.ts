import { useLayoutEffect, useState, type RefObject } from 'react';
import {
  chooseClearOfSheetTop,
  liftClearOfSheetTop,
} from '../lib/sheetTopPlacement';
import type { Panel } from '../lib/panel';

/** スマホ幅でパネルの上に置く知らせの下端と、パネルの上端のあいだ（px） */
const NOTICE_PANEL_GAP = 12;
/** 同じく、持ち上げた現在地ボタンの上端とのあいだ（px） */
const NOTICE_LOCATE_GAP = 8;
/** パネルの上に置く知らせの上端と、左上・右上の部品の下端のあいだに要る最小の間（px） */
const NOTICE_TOP_CLEARANCE = 8;
/**
 * 地図の中心のまわりで、知らせを重ねない範囲（中心から上下左右へこの px）。
 * 名前や共有URLで選んだスポットのピン（34×40px）と、投稿する場所の十字が、ここに来る
 */
const NOTICE_MAP_CENTER_HALF = 24;

interface NoticeLiftInput {
  /** 描いているパネル（一覧・詳細・投稿の詳細・情報）の入れ物 */
  panelRef: RefObject<HTMLElement | null>;
  /** 右上の列のスポット一覧のボタン */
  listButtonRef: RefObject<HTMLButtonElement | null>;
  /** 「このエリアを検索」のボタン */
  searchHereRef: RefObject<HTMLButtonElement | null>;
  /** 画面の下の安全域を測る見えない要素 */
  safeAreaRef: RefObject<HTMLDivElement | null>;
  /** 出している知らせの番号。出していなければ null */
  noticeId: number | null;
  /** 実際に描いているパネル（'results'・'place'・'submission'・'info'）。描いていなければ null */
  renderedPanel: Exclude<Panel, 'closed'> | null;
  /** 持ち上げた現在地ボタンの高さ（useLocateLift の appliedLocateLift） */
  appliedLocateLift: number | null;
  /** 「このエリアを検索」を出している */
  searchHereShown: boolean;
  /** 「投稿の続きを書く」を出している */
  resumeShown: boolean;
}

/**
 * スマホ幅で、描いているパネル（一覧・詳細・投稿の詳細・情報）の上に知らせを置く高さ
 * （画面の下端から知らせの下端までの px）。現在地ボタンを持ち上げている間は、そのボタンの上。
 * 測れない環境、パネルが無いときは null（既定の位置：画面の下から 146px）。
 * 置き場所は、上から順に条件を満たす最初のもの（2026-12-12。シートの上端の帯＝つまみ・見出し・× をふさがない）。
 * 1. パネルの上。左上・右上の部品に近づきすぎず、「投稿の続きを書く」と、地図の中心のまわり
 *    （選んだスポットのピン、投稿する場所の十字）に重ならないとき
 * 2. 既定の位置（null）。シートの上端の帯に重ならないとき
 * 3. 帯のすぐ下（下端をシートの下端・画面の下端から 8px 以上内側に置けるとき）
 * 4. パネルの上（1 の条件のうち、地図の中心のまわりは重なってもよい）
 * 5. 帯のすぐ下（下の間を 0 まで縮める）
 * 6. 既定の位置（null。帯に重なることがある）
 * 2 以降はスマホ幅だけ（liftClearOfSheetTop・chooseClearOfSheetTop）。
 * 現在地ボタンの持ち上げと同じく、メモリだけに持ち、幅の判定と位置は CSS（799px 以下）が行うので、
 * PC では使われない。
 */
export function useNoticeLift({
  panelRef,
  listButtonRef,
  searchHereRef,
  safeAreaRef,
  noticeId,
  renderedPanel,
  appliedLocateLift,
  searchHereShown,
  resumeShown,
}: NoticeLiftInput): number | null {
  const [noticeLift, setNoticeLift] = useState<number | null>(null);
  useLayoutEffect(() => {
    const sheet = renderedPanel ? panelRef.current : null;
    if (noticeId === null || !sheet || typeof ResizeObserver === 'undefined')
      return;
    const search = document.querySelector('section[aria-label="スポット検索"]');
    const map = document.getElementById('spot-map');
    const measure = (): void => {
      const bar = document.querySelector<HTMLElement>('[data-notice-bar]');
      const frame = bar?.offsetParent;
      if (!bar || !(frame instanceof HTMLElement)) {
        setNoticeLift(null);
        return;
      }
      const frameTop = frame.getBoundingClientRect().top;
      const height = bar.offsetHeight;
      const barRect = bar.getBoundingClientRect();
      const resume = document
        .querySelector('[data-submit-resume]')
        ?.getBoundingClientRect();
      // 知らせの下端を置く高さ（入れ物の上端から）
      let bottomEdge =
        sheet.getBoundingClientRect().top - frameTop - NOTICE_PANEL_GAP;
      const button = document.querySelector<HTMLElement>(
        '[data-locate-button]',
      );
      if (appliedLocateLift !== null && button)
        bottomEdge = Math.min(
          bottomEdge,
          frame.clientHeight -
            appliedLocateLift -
            button.offsetHeight -
            NOTICE_LOCATE_GAP,
        );
      // 重ねてはいけない部品：検索の入れ物（開いた検索条件・全画面の検索を含む）、
      // 地図の警告、「このエリアを検索」、右上の列
      const warning = map?.querySelector('[role="status"]')?.parentElement;
      const blockers: (Element | null | undefined)[] = [
        search,
        ...(search ? Array.from(search.children) : []),
        warning,
        searchHereRef.current,
        listButtonRef.current,
      ];
      const limit = Math.max(
        0,
        ...blockers.map((item) =>
          item ? item.getBoundingClientRect().bottom - frameTop : 0,
        ),
      );
      // 重ねない箱：「投稿の続きを書く」と、地図の中心のまわり
      const mapRect = map?.getBoundingClientRect();
      const centre = mapRect
        ? new DOMRect(
            mapRect.left + mapRect.width / 2 - NOTICE_MAP_CENTER_HALF,
            mapRect.top + mapRect.height / 2 - NOTICE_MAP_CENTER_HALF,
            NOTICE_MAP_CENTER_HALF * 2,
            NOTICE_MAP_CENTER_HALF * 2,
          )
        : undefined;
      const top = bottomEdge - height + frameTop;
      const coversBox = (box: DOMRect | undefined): boolean =>
        !!box &&
        barRect.left < box.right &&
        box.left < barRect.right &&
        top < box.bottom &&
        box.top < top + height;
      const abovePanel = frame.clientHeight - bottomEdge;
      const fitsAbove =
        bottomEdge - height >= limit + NOTICE_TOP_CLEARANCE &&
        !coversBox(resume);
      // 1. パネルの上（地図の中心のまわりに重ならないとき）
      if (fitsAbove && !coversBox(centre)) {
        setNoticeLift(abovePanel);
        return;
      }
      // PC 幅では lift を使わない（CSS が既定の位置に置く）ので、帯は測らない
      if (!window.matchMedia?.('(max-width: 799px)').matches) {
        setNoticeLift(null);
        return;
      }
      const places = liftClearOfSheetTop(
        sheet,
        frame,
        height,
        safeAreaRef.current?.offsetHeight ?? 0,
      );
      setNoticeLift(
        chooseClearOfSheetTop(places, fitsAbove ? abovePanel : undefined),
      );
    };
    const resized = new ResizeObserver(measure);
    resized.observe(sheet);
    const bar = document.querySelector('[data-notice-bar]');
    if (bar) resized.observe(bar);
    if (search) resized.observe(search);
    // 地図の警告・開いた検索条件は、知らせより後に出ることがある
    const changed =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver(measure);
    if (map) changed?.observe(map, { childList: true, subtree: true });
    if (search) changed?.observe(search, { childList: true });
    measure();
    window.addEventListener('resize', measure);
    return () => {
      resized.disconnect();
      changed?.disconnect();
      window.removeEventListener('resize', measure);
      setNoticeLift(null);
    };
  }, [
    noticeId,
    renderedPanel,
    appliedLocateLift,
    searchHereShown,
    resumeShown,
    // 下の4つは App の useRef で、描画ごとに変わらない（入れても測り直しは増えない）
    panelRef,
    listButtonRef,
    searchHereRef,
    safeAreaRef,
  ]);

  return noticeLift;
}

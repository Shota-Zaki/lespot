import { useLayoutEffect, useState, type RefObject } from 'react';
import { boxesOverlap } from '../lib/boxOverlap';
import type { Panel } from '../lib/panel';
import type { SearchResult } from '../lib/search';
import type { PublicSubmission } from '../lib/submissionRules';
import type { Coordinates } from '../lib/validation';

/** 持ち上げた現在地ボタンの下端と、詳細のシートの上端のあいだ（px） */
const LOCATE_LIFT_GAP = 12;
/** 持ち上げた現在地ボタンの上端と、右上の列のいちばん下のボタンのあいだに要る最小の間（px） */
const LOCATE_LIFT_CLEARANCE = 8;

interface LocateLiftInput {
  /** 描いているパネル（一覧・詳細・投稿の詳細・情報）の入れ物 */
  panelRef: RefObject<HTMLElement | null>;
  /** 右上の列のスポット一覧のボタン */
  listButtonRef: RefObject<HTMLButtonElement | null>;
  /** 実際に描いているパネル（'results'・'place'・'submission'・'info'）。描いていなければ null */
  renderedPanel: Exclude<Panel, 'closed'> | null;
  /** スポットの詳細を「詳細を見る」で開いている */
  expanded: boolean;
  /** 地図の中心（測り直しの合図にだけ使う） */
  mapCenter: Coordinates | null;
  /** 地図に出しているスポット（測り直しの合図にだけ使う） */
  results: SearchResult[];
  /** 地図に出している利用者の投稿（測り直しの合図にだけ使う） */
  submissions: PublicSubmission[];
}

/**
 * スマホ幅で、シートの上へ現在地ボタンを持ち上げる高さと、ボタンを隠す印を求める（App.tsx から移した。改善案 C6）。
 * appliedLocateLift は持ち上げる高さ（持ち上げないときは null）。locateCovered・locateOverPin は下の説明のとおり。
 */
export function useLocateLift({
  panelRef,
  listButtonRef,
  renderedPanel,
  expanded,
  mapCenter,
  results,
  submissions,
}: LocateLiftInput): {
  appliedLocateLift: number | null;
  locateCovered: boolean;
  locateOverPin: boolean;
} {
  /**
   * スマホ幅で、シート（一覧、詳細の小さい表示、投稿の詳細）の上へ現在地ボタンを持ち上げる高さ
   * （画面の下端からの px）。持ち上げないときは null。シートの高さは中身で変わるので、描いているシートを測る。
   * メモリだけに持つ。幅の判定と位置は CSS（799px 以下）が行うので、PC では使われない。
   */
  const [locateLift, setLocateLift] = useState<number | null>(null);
  /**
   * 一覧のシートを描いていて、測ったうえで持ち上げる場所が無いときだけ true。
   * シートの下に隠れた現在地ボタンを、描かず・フォーカスさせないための印（CSS は 799px 以下だけ）。
   * 測れない環境・ほかのパネル・閉じた後は false。
   */
  const [locateCovered, setLocateCovered] = useState(false);
  // 持ち上げるのは、一覧のシートと、スポットの詳細（「詳細を見る」で開いていない間）と、利用者の投稿の詳細
  const liftable =
    renderedPanel === 'results' ||
    (renderedPanel === 'place' && !expanded) ||
    renderedPanel === 'submission';
  useLayoutEffect(() => {
    const sheet = panelRef.current;
    // シートの高さを測れない環境（ResizeObserver が無い）では、今までどおりの位置のまま
    if (!liftable || !sheet || typeof ResizeObserver === 'undefined') return;
    const coverable = renderedPanel === 'results';
    const measure = (): void => {
      const frame = sheet.offsetParent;
      const list = listButtonRef.current;
      const button = document.querySelector<HTMLElement>(
        '[data-locate-button]',
      );
      if (!(frame instanceof HTMLElement) || !list || !button) {
        setLocateLift(null);
        setLocateCovered(false);
        return;
      }
      const lift = sheet.offsetHeight + LOCATE_LIFT_GAP;
      const liftedTop = frame.clientHeight - lift - button.offsetHeight;
      const listBottom =
        list.getBoundingClientRect().bottom - frame.getBoundingClientRect().top;
      // 右上の列（スポット一覧のボタン）に近づきすぎる高さなら、持ち上げない
      const fits = liftedTop >= listBottom + LOCATE_LIFT_CLEARANCE;
      setLocateLift(fits ? lift : null);
      // 一覧のシートで持ち上げられないときは、シートの下に隠れたボタンを隠す
      setLocateCovered(coverable && !fits);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    // シートが出た最初の描画から、ボタンを上に出す（ResizeObserver の最初の知らせを待たない）
    measure();
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      setLocateLift(null);
      setLocateCovered(false);
    };
    // panelRef・listButtonRef は App の useRef で、描画ごとに変わらない（入れても測り直しは増えない）
  }, [liftable, renderedPanel, panelRef, listButtonRef]);

  const appliedLocateLift = liftable ? locateLift : null;
  /**
   * 持ち上げた現在地ボタンの箱に、地図のピン（スポット・利用者の投稿）のアイコンの箱が重なる間だけ true。
   * ボタンがピンを覆って、ピンを押すつもりで現在地の取得が動かないよう、locateCovered と同じく隠す。
   * 位置（locateLift）は変えない。キーボードのフォーカスがある間（:focus-visible）は隠さない。
   * それ以外のフォーカス（タップした後）があれば、シートの見出しへ移してから隠す。
   * 測るのは画面上の箱だけで、座標はどこにも書かない。PC の幅では CSS（799px 以下だけ）が使わない。
   */
  const [locateOverPin, setLocateOverPin] = useState(false);
  useLayoutEffect(() => {
    // 持ち上げていない間は測らない（残った値は、WhooBottomDock に渡すときに appliedLocateLift で外す）
    if (appliedLocateLift === null) return;
    const button = document.querySelector<HTMLElement>('[data-locate-button]');
    const map = document.getElementById('spot-map');
    if (!button || !map) return;
    // PC の幅（800px 以上）では持ち上げも隠すことも CSS が使わないので、測らない
    const phone =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(max-width: 799px)')
        : null;
    const measure = (): void => {
      if (phone && !phone.matches) {
        setLocateOverPin(false);
        return;
      }
      // 隠していても visibility: hidden なので、ボタンの箱は残っている
      const box = button.getBoundingClientRect();
      // スポットはしずく形の svg（34×40）、投稿は見えている丸の本体（ボタン自身、30×30）
      const icons = map.querySelectorAll(
        '[data-spot-id] svg, [data-submission-id]',
      );
      const covers = Array.from(icons).some((icon) =>
        boxesOverlap(box, icon.getBoundingClientRect()),
      );
      // キーボードで選んでいる間に隠すと、フォーカスが失われるので隠さない
      const keyboardFocused =
        document.activeElement === button && button.matches(':focus-visible');
      const hides = covers && !keyboardFocused;
      // タップした直後など、隠すボタンにフォーカスがあれば、先にシートの見出しへ移す（body に落とさない）
      if (hides && document.activeElement === button)
        panelRef.current
          ?.querySelector<HTMLElement>('h2[tabindex="-1"]')
          ?.focus({ preventScroll: true });
      setLocateOverPin(hides);
    };
    measure();
    // ピンは地図（子）の描画の後の effect で作り直されるので、次の描画の前にもう一度測る
    const frame = requestAnimationFrame(measure);
    button.addEventListener('focusin', measure);
    button.addEventListener('focusout', measure);
    phone?.addEventListener('change', measure);
    return () => {
      cancelAnimationFrame(frame);
      button.removeEventListener('focusin', measure);
      button.removeEventListener('focusout', measure);
      phone?.removeEventListener('change', measure);
    };
    // 地図の移動の終わり（mapCenter）とピンの作り直し（results・submissions）のたびに測り直す
  }, [appliedLocateLift, mapCenter, results, submissions, panelRef]);

  return { appliedLocateLift, locateCovered, locateOverPin };
}

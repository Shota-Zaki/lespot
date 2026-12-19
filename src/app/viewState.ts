import { areas } from '../lib/config';
import type { MapViewport } from '../lib/mapViewport';
import type { Panel } from '../lib/panel';
import type { Coordinates } from '../lib/validation';

/** 一覧のシートの大きさ（スマホ幅） */
export type SheetExtent = 'peek' | 'half' | 'full';

/** 「現在地から探す」の取得を待つ間の状態（中身は ViewState.locateRequest） */
export type LocateRequest = 'none' | 'openList' | 'moveOnly' | 'markerOnly';

/**
 * 現在地へ起点を移すときに、一覧を開くか。null は開かない。
 * keep は大きさを変えずに開く。peek・half はその大きさで開く（どれにするかは App が判断する）
 */
export type OpenList = null | 'keep' | 'peek' | 'half';

/**
 * 地図と検索の起点・カメラ・選択・パネルの状態（App の画面の状態のうち、いっしょに変わるもの）。
 * メモリだけに持つ（URL・ストレージに書かない。共有URLへの反映は App が描いているパネルから行う）。
 */
export interface ViewState {
  /** 起点の種類：地域のID（sakae など）／'current'（現在地）／'map'（表示範囲）／'spot'（スポット） */
  area: string;
  /** 起点の種類が 'spot' のときの、起点にしたスポットのID（見出しに名前を出す）。メモリだけに持つ */
  originSpotId: string | null;
  origin: Coordinates;
  selected: string | null;
  panel: Panel;
  expanded: boolean;
  sheetExtent: SheetExtent;
  mapBounds: MapViewport | null;
  pendingViewport: MapViewport | null;
  cameraKey: number;
  /**
   * cameraKey で動かすとき、起点を中心に近いピンが入るズームにするか（現在地・地域は true）。
   * スポットへ動かすとき（共有URL・検索候補・保存済み）は false でズーム16
   */
  cameraFit: boolean;
  /**
   * 起点として開いたスポット（共有URL・検索候補・保存済み）。
   * その詳細を出している間は、現在地の取得で起点・カメラ・選択を変えない
   */
  anchoredId: string | null;
  /**
   * 利用者が押した「現在地から探す」の取得を待つ間の状態。届いたときに何をするかを決める（2026-12-19）。
   * none：利用者の要求なし（起動時の取得。今までどおり起点とカメラを動かし、一覧は開かない）。
   *   届いたときの動きは moveOnly と同じだが、別の物を選んでも取り消さない。1つにまとめない
   * openList：起点とカメラを動かし、一覧を開く
   * moveOnly：起点とカメラは動かすが、一覧は開かない
   * markerOnly：継続更新と同じ扱い（カメラ・選択・パネルを変えない）
   */
  locateRequest: LocateRequest;
  /**
   * 一覧の peek が「現在地から探す」で決まった大きさか（利用者が大きさを変えたら false）。
   * 読み込みに失敗したとき、「再試行」が見える half にしてよいかの判断にだけ使う
   */
  peekByLocate: boolean;
}

export const initialViewState: ViewState = {
  area: 'sakae',
  originSpotId: null,
  origin: areas[0],
  selected: null,
  panel: 'closed',
  expanded: false,
  sheetExtent: 'half',
  mapBounds: null,
  pendingViewport: null,
  cameraKey: 0,
  cameraFit: true,
  anchoredId: null,
  locateRequest: 'none',
  peekByLocate: false,
};

/**
 * 状態を変える操作。どれも「今の state を見て判断する」ことはせず、判断は App 側で
 * 描画時の値（anchoredOpen・起点の種類・描いているパネル・画面の幅など）を見て行い、結果だけを渡す。
 * 例外は、元のコードが前の値から求めていた cameraKey の +1、シートを1段大きくする操作、
 * 現在地を待つ間の状態の切り替え（nextLocateRequest）、読み込みの失敗（spotsFailed）だけ。
 */
export type ViewAction =
  /** スポットを起点にして詳細を開く（共有URL・戻る進む・検索候補・保存済み） */
  | { type: 'openSpotAsOrigin'; spot: { id: string } & Coordinates }
  /** 地域を選ぶ。peek はスマホ幅で一覧を新しく開くとき true（App が判断する） */
  | { type: 'chooseArea'; id: string; origin: Coordinates; peek: boolean }
  /** 現在地へ起点を移し、カメラを合わせる（起動時・現在地ボタンでの取得）。必要なら一覧を開く */
  | { type: 'focusLocation'; point: Coordinates; openList: OpenList }
  /** 現在地の継続更新で、起点だけを追従させる（カメラ・選択は変えない） */
  | { type: 'followLocation'; point: Coordinates }
  /**
   * 現在地へ戻る操作。point は分かっている現在地。無ければ起点の印を外して取得を待つだけで、
   * openList は使わない（一覧は届いたとき focusLocation で開く）
   */
  | { type: 'returnToLocation'; point: Coordinates | null; openList: OpenList }
  /**
   * 現在地を待つ間に、reducer の外の操作で行き先が変わった。
   * target：別の場所を選んだ（投稿の「地図で見る」）／screen：別の画面を開いた（アカウント・投稿・保存済み）
   */
  | { type: 'locateSuperseded'; by: 'target' | 'screen' }
  | { type: 'selectSpot'; id: string }
  /** 投稿を選ぶ（投稿のIDは App の別の状態に持つ） */
  | { type: 'selectSubmission' }
  | { type: 'openResults' }
  | { type: 'closePanel' }
  /** 「このエリアを検索」：表示範囲を起点にして一覧を開く */
  | { type: 'searchHere'; viewport: MapViewport }
  /** 絞り込みが変わった。closePlace は詳細を出していたとき true（App が判断する） */
  | { type: 'filtersChanged'; closePlace: boolean }
  /** 一覧のシートを1段大きくする（peek → half、それ以外 → full） */
  | { type: 'extendSheet' }
  /** 一覧のシートを小さくする（どの大きさにするかは App が判断する） */
  | { type: 'shrinkSheet'; extent: SheetExtent }
  /** 詳細を「詳細を見る」で開く・閉じる */
  | { type: 'setExpanded'; expanded: boolean }
  /** 使い方・情報のパネルを開く・閉じる */
  | { type: 'setInfoOpen'; open: boolean }
  /** 読み込みを再試行するとき、一覧のパネルを出す */
  | { type: 'retrySpots' }
  /** 読み込みに失敗した。「現在地から探す」で peek にした一覧だけ、「再試行」が見える half にする */
  | { type: 'spotsFailed' }
  /** 地図を動かした（「このエリアを検索」を出す） */
  | { type: 'viewportChanged'; viewport: MapViewport }
  /** 選択を外す（一覧の「絞り込みをリセット」） */
  | { type: 'clearSelection' }
  /** 起点として開いた詳細でなくなったので、ふつうの動きへ戻す */
  | { type: 'clearAnchor' };

/**
 * 変える値が今と同じなら、同じ state を返す（useState の setter に同じ値を渡したときと同じく、
 * 画面を更新しない）。違えば新しいオブジェクトを返し、渡された state は書き換えない。
 */
function patch(state: ViewState, changes: Partial<ViewState>): ViewState {
  const keys = Object.keys(changes) as (keyof ViewState)[];
  if (keys.every((key) => Object.is(state[key], changes[key]))) return state;
  return { ...state, ...changes };
}

/** 一覧を開く（大きさは half に戻す） */
const OPEN_RESULTS = {
  sheetExtent: 'half',
  peekByLocate: false,
  panel: 'results',
  expanded: false,
} as const satisfies Partial<ViewState>;

/** パネルを閉じ、選択を外す */
const CLOSE_PANEL = {
  panel: 'closed',
  selected: null,
  expanded: false,
} as const satisfies Partial<ViewState>;

/** 現在地へ起点を移すときに一覧を開く変更。keep では大きさを変えない */
function listChanges(openList: OpenList): Partial<ViewState> {
  if (openList === null) return {};
  return openList === 'keep'
    ? { panel: 'results' }
    : {
        panel: 'results',
        sheetExtent: openList,
        peekByLocate: openList === 'peek',
      };
}

/**
 * 現在地を待つ間の状態の切り替え。ここ1か所にまとめる（一覧は docs/DECISIONS.md 2026-12-19）。
 * 一覧を開く・大きさ・絞り込み・地図を動かす・再試行では変えない
 */
function nextLocateRequest(
  current: LocateRequest,
  action: ViewAction,
): LocateRequest {
  /** 別の場所・物を選んだ：届いても、選んだ画面を変えない */
  const choseTarget = current === 'none' ? current : 'markerOnly';
  /** 閉じた・別の画面を開いた：現在地へは動かすが、一覧は開かない */
  const leftScreen = current === 'openList' ? 'moveOnly' : current;
  switch (action.type) {
    case 'returnToLocation':
      return 'openList';
    case 'focusLocation':
      return 'none';
    case 'openSpotAsOrigin':
    case 'chooseArea':
    case 'selectSpot':
    case 'selectSubmission':
    case 'searchHere':
      return choseTarget;
    case 'closePanel':
    case 'setInfoOpen':
      return leftScreen;
    case 'locateSuperseded':
      return action.by === 'target' ? choseTarget : leftScreen;
    default:
      return current;
  }
}

export function viewReducer(state: ViewState, action: ViewAction): ViewState {
  return patch(changeView(state, action), {
    locateRequest: nextLocateRequest(state.locateRequest, action),
  });
}

function changeView(state: ViewState, action: ViewAction): ViewState {
  switch (action.type) {
    case 'openSpotAsOrigin':
      return patch(state, {
        origin: { lat: action.spot.lat, lon: action.spot.lon },
        area: 'spot',
        originSpotId: action.spot.id,
        mapBounds: null,
        pendingViewport: null,
        cameraKey: state.cameraKey + 1,
        cameraFit: false,
        selected: action.spot.id,
        expanded: false,
        panel: 'place',
        anchoredId: action.spot.id,
      });
    case 'chooseArea':
      // 元の chooseArea と同じく、expanded・originSpotId は変えない
      return patch(state, {
        area: action.id,
        origin: action.origin,
        mapBounds: null,
        pendingViewport: null,
        cameraKey: state.cameraKey + 1,
        cameraFit: true,
        selected: null,
        ...(action.peek
          ? { sheetExtent: 'peek' as const, peekByLocate: false }
          : {}),
        panel: 'results',
      });
    case 'focusLocation':
      return patch(state, {
        origin: { lat: action.point.lat, lon: action.point.lon },
        area: 'current',
        cameraKey: state.cameraKey + 1,
        cameraFit: true,
        mapBounds: null,
        pendingViewport: null,
        selected: null,
        ...listChanges(action.openList),
      });
    case 'followLocation':
      return patch(state, {
        origin: { lat: action.point.lat, lon: action.point.lon },
        area: 'current',
      });
    case 'returnToLocation':
      return action.point
        ? patch(state, {
            anchoredId: null,
            origin: { lat: action.point.lat, lon: action.point.lon },
            cameraKey: state.cameraKey + 1,
            cameraFit: true,
            area: 'current',
            mapBounds: null,
            pendingViewport: null,
            selected: null,
            ...listChanges(action.openList),
          })
        : patch(state, { anchoredId: null });
    case 'selectSpot':
      return patch(state, {
        pendingViewport: null,
        selected: action.id,
        expanded: false,
        panel: 'place',
      });
    case 'selectSubmission':
      return patch(state, {
        pendingViewport: null,
        selected: null,
        expanded: false,
        panel: 'submission',
      });
    case 'openResults':
      return patch(state, OPEN_RESULTS);
    case 'closePanel':
      return patch(state, CLOSE_PANEL);
    case 'searchHere':
      return patch(state, {
        origin: action.viewport.center,
        area: 'map',
        mapBounds: action.viewport,
        pendingViewport: null,
        selected: null,
        ...OPEN_RESULTS,
      });
    case 'filtersChanged':
      return patch(state, {
        mapBounds: null,
        pendingViewport: null,
        ...(action.closePlace
          ? { selected: null, panel: 'closed' as const }
          : {}),
      });
    case 'extendSheet':
      return patch(state, {
        sheetExtent: state.sheetExtent === 'peek' ? 'half' : 'full',
        peekByLocate: false,
      });
    case 'shrinkSheet':
      return patch(state, {
        sheetExtent: action.extent,
        peekByLocate: false,
      });
    case 'setExpanded':
      return patch(state, { expanded: action.expanded });
    case 'setInfoOpen':
      return patch(state, { panel: action.open ? 'info' : 'closed' });
    case 'retrySpots':
      return patch(state, { panel: 'results' });
    case 'spotsFailed':
      return state.peekByLocate
        ? patch(state, { sheetExtent: 'half', peekByLocate: false })
        : state;
    case 'viewportChanged':
      return patch(state, { pendingViewport: action.viewport });
    case 'clearSelection':
      return patch(state, { selected: null });
    case 'clearAnchor':
      return patch(state, { anchoredId: null });
    case 'locateSuperseded':
      // 変えるのは locateRequest だけ（nextLocateRequest）
      return state;
  }
}

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { areas, defaultFilters, widerRadius } from '../lib/config';
import {
  searchSpots,
  distanceMeters,
  formatWalkingDistance,
  getExtraAmenityTags,
  getKeyBadges,
  isDefaultFilters,
  type Filters,
} from '../lib/search';
import { mapLinks } from '../lib/mapLinks';
import type { Coordinates, Spot } from '../lib/validation';
import { isSpotInViewport, type MapViewport } from '../lib/mapViewport';
import type { Panel } from '../lib/panel';
import { isPhoneWidth } from '../lib/phoneWidth';
import {
  buildShareUrl,
  readSpotParam,
  withSpotParam,
  type SpotLink,
} from '../lib/spotLink';
import { useSpots } from '../hooks/useSpots';
import { useGeolocation, type LocatedPoint } from '../hooks/useGeolocation';
import { useSheetCover } from '../hooks/useSheetCover';
import { useLocateLift } from '../hooks/useLocateLift';
import { useNoticeLift } from '../hooks/useNoticeLift';
import { SearchControls } from '../components/search/SearchControls';
import { StatusPanel } from '../components/ui/StatusPanel';
import { MapBoundary } from '../components/ui/MapBoundary';
import { NoticeBar, type Notice } from '../components/ui/NoticeBar';
import {
  WhooBottomDock,
  type DockTab,
} from '../components/dock/WhooBottomDock';
import { AccountSheet } from '../components/sheets/AccountSheet';
import { SavedSheet } from '../components/sheets/SavedSheet';
import { hasSubmitDraft, SubmitSheet } from '../components/sheets/SubmitSheet';
import { fetchPublishedSubmissions } from '../lib/submissionApi';
import type { PublicSubmission } from '../lib/submissionRules';
import { useFavorites } from '../hooks/useFavorites';
import { isPlainEscape } from '../hooks/useModalSheet';
import { useAuth } from '../hooks/useAuth';
import { InfoPanel } from './InfoPanel';
import { PlacePanel } from './PlacePanel';
import { ResultsPanel } from './ResultsPanel';
import { SubmissionPanel } from './SubmissionPanel';
import { initialViewState, viewReducer, type OpenList } from './viewState';
import { Icon } from '../components/ui/Icon';
import styles from './App.module.css';

const MapView = lazy(() => import('../components/map/MapView'));
/** 仮：投稿の場所が現在地からこの距離以内なら、公開してよいかをもう一度確かめる */
const NEAR_CURRENT_LOCATION_METERS = 30;
/**
 * 仮：投稿シートを開くときの地図の中心が、「地図で見る」で目印を出した投稿の場所から
 * この距離以内なら、その中心では投稿させない（ほかの人の投稿の場所で送らないため）
 */
const NEAR_PREVIEWED_METERS = 10;
/**
 * 知らせの種類。種類ごとに消す判断に使う（文の比較はしない）。
 * unfiltered：名前で選んだスポットのために絞り込みを外した／geo：現在地／other：それ以外
 */
type NoticeKind = 'unfiltered' | 'geo' | 'other';
interface AppNotice extends Notice {
  kind: NoticeKind;
}

export default function App() {
  const data = useSpots();
  // 起点・カメラ・選択・パネルの状態（中身と操作は viewState.ts）
  const [view, dispatch] = useReducer(viewReducer, initialViewState);
  const {
    area,
    originSpotId,
    origin,
    selected,
    panel,
    expanded,
    sheetExtent,
    mapBounds,
    pendingViewport,
    cameraKey,
    cameraFit,
    anchoredId,
    locateRequest,
  } = view;
  // 部品と地図へ渡す関数。前の state の setter と同じく、描画ごとに変わらないものにする
  const setExpanded = useCallback(
    (next: boolean) => dispatch({ type: 'setExpanded', expanded: next }),
    [],
  );
  const handleViewportChange = useCallback(
    (viewport: MapViewport) => dispatch({ type: 'viewportChanged', viewport }),
    [],
  );
  const clearSelection = useCallback(
    () => dispatch({ type: 'clearSelection' }),
    [],
  );
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [userLocation, setUserLocation] = useState<LocatedPoint | null>(null);

  const [activeDockTab, setActiveDockTab] = useState<DockTab | null>(null);
  /**
   * 画面の知らせ（トースト）。出すのは1つだけで、新しい知らせが前の知らせに置き換わる。
   * count は今までに出した数（知らせの番号に使う）。メモリだけに持つ。
   */
  const [noticeState, setNoticeState] = useState<{
    count: number;
    notice: AppNotice | null;
  }>({ count: 0, notice: null });
  const notice = noticeState.notice;
  // ログイン状態。null は「まだ確かめていない」。
  // ログインしたことがある端末だけ起動時に確かめ、それ以外はアカウント画面を開いたときに確かめる。
  // 最後に出した確認の応答だけを使う（中身は useAuth.ts）。
  const { auth, checkAuth } = useAuth();
  const [accountOpen, setAccountOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const signedIn = auth?.status === 'signedIn';
  const favorites = useFavorites(signedIn);
  // 利用者の投稿（I-32）。公開済みの分は起動時に1回だけ読む。API が無い環境では空のまま。
  const [submissions, setSubmissions] = useState<PublicSubmission[]>([]);
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [submitOpen, setSubmitOpen] = useState(false);
  /** 地図の中心（投稿の場所に使う。現在地ではない）。地図が報告するまでは null */
  const [mapCenter, setMapCenter] = useState<Coordinates | null>(null);
  /** 確認待ちの投稿の「地図で見る」で示す場所 */
  const [preview, setPreview] = useState<Coordinates | null>(null);
  /**
   * 投稿シートを開いた時点の地図の中心。開いている間に地図が動いても
   * （起動時の現在地の取得で地図が現在地へ動くなど）、送る場所は変えない。
   */
  const [submitCenter, setSubmitCenter] = useState<Coordinates | null>(null);
  /**
   * 最後に「地図で見る」で目印を出した投稿の座標。目印（preview）を消した後も覚えておき、
   * 地図の中心がここから動いていなければ投稿させない。メモリだけに持つ（URL・ストレージに書かない）。
   */
  const previewedAt = useRef<Coordinates | null>(null);
  /** 投稿シートを開いたとき、地図の中心が目印の場所のままだった（submitCenter は null） */
  const [submitOnPreview, setSubmitOnPreview] = useState(false);
  /** 書きかけの投稿を残してシートを閉じている（地図の中心に目印を出す） */
  const [draftWaiting, setDraftWaiting] = useState(false);
  /**
   * 共有URL（/?spot=<スポットID>、I-22）のうち、まだ処理していない分。null は処理済み。
   * スポットの読み込みが終わるまで持っておき、終わったら1回だけ処理する。
   */
  const [pendingLink, setPendingLink] = useState<SpotLink | null>(() =>
    readSpotParam(window.location.search),
  );
  const anchoredOpen =
    anchoredId !== null && selected === anchoredId && panel === 'place';
  // ほかのスポットを開く・閉じるなどで、起点として開いた詳細でなくなったら、ふつうの動きへ戻す
  if (anchoredId !== null && !anchoredOpen) dispatch({ type: 'clearAnchor' });
  const today = new Date().toISOString().slice(0, 10);
  /**
   * 現在地のコールバックが読む、いまの anchoredOpen・起点の種類・待つ間の状態と、一覧の大きさを決める値。
   * 画面の更新と同時に書く（useLayoutEffect）。コールバックに閉じ込めた値だと、詳細を開いた直後や
   * スポットの読み込みが終わった直後に届いた現在地が、古い値を見て判断してしまう。
   */
  const anchoredOpenRef = useRef(false);
  const areaRef = useRef(area);
  const locateRequestRef = useRef(locateRequest);
  const listInputsRef = useRef({
    shown: false,
    status: data.status,
    spots: data.spots,
    filters,
    today,
  });
  useLayoutEffect(() => {
    anchoredOpenRef.current = anchoredOpen;
    areaRef.current = area;
    locateRequestRef.current = locateRequest;
  });

  /**
   * 知らせを出す。autoDismiss は、読み逃しても困らない知らせ（結果が画面に見えている、
   * または同じ文がほかに残る）だけ true にする。失敗と、次の操作が要る知らせは × まで残す。
   */
  function showNotice(
    text: string,
    options: { kind?: NoticeKind; autoDismiss?: boolean } = {},
  ): void {
    setNoticeState(({ count }) => ({
      count: count + 1,
      notice: {
        id: count + 1,
        text,
        kind: options.kind ?? 'other',
        autoDismiss: options.autoDismiss ?? false,
      },
    }));
  }
  /** 出ている知らせを消す。kind を渡すと、その種類の知らせだけ消す（別の知らせは消さない） */
  function clearNotice(kind?: NoticeKind): void {
    setNoticeState((state) =>
      state.notice && (!kind || state.notice.kind === kind)
        ? { ...state, notice: null }
        : state,
    );
  }

  /**
   * 共有URLの spot を処理する。スポットがあれば詳細（peek）を開いて地図をそこへ動かす。
   * 検索語・絞り込みは変えない。無い・形が不正なら開かずに知らせる（URLの値は画面に描かない）。
   * URLから spot を外すのは、下の「URLへの反映」が行う。
   */
  function applySpotLink(link: SpotLink, spots: Spot[]): void {
    if (link.kind === 'none') return;
    const spot = findLinkedSpot(link, spots);
    if (!spot) {
      showNotice('共有されたスポットが見つかりませんでした');
      return;
    }
    dispatch({ type: 'openSpotAsOrigin', spot });
  }
  function findLinkedSpot(link: SpotLink, spots: Spot[]): Spot | undefined {
    return link.kind === 'spot'
      ? spots.find((item) => item.id === link.id)
      : undefined;
  }
  /** 起点をそのスポットへ移したとき、いまの絞り込みで結果に入るか（入らなければ詳細を描けない） */
  function drawableAsOrigin(spot: Spot): boolean {
    return searchSpots(data.spots, spot, filters, today).some(
      (result) => result.spot.id === spot.id,
    );
  }
  // 読み込みが終わったら、起動時のURLを1回だけ処理する（読み込み中・失敗の間は何もしない）
  if (pendingLink !== null && data.status === 'ready') {
    setPendingLink(null);
    const linked = findLinkedSpot(pendingLink, data.spots);
    if (linked && !drawableAsOrigin(linked)) {
      // 読み込みを待つ間に変えた絞り込みに合わない。絞り込み・選択・起点・カメラは変えず、
      // 詳細を開かずに一覧を出して知らせる（開くと、何も描かれない画面になる）
      showNotice(
        '共有されたスポットは、いまの検索条件に合わないため表示していません',
      );
      openResults();
    } else {
      applySpotLink(pendingLink, data.spots);
    }
  }
  const linkSettled = pendingLink === null && data.status === 'ready';
  // 読み込み中に「現在地から探す」で小さく開いた一覧を、失敗したら「再試行」が見える大きさにする
  useLayoutEffect(() => {
    if (data.status === 'error') dispatch({ type: 'spotsFailed' });
  }, [data.status]);

  useEffect(() => {
    let cancelled = false;
    void fetchPublishedSubmissions().then((list) => {
      if (!cancelled) setSubmissions(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function openAccount(): void {
    dispatch({ type: 'locateSuperseded', by: 'screen' });
    setAccountOpen(true);
    // ログイン中は表示を変えずに確かめ直す。いったん「確認中」に戻すと、
    // お気に入りが端末内の分に戻り、アカウントの一覧をもう一度読みに行ってしまう。
    checkAuth('keepSignedIn');
  }

  function reloadAccount(): void {
    checkAuth('loading');
  }

  const geo = useGeolocation(handleLocated, (text) => {
    // 現在地の知らせ。同じ文が吹き出しと検索条件に残るので、自動で消す。
    // ほかの知らせが出ている間は出さない（文は吹き出しに残る）
    setNoticeState((state) =>
      state.notice && state.notice.kind !== 'geo'
        ? state
        : {
            count: state.count + 1,
            notice: {
              id: state.count + 1,
              text,
              kind: 'geo',
              autoDismiss: true,
            },
          },
    );
  });
  function handleLocated(
    point: LocatedPoint,
    meta: { shouldFocusCamera: boolean },
  ): void {
    // 取得できたので、前の失敗の知らせが出ていれば消す（成功の吹き出しが見えるようにする）。
    // 現在地以外の知らせは消さない
    clearNotice('geo');
    setUserLocation(point);
    // 起点として開いたスポット（共有URL・検索候補・保存済み）の詳細を出している間は、
    // 現在地の印と徒歩の目安だけを更新する。
    // 起点を現在地へ移すと、3kmより離れた利用者ではそのスポットが結果から外れて詳細が消える。
    if (anchoredOpenRef.current) return;
    const request = locateRequestRef.current;
    // 継続更新と、待つ間に別の場所・物を選んでいたときは、起点の種類が「現在地」のときだけ起点を動かす
    // （利用者が選んだ地域・表示範囲・スポットの起点を、勝手に現在地へ変えない）
    if (!meta.shouldFocusCamera || request === 'markerOnly') {
      if (areaRef.current !== 'current') return;
      dispatch({ type: 'followLocation', point });
      return;
    }
    dispatch({
      type: 'focusLocation',
      point,
      openList: request === 'openList' ? newListSize(point) : null,
    });
  }
  /**
   * 現在地から近い順の一覧を開くときの大きさ（2026-12-19）。一覧がもう出ているときと PC 幅では変えない。
   * スマホ幅で新しく開くときは、地図が見える peek。その地点の結果が0件と分かっているときだけ、
   * 次に押すボタンが見える half にする（読み込み中は0件か分からないので peek）。
   * 読み込みに失敗しているときも、「再試行」が見える half にする。
   */
  function newListSize(point: Coordinates): Exclude<OpenList, null> {
    const list = listInputsRef.current;
    if (list.shown || !isPhoneWidth()) return 'keep';
    if (list.status === 'error') return 'half';
    const empty =
      list.status === 'ready' &&
      searchSpots(list.spots, point, list.filters, list.today).length === 0;
    return empty ? 'half' : 'peek';
  }
  const { locate: requestInitialLocation } = geo;
  useEffect(() => {
    requestInitialLocation({ silentIfUnsupported: true });
  }, [requestInitialLocation]);
  const hasUserLocation = Boolean(userLocation);
  const originIsUser = Boolean(
    userLocation &&
    origin.lat === userLocation.lat &&
    origin.lon === userLocation.lon,
  );
  const results = useMemo(() => {
    const found = searchSpots(
      data.spots,
      origin,
      mapBounds ? { ...filters, radius: 250000 } : filters,
      today,
    );
    const visible = mapBounds
      ? found.filter(({ spot }) => isSpotInViewport(spot, mapBounds))
      : found;
    // 徒歩の目安は検索の起点ではなく、常に現在地から測る
    return userLocation
      ? visible.map((result) => ({
          ...result,
          fromUser: distanceMeters(userLocation, result.spot),
        }))
      : visible;
  }, [data.spots, origin, filters, today, mapBounds, userLocation]);
  const selectedResult = results.find((result) => result.spot.id === selected);
  const selectedId = selectedResult?.spot.id ?? null;
  const selectedAmenityTags = selectedResult
    ? getExtraAmenityTags(selectedResult.spot)
    : [];
  const selectedKeyBadges = selectedResult
    ? getKeyBadges(selectedResult.spot)
    : [];
  const selectedWalkingLabel =
    selectedResult?.fromUser !== undefined
      ? formatWalkingDistance(selectedResult.fromUser)
      : null;
  const areaName =
    area === 'current'
      ? '現在地'
      : area === 'map'
        ? '表示範囲'
        : area === 'spot'
          ? (data.spots.find((item) => item.id === originSpotId)?.name ??
            '選んだスポット')
          : (areas.find((item) => item.id === area)?.name ?? '栄');
  const filtered = !isDefaultFilters(filters);
  const walking = selectedResult
    ? mapLinks(selectedResult.spot).find((link) =>
        link.label.includes('徒歩ルート'),
      )
    : undefined;

  const selectedSubmission =
    panel === 'submission'
      ? submissions.find((item) => item.id === submissionId)
      : undefined;
  // 開いていた投稿が一覧から消えた（非公開・取り消し）ときは、閉じたものとして扱う
  const openPanel: Panel =
    panel === 'submission' && !selectedSubmission ? 'closed' : panel;
  const activePanel =
    data.status === 'error' && openPanel === 'closed' ? 'results' : openPanel;
  // newListSize が読む値（上の ref と同じく、画面の更新と同時に書く）
  useLayoutEffect(() => {
    listInputsRef.current = {
      shown: activePanel === 'results',
      status: data.status,
      spots: data.spots,
      filters,
      today,
    };
  });

  /**
   * 現在地の近く（既定の半径）に登録が無いとき、半径を widerRadius まで広げた件数。
   * null は、その案内を出さないとき（絞り込みあり、ほかの起点、スポットの登録が0件など）
   */
  const widerCount =
    data.status === 'ready' &&
    data.spots.length > 0 &&
    area === 'current' &&
    !filtered &&
    results.length === 0
      ? searchSpots(
          data.spots,
          origin,
          { ...defaultFilters, radius: widerRadius },
          today,
        ).length
      : null;

  /**
   * 実際に描いているパネル。activePanel が 'place' でも、スポットが結果に無ければ描かない。
   * 同時に描くのは1つだけ。
   */
  const renderedPanel: Exclude<Panel, 'closed'> | null =
    activePanel === 'results'
      ? 'results'
      : activePanel === 'place' && selectedResult
        ? 'place'
        : selectedSubmission
          ? 'submission'
          : activePanel === 'info'
            ? 'info'
            : null;

  // URLへの反映（I-22）：実際に描いている詳細パネルのスポットを spot に書き、閉じたら外す。
  // 履歴は増やさない（replaceState）。書くのはスポットIDだけで、ほかのクエリとハッシュは変えない。
  // 利用者の投稿・一覧・情報パネルでは spot を付けない。読み込み中・失敗の間は触らない。
  const shownSpotId = renderedPanel === 'place' ? selectedId : null;
  function writeSpotParam(id: string | null): void {
    const next = withSpotParam(window.location.href, id);
    if (next !== window.location.href)
      window.history.replaceState(window.history.state, '', next);
  }
  useEffect(() => {
    if (linkSettled) writeSpotParam(shownSpotId);
  });
  // 戻る・進むでURLが変わったら読み直す。spot があればそのスポットを開き、無ければ詳細を閉じる
  const handlePopState = useRef<() => void>(() => undefined);
  useEffect(() => {
    handlePopState.current = () => {
      const link = readSpotParam(window.location.search);
      if (!linkSettled) {
        // 読み込みが終わっていなければ、終わったときに処理する
        setPendingLink(link);
        return;
      }
      // ページ内リンク（「地図へスキップ」）を押しても popstate が届く。URLの spot が
      // いま描いているスポットと同じなら何もしない（展開・起点・現在地の追従を変えない）
      if (link.kind === 'spot' && link.id === shownSpotId) return;
      const spot = findLinkedSpot(link, data.spots);
      // 起点をそのスポットへ移しても、いまの絞り込みで結果に入らなければ詳細を描けない
      const drawable = spot !== undefined && drawableAsOrigin(spot);
      if (!drawable && panel === 'place') closePanel();
      // 描けないスポットは開かない（選択と共有URLの印だけが残り、現在地で起点が動かなくなるため）。
      // 絞り込みは変えない。詳細を出していなければ画面が変わらず「URLへの反映」が走らないので、
      // spot はここで外す
      if (spot && !drawable) {
        writeSpotParam(null);
        return;
      }
      applySpotLink(link, data.spots);
    };
  });
  useEffect(() => {
    const listener = (): void => handlePopState.current();
    window.addEventListener('popstate', listener);
    return () => window.removeEventListener('popstate', listener);
  }, []);

  const panelRef = useRef<HTMLElement | null>(null);
  const listButtonRef = useRef<HTMLButtonElement | null>(null);
  const infoButtonRef = useRef<HTMLButtonElement | null>(null);
  const accountButtonRef = useRef<HTMLButtonElement | null>(null);
  /**
   * パネルを開いた元（一覧ボタン・ピンなど）。× と Escape で閉じたとき、ここへフォーカスを戻す。
   * パネルは地図を操作しながら見るものなので、開いてもフォーカスは動かさず、閉じ込めない。
   */
  const panelOpener = useRef<HTMLElement | null>(null);
  const shownPanel = useRef<typeof renderedPanel>(null);
  useLayoutEffect(() => {
    const previous = shownPanel.current;
    shownPanel.current = renderedPanel;
    if (!renderedPanel || renderedPanel === previous) return;
    const active = document.activeElement;
    const lost = !active || active === document.body;
    // 描いていない状態から出たときだけ、開いた元を覚え直す（パネル同士の切り替えでは覚えたまま）
    if (!previous)
      panelOpener.current =
        !lost &&
        active instanceof HTMLElement &&
        !panelRef.current?.contains(active)
          ? active
          : null;
    // 開いた元（一覧のカード・検索の候補・「このエリアを検索」・保存済みのシート）が消えて
    // フォーカスが body に落ちたときだけ、パネルの見出しへ移す。ほかの要素にあるときは奪わない。
    // 読み込みの失敗で自動で出した結果パネル（panel は 'closed'）では動かさない。
    if (lost && panel !== 'closed')
      panelRef.current
        ?.querySelector<HTMLElement>('h2[tabindex="-1"]')
        ?.focus({ preventScroll: true });
  }, [renderedPanel, panel]);

  const { appliedLocateLift, locateCovered, locateOverPin } = useLocateLift({
    panelRef,
    listButtonRef,
    renderedPanel,
    expanded,
    mapCenter,
    results,
    submissions,
  });

  const searchHereRef = useRef<HTMLButtonElement | null>(null);
  /** 画面の下の安全域を測る見えない要素（高さ＝env(safe-area-inset-bottom)） */
  const safeAreaRef = useRef<HTMLDivElement | null>(null);
  const noticeId = notice?.id ?? null;
  const searchHereShown = pendingViewport !== null;
  /**
   * 一覧のシートを full で描いている間、シートに覆われる一覧ボタンと「このエリアを検索」に付けるクラス。
   * CSS は 799px 以下だけ（PC では効かない）。アカウントと「使い方・情報」はシートより上にあるので付けない。
   */
  const fullSheetCovers =
    renderedPanel === 'results' && sheetExtent === 'full'
      ? styles.coveredByFullSheet
      : '';
  const resumeShown = Boolean(draftWaiting && mapCenter && !preview);
  // スマホ幅で、描いているパネルに完全に覆われた部品（data-sheet-coverable）を描かず・フォーカスさせない。
  // パネルの種類・大きさ、「このエリアを検索」「投稿の続きを書く」の出し入れ、現在地ボタンの持ち上げの高さ
  // が変わったら測り直す。高さは px で渡す：シートの大きさが変わると、フック（useSheetCover）の大きさの監視が先に測り、
  // その後で現在地ボタンが新しい高さへ動くので、高さの変化でもう一度測らないと古い位置の判定が残る
  useSheetCover(
    panelRef,
    renderedPanel === null
      ? null
      : [
          renderedPanel,
          expanded,
          sheetExtent,
          searchHereShown,
          resumeShown,
          appliedLocateLift,
        ].join('|'),
  );
  const noticeLift = useNoticeLift({
    panelRef,
    listButtonRef,
    searchHereRef,
    safeAreaRef,
    noticeId,
    renderedPanel,
    appliedLocateLift,
    searchHereShown,
    resumeShown,
  });

  function chooseArea(id: string): void {
    const next = areas.find((item) => item.id === id);
    if (!next) return;
    geo.cancel();
    // 現在地の知らせが出ていれば消す（地域を選んだので、古い情報になる）
    clearNotice('geo');
    setUserLocation(null);
    dispatch({
      type: 'chooseArea',
      id,
      origin: next,
      // スマホ幅で一覧を新しく開くときは小さい表示（peek）にし、地図の合わせ込みで近いピンが見えるようにする
      // （2026-12-11。一覧が開いていたら大きさを変えない。読み込みの失敗で出ている一覧も含む）
      peek: activePanel !== 'results' && isPhoneWidth(),
    });
  }
  function updateFilters(next: Filters): void {
    // 絞り込みが変わったら、「外しました」の知らせは古い情報になる
    clearNotice('unfiltered');
    setFilters(next);
    dispatch({ type: 'filtersChanged', closePlace: panel === 'place' });
  }
  function selectSpot(id: string): void {
    dispatch({ type: 'selectSpot', id });
  }
  function selectSubmission(id: string): void {
    dispatch({ type: 'selectSubmission' });
    setSubmissionId(id);
  }
  function openResults(): void {
    dispatch({ type: 'openResults' });
  }
  /**
   * 名前で選んだスポット（検索候補・Enter・検索履歴・保存済み）を、起点にして必ず開く。
   * いまの絞り込みに合わないときだけ、検索語と半径以外の絞り込みを既定へ戻して知らせる
   * （残すと、詳細も一覧も出ない画面になる）。共有URL・戻る進むは、絞り込みを残す別の決まり。
   */
  function chooseSuggestion(spot: Spot): void {
    const kept: Filters = {
      ...filters,
      query: spot.name,
      radius: Math.max(filters.radius, 10000),
    };
    const matches = searchSpots(data.spots, spot, kept, today).some(
      (result) => result.spot.id === spot.id,
    );
    if (matches) {
      // 前に選んだスポットのときの知らせが残っていれば消す（今回は絞り込みを外していない）
      clearNotice('unfiltered');
      setFilters(kept);
    } else {
      setFilters({ ...defaultFilters, query: kept.query, radius: kept.radius });
      // 結果（詳細が開き、絞り込みが外れた）が画面に見えているので、自動で消す
      showNotice('絞り込みを外して表示しました', {
        kind: 'unfiltered',
        autoDismiss: true,
      });
    }
    dispatch({ type: 'openSpotAsOrigin', spot });
  }
  function searchHere(): void {
    if (!pendingViewport) return;
    dispatch({ type: 'searchHere', viewport: pendingViewport });
  }
  function extendResults(): void {
    dispatch({ type: 'extendSheet' });
  }
  function reduceResults(): void {
    if (sheetExtent === 'full')
      dispatch({ type: 'shrinkSheet', extent: 'half' });
    else if (sheetExtent === 'half')
      dispatch({ type: 'shrinkSheet', extent: 'peek' });
    else closePanel();
  }
  function reducePlace(): void {
    if (expanded) setExpanded(false);
    else closePanel();
  }
  function retrySpots(): void {
    dispatch({ type: 'retrySpots' });
    data.retry();
  }
  function closePanel(): void {
    dispatch({ type: 'closePanel' });
  }
  /**
   * × や Escape で利用者がパネルを閉じる。開いた元がまだあれば、そこへフォーカスを戻す。
   * 絞り込みの変更など、ほかの経路で閉じるときは closePanel だけを使い、フォーカスを動かさない。
   */
  function dismissPanel(): void {
    const closing = shownPanel.current;
    // 一覧の full の間は戻り先の一覧ボタンを隠している。閉じた描画を先に反映し、
    // 隠すのが解けてからフォーカスを戻す（隠れたままだと focus() が効かず body に落ちる）
    flushSync(closePanel);
    const opener = panelOpener.current;
    panelOpener.current = null;
    const target =
      (opener && findOpener(opener)) ??
      (closing ? panelFallback(closing) : null);
    // 読み込みの失敗中は閉じても一覧が自動で残り、full のままなら一覧ボタンも隠れたまま。
    // 戻り先が見えないときは、残っているパネルの見出しへ移す（body に落とさない）
    // 隠すのは visibility: hidden なので、visibilityProperty を付けて確かめる
    if (target?.checkVisibility?.({ visibilityProperty: true }) === false) {
      panelRef.current
        ?.querySelector<HTMLElement>('h2[tabindex="-1"]')
        ?.focus({ preventScroll: true });
      return;
    }
    target?.focus({ preventScroll: true });
  }
  /**
   * 開いた元がまだあればそれを、ピンが作り直されていれば（現在地の更新などで全ピンを作り直す）
   * 同じスポット・投稿の新しいピンを返す。
   */
  function findOpener(opener: HTMLElement): HTMLElement | null {
    if (opener.isConnected) return opener;
    const { spotId, submissionId } = opener.dataset;
    const [attribute, id] = spotId
      ? (['data-spot-id', spotId] as const)
      : submissionId
        ? (['data-submission-id', submissionId] as const)
        : [null, null];
    if (!attribute) return null;
    return (
      Array.from(document.querySelectorAll<HTMLElement>(`[${attribute}]`)).find(
        (element) => element.getAttribute(attribute) === id,
      ) ?? null
    );
  }
  /** 開いた元が無いときの戻り先（パネルごとに決める） */
  function panelFallback(kind: Exclude<Panel, 'closed'>): HTMLElement | null {
    if (kind === 'info') return infoButtonRef.current;
    // 地図の入れ物は、MapLibre がキーボード操作用に Tab で移れるようにしている canvas。
    // 地図を読み込めなかったときは一覧ボタンへ戻す
    const mapTarget = document.querySelector<HTMLElement>(
      '#spot-map .maplibregl-canvas[tabindex="0"]',
    );
    if (kind === 'submission') return mapTarget ?? listButtonRef.current;
    return listButtonRef.current ?? mapTarget;
  }
  function handlePanelKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.defaultPrevented || !isPlainEscape(event)) return;
    // 入力欄の Escape では閉じない（口コミの書きかけを消さない）
    if (
      event.target instanceof Element &&
      event.target.closest('input, textarea, select')
    )
      return;
    event.preventDefault();
    dismissPanel();
  }
  function openSelectedInList(): void {
    if (!selectedId) return;
    openResults();
    requestAnimationFrame(() => {
      const card = document.getElementById(`spot-${selectedId}`);
      card?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      card?.querySelector('button')?.focus({ preventScroll: true });
    });
  }
  function handleDockTab(tab: DockTab): void {
    dispatch({ type: 'locateSuperseded', by: 'screen' });
    setActiveDockTab(tab);
    if (tab === 'saved') {
      setSavedOpen(true);
      return;
    }
    setPreview(null);
    setDraftWaiting(false);
    // 目印を消した後でも、地図を動かしていなければ、ほかの人の投稿の場所では送らせない
    const onPreviewed = Boolean(
      mapCenter &&
      previewedAt.current &&
      distanceMeters(mapCenter, previewedAt.current) <= NEAR_PREVIEWED_METERS,
    );
    setSubmitOnPreview(onPreviewed);
    setSubmitCenter(onPreviewed ? null : mapCenter);
    setSubmitOpen(true);
    // 投稿にはログインが必要なので、まだ確かめていなければここで確かめる
    if (auth === null) checkAuth('loading');
  }
  function closeSubmit(): void {
    setSubmitOpen(false);
    setActiveDockTab(null);
    setDraftWaiting(hasSubmitDraft());
  }
  function reloadSubmissions(): void {
    void fetchPublishedSubmissions(true).then(setSubmissions);
  }
  function dockButton(tab: DockTab): HTMLElement | null {
    return document.querySelector<HTMLElement>(`[data-dock-tab="${tab}"]`);
  }
  function closeSaved(): void {
    setSavedOpen(false);
    setActiveDockTab(null);
  }
  function toggleFavorite(spotId: string): void {
    void favorites.toggle(spotId).then((error) => {
      if (error) showNotice(error);
    });
  }
  /**
   * スポットの共有（I-22）。共有するのはスポット名と `/?spot=<ID>` のURLだけで、
   * 現在地・起点・絞り込みは含めない。
   */
  async function shareSpot(spot: Spot): Promise<void> {
    const url = buildShareUrl(window.location.origin, spot.id);
    const failed =
      'リンクをコピーできませんでした。アドレスバーのURLを共有してください';
    if (!url) {
      showNotice(failed);
      return;
    }
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: spot.name, url });
        return;
      } catch (error) {
        // 利用者が共有をやめたとき（AbortError）と、共有シートを開いている間の
        // 二度押し（InvalidStateError）は何も出さない
        const name = (error as { name?: unknown } | null)?.name;
        if (name === 'AbortError' || name === 'InvalidStateError') return;
        // それ以外の失敗は、下のコピーを試す
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      // 成功の確認だけなので、自動で消す
      showNotice('リンクをコピーしました', { autoDismiss: true });
    } catch {
      // クリップボードが無い・許可されていない
      showNotice(failed);
    }
  }
  /**
   * 知らせが無くなるとき、フォーカスの戻り先が無い場合の行き先。
   * モーダルのシートを開いている間は、外の画面が inert でフォーカスを受けられないので、
   * いちばん手前のシートの見出し（シートを開いたときにフォーカスが行く要素）。無ければ「スポット一覧を開く」。
   */
  function noticeFallbackFocus(): HTMLElement | null {
    const dialog = Array.from(
      document.querySelectorAll<HTMLElement>('[role="dialog"]'),
    ).at(-1);
    if (!dialog) return listButtonRef.current;
    const labelId = dialog.getAttribute('aria-labelledby');
    const label = labelId ? document.getElementById(labelId) : null;
    return label && dialog.contains(label) ? label : dialog;
  }
  function handleLocateReturn(): void {
    // 右下の現在地ボタンと検索条件の「現在地から探す」は、利用者が現在地へ戻る操作なので、
    // 起点として開いたスポットの詳細を出していても現在地を優先する。
    // 現在地が分かっていれば、その場で近い順の一覧を開く（取り直しを待たない）。
    // flushSync は、取得の結果がすぐ届いても handleLocated が新しい状態を読めるようにするため
    flushSync(() =>
      dispatch({
        type: 'returnToLocation',
        point: userLocation,
        openList: userLocation ? newListSize(userLocation) : null,
      }),
    );
    // 取得中なら、進行中の取得に「一覧を開く」を載せるだけにする（二重に始めない）
    if (!geo.pending) geo.locate();
  }

  return (
    <main className={styles.shell}>
      <a className="skipLink" href="#spot-map">
        地図へスキップ
      </a>
      <h1 className="srOnly">LeSpot — 名古屋の休憩スポットマップ</h1>
      <section
        className={styles.mapStage}
        id="spot-map"
        aria-label="休憩スポットの地図"
      >
        <MapBoundary>
          <Suspense
            fallback={<StatusPanel level={2} title="地図を準備しています…" />}
          >
            <MapView
              results={results}
              origin={origin}
              userLocation={userLocation}
              selected={selectedId}
              onSelect={selectSpot}
              onViewportChange={handleViewportChange}
              cameraKey={cameraKey}
              cameraFit={cameraFit}
              fitAvoidPanel={activePanel === 'results'}
              fitReady={linkSettled}
              submissions={submissions}
              selectedSubmission={selectedSubmission?.id ?? null}
              onSelectSubmission={selectSubmission}
              onCenterChange={setMapCenter}
              preview={preview}
            />
          </Suspense>
        </MapBoundary>
        {draftWaiting && mapCenter && !preview && (
          // 書きかけの投稿がどこに投稿されるか（地図の中心）を示す飾り
          <span className={styles.submitCrosshair} aria-hidden="true" />
        )}
      </section>

      {draftWaiting && mapCenter && !preview && (
        <button
          className={styles.submitHere}
          type="button"
          data-submit-resume=""
          data-sheet-coverable=""
          onClick={() => handleDockTab('post')}
        >
          投稿の続きを書く
        </button>
      )}

      {pendingViewport && (
        <button
          ref={searchHereRef}
          className={`${styles.searchHere} ${fullSheetCovers}`}
          type="button"
          data-sheet-coverable=""
          onClick={searchHere}
        >
          <Icon name="search" size={16} />
          このエリアを検索
        </button>
      )}

      {/* マップ上部は現在のデザイン・構成を維持 */}
      <div className={styles.searchDock}>
        <SearchControls
          area={area}
          chooseArea={chooseArea}
          filters={filters}
          setFilters={updateFilters}
          onResetFilters={() => updateFilters({ ...defaultFilters })}
          resultCount={results.length}
          geo={geo}
          onLocate={handleLocateReturn}
          onShowResults={openResults}
          spots={data.spots}
          onChooseSuggestion={chooseSuggestion}
        />
      </div>

      {/* 右上ユーティリティ（アカウント + 使い方・情報ボタン + スポット一覧クイックアクセス） */}
      <div className={styles.utilityDock}>
        <button
          ref={accountButtonRef}
          className={styles.accountButton}
          type="button"
          data-sheet-coverable=""
          aria-label="アカウント"
          title="アカウント"
          onClick={openAccount}
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="11" fill="#e8ecef" />
            <circle cx="12" cy="9.2" r="3.6" fill="#707b80" />
            <path
              d="M5.6 19.2c1.4-2.8 3.7-4.2 6.4-4.2s5 1.4 6.4 4.2a10.9 10.9 0 0 1-12.8 0Z"
              fill="#707b80"
            />
          </svg>
        </button>
        <button
          ref={infoButtonRef}
          className={styles.utilityButton}
          type="button"
          data-sheet-coverable=""
          aria-label="使い方・情報"
          title="使い方・情報"
          aria-pressed={activePanel === 'info'}
          onClick={() =>
            dispatch({ type: 'setInfoOpen', open: activePanel !== 'info' })
          }
        >
          i
        </button>
        <button
          ref={listButtonRef}
          className={`${styles.railIconButton} ${activePanel === 'results' ? styles.railIconActive : ''} ${fullSheetCovers}`}
          type="button"
          data-sheet-coverable=""
          // 見えている件数を名前にも含める（表示と読み上げを一致させる）
          aria-label={
            data.status === 'ready'
              ? `スポット一覧を開く（${results.length}件）`
              : 'スポット一覧を開く'
          }
          aria-pressed={activePanel === 'results'}
          title="スポット一覧"
          onClick={() =>
            activePanel === 'results' ? closePanel() : openResults()
          }
        >
          <svg
            width="21"
            height="21"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M8 6h13M8 12h13M8 18h13" />
            <circle cx="4" cy="6" r="1.2" fill="currentColor" stroke="none" />
            <circle cx="4" cy="12" r="1.2" fill="currentColor" stroke="none" />
            <circle cx="4" cy="18" r="1.2" fill="currentColor" stroke="none" />
          </svg>
          {data.status === 'ready' && (
            // 件数は飾りとして描く（文字として置くと、ボタンの名前と表示が食い違う扱いになる）。
            // 読み上げには aria-label の件数を使う。
            <span
              className={styles.railCount}
              data-count={results.length}
              aria-hidden="true"
            />
          )}
        </button>
      </div>

      {/* 知らせ（トースト）。下のドックの上に出すので、DOM の順もドックの直前に置く。
          モーダルのシートが inert にしないよう、role="status" の要素をここへ直接描く */}
      <NoticeBar
        notice={notice}
        onDismiss={() => clearNotice()}
        fallbackFocus={noticeFallbackFocus}
        lift={noticeLift}
      />
      {/* 知らせの既定の位置を求めるために、画面の下の安全域の高さだけを持つ見えない要素 */}
      <div
        ref={safeAreaRef}
        className={styles.safeAreaProbe}
        data-safe-area-bottom=""
        aria-hidden="true"
      />

      {/* whoo風 下部2ボタン（左から「投稿」「保存済みの場所」）+ 右下現在地ボタン */}
      <WhooBottomDock
        activeTab={activeDockTab}
        onSelectTab={handleDockTab}
        savedCount={favorites.ids.length}
        onLocate={handleLocateReturn}
        geoPending={geo.pending}
        geoActive={hasUserLocation}
        geoMessage={notice ? null : geo.message}
        locateLift={appliedLocateLift}
        locateCovered={
          (renderedPanel === 'results' && locateCovered) ||
          (appliedLocateLift !== null && locateOverPin)
        }
      />

      {activePanel === 'results' && (
        <ResultsPanel
          panelRef={panelRef}
          sheetExtent={sheetExtent}
          onKeyDown={handlePanelKeyDown}
          onGripUp={extendResults}
          onGripDown={reduceResults}
          data={data}
          results={results}
          areaName={areaName}
          onClose={dismissPanel}
          filtered={filtered}
          widerCount={widerCount}
          onWiden={() => setFilters({ ...defaultFilters, radius: widerRadius })}
          onChooseSakae={() => chooseArea('sakae')}
          onClearNotice={clearNotice}
          onFiltersChange={setFilters}
          onClearSelection={clearSelection}
          onRetry={retrySpots}
          selectedId={selectedId}
          onSelectSpot={selectSpot}
          today={today}
          hasUserLocation={hasUserLocation}
          originIsUser={originIsUser}
        />
      )}

      {activePanel === 'place' && selectedResult && (
        <PlacePanel
          panelRef={panelRef}
          expanded={expanded}
          onExpandedChange={setExpanded}
          onKeyDown={handlePanelKeyDown}
          onGripDown={reducePlace}
          selectedResult={selectedResult}
          selectedWalkingLabel={selectedWalkingLabel}
          selectedKeyBadges={selectedKeyBadges}
          selectedAmenityTags={selectedAmenityTags}
          onClose={dismissPanel}
          walking={walking}
          favorites={favorites}
          onToggleFavorite={toggleFavorite}
          onShare={shareSpot}
          onOpenInList={openSelectedInList}
          hasUserLocation={hasUserLocation}
          today={today}
          signedIn={signedIn}
          auth={auth}
          onRequestLogin={openAccount}
        />
      )}

      {selectedSubmission && (
        <SubmissionPanel
          panelRef={panelRef}
          onKeyDown={handlePanelKeyDown}
          onClose={dismissPanel}
          selectedSubmission={selectedSubmission}
          signedIn={signedIn}
          onSubmissionsChange={setSubmissions}
          onHiddenClose={closePanel}
        />
      )}

      {activePanel === 'info' && (
        <InfoPanel
          panelRef={panelRef}
          onKeyDown={handlePanelKeyDown}
          onClose={dismissPanel}
        />
      )}

      {accountOpen && auth && (
        <AccountSheet
          state={auth}
          onClose={() => setAccountOpen(false)}
          onSignedOut={reloadAccount}
        />
      )}

      {savedOpen && (
        <SavedSheet
          spots={data.spots}
          savedIds={favorites.ids}
          signedIn={signedIn}
          onSelect={(spotId) => {
            const spot = data.spots.find((item) => item.id === spotId);
            closeSaved();
            if (spot) chooseSuggestion(spot);
          }}
          onRemove={toggleFavorite}
          onClose={closeSaved}
          fallbackFocus={() => dockButton('saved')}
        />
      )}

      {submitOpen && (
        <SubmitSheet
          auth={auth}
          center={submitCenter}
          // 現在地はメモリの中の値と比べるだけ（保存も送信もしない）
          centerIsCurrentLocation={Boolean(
            userLocation &&
            submitCenter &&
            distanceMeters(userLocation, submitCenter) <=
              NEAR_CURRENT_LOCATION_METERS,
          )}
          openedOnPreview={submitOnPreview}
          // 「投稿の続きを書く」から開くとそのボタンは消えるので、閉じたら出し直したボタンか「投稿」へ戻す
          fallbackFocus={() =>
            document.querySelector<HTMLElement>('[data-submit-resume]') ??
            dockButton('post')
          }
          onRequestLogin={() => {
            closeSubmit();
            openAccount();
          }}
          onShowOnMap={(item) => {
            closeSubmit();
            closePanel();
            // 現在地を待つ間でも、届いた現在地で地図を目印から動かさない
            dispatch({ type: 'locateSuperseded', by: 'target' });
            previewedAt.current = { lat: item.lat, lon: item.lon };
            setPreview(previewedAt.current);
            showNotice(
              '目印を出しました。投稿するときは、地図を動かしてから「投稿」を開いてください',
            );
          }}
          onPublishedChange={reloadSubmissions}
          onClose={closeSubmit}
        />
      )}
    </main>
  );
}

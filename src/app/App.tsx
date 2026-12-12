import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { areas, categories, defaultFilters } from '../lib/config';
import {
  searchSpots,
  distanceMeters,
  formatWalkingDistance,
  getExtraAmenityTags,
  getKeyBadges,
  type Filters,
} from '../lib/search';
import { mapLinks } from '../lib/mapLinks';
import type { Coordinates, Spot } from '../lib/validation';
import { isSpotInViewport, type MapViewport } from '../lib/mapViewport';
import { boxesOverlap } from '../lib/boxOverlap';
import {
  buildShareUrl,
  readSpotParam,
  withSpotParam,
  type SpotLink,
} from '../lib/spotLink';
import { useSpots } from '../hooks/useSpots';
import { useGeolocation, type LocatedPoint } from '../hooks/useGeolocation';
import { useSheetCover } from '../hooks/useSheetCover';
import { SearchControls } from '../components/search/SearchControls';
import { KeyBadges } from '../components/spots/KeyBadges';
import { SpotList } from '../components/spots/SpotList';
import { SpotCard } from '../components/spots/SpotCard';
import { StatusPanel } from '../components/ui/StatusPanel';
import { MapBoundary } from '../components/ui/MapBoundary';
import { SheetGrip } from '../components/ui/SheetGrip';
import { NoticeBar, type Notice } from '../components/ui/NoticeBar';
import { PinLegend } from '../components/map/PinLegend';
import {
  WhooBottomDock,
  type DockTab,
} from '../components/dock/WhooBottomDock';
import { AccountSheet } from '../components/sheets/AccountSheet';
import { SavedSheet } from '../components/sheets/SavedSheet';
import { hasSubmitDraft, SubmitSheet } from '../components/sheets/SubmitSheet';
import { SubmissionDetail } from '../components/spots/SubmissionDetail';
import { fetchPublishedSubmissions } from '../lib/submissionApi';
import type { PublicSubmission } from '../lib/submissionRules';
import { useFavorites } from '../hooks/useFavorites';
import { isPlainEscape } from '../hooks/useModalSheet';
import {
  hasSignInHint,
  loadAuthState,
  type AuthState,
} from '../lib/authClient';
import styles from './App.module.css';

const MapView = lazy(() => import('../components/map/MapView'));
/** 仮：投稿の場所が現在地からこの距離以内なら、公開してよいかをもう一度確かめる */
const NEAR_CURRENT_LOCATION_METERS = 30;
/**
 * 仮：投稿シートを開くときの地図の中心が、「地図で見る」で目印を出した投稿の場所から
 * この距離以内なら、その中心では投稿させない（ほかの人の投稿の場所で送らないため）
 */
const NEAR_PREVIEWED_METERS = 10;
/** 持ち上げた現在地ボタンの下端と、詳細のシートの上端のあいだ（px） */
const LOCATE_LIFT_GAP = 12;
/** 持ち上げた現在地ボタンの上端と、右上の列のいちばん下のボタンのあいだに要る最小の間（px） */
const LOCATE_LIFT_CLEARANCE = 8;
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
/** スマホ幅の知らせの既定の位置：下端は画面の下から max(この px, 安全域)＋NOTICE_DEFAULT_RAISE（CSS と同じ式） */
const NOTICE_DEFAULT_INSET = 12;
/** 同じく、上の max に足す px（12＋134＝146px） */
const NOTICE_DEFAULT_RAISE = 134;
/** シートの上端の帯（つまみ・見出し・×）のすぐ下に置く知らせの上端と、帯の下端のあいだ（px） */
const NOTICE_BAND_GAP = 8;
/** 帯の下に置く知らせの下端と、パネルの下端・画面の下端（安全域を含む）のあいだに要る最小の間（px） */
const NOTICE_BOTTOM_CLEARANCE = 8;
/**
 * 知らせの種類。種類ごとに消す判断に使う（文の比較はしない）。
 * unfiltered：名前で選んだスポットのために絞り込みを外した／geo：現在地／other：それ以外
 */
type NoticeKind = 'unfiltered' | 'geo' | 'other';
interface AppNotice extends Notice {
  kind: NoticeKind;
}
type Panel = 'closed' | 'results' | 'place' | 'info' | 'submission';

/** スマホ幅で、知らせをシートの上端の帯に重ねないための置き場所の候補（liftClearOfSheetTop の結果） */
interface SheetTopPlaces {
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
function liftClearOfSheetTop(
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
function chooseClearOfSheetTop(
  places: SheetTopPlaces,
  above: number | undefined,
): number | null {
  if (places.defaultClear) return null;
  return places.below ?? above ?? places.belowTight ?? null;
}

export default function App() {
  const data = useSpots();
  /** 起点の種類：地域のID（sakae など）／'current'（現在地）／'map'（表示範囲）／'spot'（スポット） */
  const [area, setArea] = useState('sakae');
  /** 起点の種類が 'spot' のときの、起点にしたスポットのID（見出しに名前を出す）。メモリだけに持つ */
  const [originSpotId, setOriginSpotId] = useState<string | null>(null);
  const [origin, setOrigin] = useState<Coordinates>(areas[0]);
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [selected, setSelected] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>('closed');
  const [expanded, setExpanded] = useState(false);
  const [sheetExtent, setSheetExtent] = useState<'peek' | 'half' | 'full'>(
    'half',
  );
  const [mapBounds, setMapBounds] = useState<MapViewport | null>(null);
  const [pendingViewport, setPendingViewport] = useState<MapViewport | null>(
    null,
  );
  const [cameraKey, setCameraKey] = useState(0);
  /**
   * cameraKey で動かすとき、起点を中心に近いピンが入るズームにするか（現在地・地域は true）。
   * スポットへ動かすとき（共有URL・検索候補・保存済み）は false でズーム16
   */
  const [cameraFit, setCameraFit] = useState(true);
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
  const [auth, setAuth] = useState<AuthState | null>(null);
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
  /**
   * 起点として開いたスポット（共有URL・検索候補・保存済み）。
   * その詳細を出している間は、現在地の取得で起点・カメラ・選択を変えない
   */
  const [anchoredId, setAnchoredId] = useState<string | null>(null);
  const anchoredOpen =
    anchoredId !== null && selected === anchoredId && panel === 'place';
  // ほかのスポットを開く・閉じるなどで、起点として開いた詳細でなくなったら、ふつうの動きへ戻す
  if (anchoredId !== null && !anchoredOpen) setAnchoredId(null);
  /**
   * 現在地のコールバックが読む、いまの anchoredOpen と起点の種類。画面の更新と同時に書く（useLayoutEffect）。
   * コールバックに閉じ込めた値だと、詳細を開いた直後に届いた現在地が古い値を見て詳細を閉じてしまう。
   */
  const anchoredOpenRef = useRef(false);
  const areaRef = useRef(area);
  useLayoutEffect(() => {
    anchoredOpenRef.current = anchoredOpen;
    areaRef.current = area;
  });
  const today = new Date().toISOString().slice(0, 10);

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
    setOrigin({ lat: spot.lat, lon: spot.lon });
    setArea('spot');
    setOriginSpotId(spot.id);
    setMapBounds(null);
    setPendingViewport(null);
    setCameraKey((n) => n + 1);
    setCameraFit(false);
    setSelected(spot.id);
    setExpanded(false);
    setPanel('place');
    setAnchoredId(spot.id);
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

  useEffect(() => {
    let cancelled = false;
    void fetchPublishedSubmissions().then((list) => {
      if (!cancelled) setSubmissions(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hasSignInHint()) return;
    let cancelled = false;
    void loadAuthState().then((state) => {
      if (!cancelled) setAuth(state);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function openAccount(): void {
    setAccountOpen(true);
    // ログイン中は表示を変えずに確かめ直す。いったん「確認中」に戻すと、
    // お気に入りが端末内の分に戻り、アカウントの一覧をもう一度読みに行ってしまう。
    setAuth((current) =>
      current?.status === 'signedIn' ? current : { status: 'loading' },
    );
    void loadAuthState().then(setAuth);
  }

  function reloadAccount(): void {
    setAuth({ status: 'loading' });
    void loadAuthState().then(setAuth);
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
    // 継続更新は、起点の種類が「現在地」のときだけ起点を動かす
    // （利用者が選んだ地域・表示範囲・スポットの起点を、勝手に現在地へ変えない）
    if (!meta.shouldFocusCamera && areaRef.current !== 'current') return;
    setOrigin({ lat: point.lat, lon: point.lon });
    setArea('current');
    if (meta.shouldFocusCamera) {
      setCameraKey((n) => n + 1);
      setCameraFit(true);
      setMapBounds(null);
      setPendingViewport(null);
      setSelected(null);
    }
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
  const filtered =
    filters.query !== defaultFilters.query ||
    filters.category !== defaultFilters.category ||
    filters.radius !== defaultFilters.radius ||
    Boolean(filters.freeOnly) ||
    Boolean(filters.smokingSpace) ||
    filters.indoor !== defaultFilters.indoor ||
    filters.toilet !== defaultFilters.toilet ||
    filters.power !== defaultFilters.power ||
    filters.desk !== defaultFilters.desk ||
    filters.seatingType !== defaultFilters.seatingType ||
    filters.vendingMachine !== defaultFilters.vendingMachine ||
    (filters.seatingTypes?.length ?? 0) > 0 ||
    (filters.deskLevels?.length ?? 0) > 0 ||
    (filters.roofLevels?.length ?? 0) > 0 ||
    (filters.smokingLevels?.length ?? 0) > 0 ||
    (filters.costTiers?.length ?? 0) > 0 ||
    (filters.acLevels?.length ?? 0) > 0 ||
    (filters.wifiLevels?.length ?? 0) > 0 ||
    (filters.powerLevels?.length ?? 0) > 0 ||
    (filters.seatCapacities?.length ?? 0) > 0 ||
    (filters.smokingAreas?.length ?? 0) > 0 ||
    (filters.stayDurations?.length ?? 0) > 0;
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
  }, [liftable, renderedPanel]);

  const appliedLocateLift = liftable ? locateLift : null;
  /**
   * 持ち上げた現在地ボタンの箱に、地図のピン（スポット・利用者の投稿）のアイコンの箱が重なる間だけ true。
   * ボタンがピンを覆って、ピンを押すつもりで現在地の取得が動かないよう、locateCovered と同じく隠す。
   * 位置（locateLift）は変えない。キーボードのフォーカスがある間（:focus-visible）は隠さない。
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
      setLocateOverPin(covers && !keyboardFocused);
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
  }, [appliedLocateLift, mapCenter, results, submissions]);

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
  const [noticeLift, setNoticeLift] = useState<number | null>(null);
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
  // が変わったら測り直す。高さは px で渡す：シートの大きさが変わると、フックの ResizeObserver が先に測り、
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
  ]);

  function chooseArea(id: string): void {
    const next = areas.find((item) => item.id === id);
    if (!next) return;
    geo.cancel();
    // 現在地の知らせが出ていれば消す（地域を選んだので、古い情報になる）
    clearNotice('geo');
    setUserLocation(null);
    setArea(id);
    setOrigin(next);
    setMapBounds(null);
    setPendingViewport(null);
    setCameraKey((n) => n + 1);
    setCameraFit(true);
    setSelected(null);
    // スマホ幅で一覧を新しく開くときは小さい表示（peek）にし、地図の合わせ込みで近いピンが見えるようにする
    // （2026-12-11。一覧が開いていたら大きさを変えない。読み込みの失敗で出ている一覧も含む）
    if (
      activePanel !== 'results' &&
      window.matchMedia?.('(max-width: 799px)').matches
    )
      setSheetExtent('peek');
    setPanel('results');
  }
  function updateFilters(next: Filters): void {
    // 絞り込みが変わったら、「外しました」の知らせは古い情報になる
    clearNotice('unfiltered');
    setFilters(next);
    setMapBounds(null);
    setPendingViewport(null);
    if (panel === 'place') {
      setSelected(null);
      setPanel('closed');
    }
  }
  function selectSpot(id: string): void {
    setPendingViewport(null);
    setSelected(id);
    setExpanded(false);
    setPanel('place');
  }
  function selectSubmission(id: string): void {
    setPendingViewport(null);
    setSelected(null);
    setExpanded(false);
    setSubmissionId(id);
    setPanel('submission');
  }
  function openResults(): void {
    setSheetExtent('half');
    setPanel('results');
    setExpanded(false);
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
    setOrigin({ lat: spot.lat, lon: spot.lon });
    setArea('spot');
    setOriginSpotId(spot.id);
    setMapBounds(null);
    setPendingViewport(null);
    setCameraKey((n) => n + 1);
    setCameraFit(false);
    setSelected(spot.id);
    setExpanded(false);
    setPanel('place');
    setAnchoredId(spot.id);
  }
  function searchHere(): void {
    if (!pendingViewport) return;
    setOrigin(pendingViewport.center);
    setArea('map');
    setMapBounds(pendingViewport);
    setPendingViewport(null);
    setSelected(null);
    openResults();
  }
  function extendResults(): void {
    setSheetExtent((level) => (level === 'peek' ? 'half' : 'full'));
  }
  function reduceResults(): void {
    if (sheetExtent === 'full') setSheetExtent('half');
    else if (sheetExtent === 'half') setSheetExtent('peek');
    else closePanel();
  }
  function reducePlace(): void {
    if (expanded) setExpanded(false);
    else closePanel();
  }
  function retrySpots(): void {
    setPanel('results');
    data.retry();
  }
  function closePanel(): void {
    setPanel('closed');
    setSelected(null);
    setExpanded(false);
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
    if (auth === null) {
      setAuth({ status: 'loading' });
      void loadAuthState().then(setAuth);
    }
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
    // 起点として開いたスポットの詳細を出していても現在地を優先する
    setAnchoredId(null);
    if (userLocation) {
      setOrigin({ lat: userLocation.lat, lon: userLocation.lon });
      setCameraKey((n) => n + 1);
      setCameraFit(true);
      setArea('current');
      setMapBounds(null);
      setPendingViewport(null);
    }
    geo.locate();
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
              onViewportChange={setPendingViewport}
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
          onClick={() => setPanel(activePanel === 'info' ? 'closed' : 'info')}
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
        <section
          id="results"
          ref={panelRef}
          className={`${styles.overlayPanel} ${styles.resultsPanel} ${sheetExtent === 'peek' ? styles.sheetPeek : sheetExtent === 'full' ? styles.sheetFull : ''}`}
          aria-labelledby="results-title"
          onKeyDown={handlePanelKeyDown}
        >
          <SheetGrip onUp={extendResults} onDown={reduceResults} />
          <header className={styles.panelHeader}>
            <div>
              <h2 id="results-title" tabIndex={-1}>
                休憩スポット{' '}
                <span aria-live="polite">
                  {data.status === 'ready' ? `${results.length}件` : ''}
                </span>
              </h2>
              <p>{areaName}から近い順 · 直線距離</p>
            </div>
            <button
              className={styles.closeButton}
              onClick={dismissPanel}
              aria-label="結果一覧を閉じる"
            >
              ×
            </button>
          </header>
          {filtered && (
            <div className={styles.resetBar}>
              <button
                onClick={() => {
                  clearNotice('unfiltered');
                  setFilters({ ...defaultFilters });
                  setSelected(null);
                }}
              >
                絞り込みをリセット
              </button>
            </div>
          )}
          <div className={styles.scrollBody}>
            {data.status === 'loading' && (
              <StatusPanel title="スポットを読み込んでいます…" />
            )}
            {data.status === 'error' && (
              <StatusPanel error title="スポットを読み込めませんでした">
                <p>通信環境を確認し、再試行してください。</p>
                <button onClick={retrySpots}>再試行</button>
              </StatusPanel>
            )}
            {data.status === 'ready' &&
              (results.length ? (
                <SpotList
                  results={results}
                  selected={selectedId}
                  onSelect={selectSpot}
                  onShowMap={selectSpot}
                  today={today}
                  hasUserLocation={hasUserLocation}
                  sortedFromUser={originIsUser}
                />
              ) : (
                <StatusPanel
                  title={
                    data.spots.length === 0
                      ? '掲載スポットを確認中です'
                      : '条件に合うスポットが見つかりません'
                  }
                >
                  <p>地域や検索条件を変更してみてください。</p>
                  {filtered && (
                    <button
                      onClick={() => {
                        clearNotice('unfiltered');
                        setFilters({ ...defaultFilters });
                      }}
                    >
                      条件をクリア
                    </button>
                  )}
                </StatusPanel>
              ))}
          </div>
        </section>
      )}

      {activePanel === 'place' && selectedResult && (
        <section
          ref={panelRef}
          className={`${styles.overlayPanel} ${styles.placePanel} ${expanded ? styles.placeExpanded : ''}`}
          aria-labelledby="selected-place-title"
          onKeyDown={handlePanelKeyDown}
        >
          <SheetGrip onUp={() => setExpanded(true)} onDown={reducePlace} />
          <header className={styles.placeHeader}>
            <div className={styles.placeHeaderBody}>
              <h2 id="selected-place-title" tabIndex={-1}>
                {selectedResult.spot.name}
              </h2>
              <div className={styles.placeMetaRow}>
                <span>{categories[selectedResult.spot.category]}</span>
                {selectedWalkingLabel && (
                  <span className={styles.peekWalkingBadge}>
                    {selectedWalkingLabel}
                  </span>
                )}
              </div>
              <KeyBadges badges={selectedKeyBadges} />
              {selectedAmenityTags.length > 0 && (
                <ul className={styles.peekTagList} aria-label="対応設備">
                  {selectedAmenityTags.map((tag) => (
                    <li key={tag} className={styles.peekTag}>
                      {tag}
                    </li>
                  ))}
                </ul>
              )}
              <p className={styles.peekAccess}>
                {selectedResult.spot.accessNote
                  ? `📍 行き方：${selectedResult.spot.accessNote}`
                  : `📍 ${selectedResult.spot.address}`}
              </p>
            </div>
            <button
              className={styles.closeButton}
              onClick={dismissPanel}
              aria-label="スポット詳細を閉じる"
            >
              ×
            </button>
          </header>
          <div className={styles.placeActions}>
            {walking && (
              <a
                className={styles.directions}
                href={walking.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                Googleマップで徒歩ルート
                <span className="srOnly">（新しいタブ）</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              aria-expanded={expanded}
            >
              {expanded ? '詳細を閉じる' : '詳細を見る'}
            </button>
            <button
              type="button"
              aria-pressed={favorites.has(selectedResult.spot.id)}
              onClick={() => toggleFavorite(selectedResult.spot.id)}
            >
              {favorites.has(selectedResult.spot.id) ? '保存済み' : '保存'}
            </button>
            <button
              type="button"
              onClick={() => void shareSpot(selectedResult.spot)}
            >
              共有
            </button>
            <button type="button" onClick={openSelectedInList}>
              一覧で詳細を見る
            </button>
          </div>
          {expanded && (
            <div className={styles.expandedDetails}>
              <SpotCard
                result={selectedResult}
                index={results.indexOf(selectedResult)}
                selected
                mode="detail"
                hasUserLocation={hasUserLocation}
                onSelect={() => setExpanded(false)}
                onShowMap={() => setExpanded(false)}
                today={today}
                signedIn={signedIn}
                {...(auth?.status === 'signedIn'
                  ? { userName: auth.user.name }
                  : {})}
                onRequestLogin={openAccount}
              />
            </div>
          )}
        </section>
      )}

      {selectedSubmission && (
        <section
          ref={panelRef}
          className={`${styles.overlayPanel} ${styles.placePanel} ${styles.submissionPanel}`}
          aria-labelledby="selected-submission-title"
          onKeyDown={handlePanelKeyDown}
        >
          <header className={styles.placeHeader}>
            <div className={styles.placeHeaderBody}>
              <h2 id="selected-submission-title" tabIndex={-1}>
                {selectedSubmission.name}
              </h2>
              <div className={styles.placeMetaRow}>
                <span>{categories[selectedSubmission.category]}</span>
                <span>利用者の投稿</span>
              </div>
            </div>
            <button
              className={styles.closeButton}
              onClick={dismissPanel}
              aria-label="投稿の詳細を閉じる"
            >
              ×
            </button>
          </header>
          <SubmissionDetail
            key={selectedSubmission.id}
            submission={selectedSubmission}
            signedIn={signedIn}
            onHidden={(id) => {
              setSubmissions((list) => list.filter((item) => item.id !== id));
              closePanel();
            }}
          />
        </section>
      )}

      {activePanel === 'info' && (
        <aside
          ref={panelRef}
          className={`${styles.overlayPanel} ${styles.infoPanel}`}
          aria-labelledby="info-title"
          onKeyDown={handlePanelKeyDown}
        >
          <header className={styles.panelHeader}>
            <div>
              <h2 id="info-title" tabIndex={-1}>
                使い方・情報
              </h2>
              <p>名古屋の休憩できる場所を、地図と一覧で探せます</p>
            </div>
            <button
              className={styles.closeButton}
              onClick={dismissPanel}
              aria-label="情報を閉じる"
            >
              ×
            </button>
          </header>

          <div className={styles.infoScroll}>
            {/* 1. 3ステップの使い方ガイド */}
            <section
              className={styles.infoCard}
              aria-labelledby="guide-steps-title"
            >
              <h3 id="guide-steps-title" className={styles.infoSectionTitle}>
                使い方（3ステップ）
              </h3>
              <ol className={styles.stepList}>
                <li>
                  <span className={styles.stepNum}>1</span>
                  <div>
                    <strong>条件で絞る</strong>
                    <p>
                      検索欄の近くのボタン（無料・屋内・トイレ・充電など）や、検索条件（カテゴリ、屋根、電源、座れる人数など）で絞り込めます。
                    </p>
                  </div>
                </li>
                <li>
                  <span className={styles.stepNum}>2</span>
                  <div>
                    <strong>ピンを押して詳細を見る</strong>
                    <p>
                      屋根、座れる人数の目安（1〜2人／3〜5人／6〜10人／10人以上）、電源、料金を確認できます。この4つは、分かっていないとき「？」と表示します。
                    </p>
                  </div>
                </li>
                <li>
                  <span className={styles.stepNum}>3</span>
                  <div>
                    <strong>Googleマップで道順を見る</strong>
                    <p>
                      「Googleマップで徒歩ルート」を押すと、Googleマップが開き、そのスポットまでの徒歩の道順を調べられます。LeSpotからGoogleマップへ現在地は送りません。
                    </p>
                  </div>
                </li>
              </ol>
            </section>

            {/* 地図のピンの見方（地図にスポット名を出さないため、記号と色の意味を伝える） */}
            <section
              className={styles.infoCard}
              aria-labelledby="pin-legend-title"
            >
              <h3 id="pin-legend-title" className={styles.infoSectionTitle}>
                地図のピンの見方
              </h3>
              <PinLegend />
            </section>

            {/* 2. ホーム画面に追加する手順ガイド（補助導線） */}
            <section
              className={styles.infoCard}
              aria-labelledby="homescreen-title"
            >
              <h3 id="homescreen-title" className={styles.infoSectionTitle}>
                スマホのホーム画面に追加する手順
              </h3>
              <div className={styles.homeGuideGrid}>
                <div className={styles.homeGuideItem}>
                  <strong>iPhone（Safari）</strong>
                  <p>
                    画面下の共有ボタン「□↑」をタップ →「ホーム画面に追加」を選択
                  </p>
                </div>
                <div className={styles.homeGuideItem}>
                  <strong>Android（Chrome）</strong>
                  <p>右上のメニュー「⋮」をタップ →「ホーム画面に追加」を選択</p>
                </div>
              </div>
            </section>

            {/* 3. このアプリについて・運営者向けリンク */}
            <section
              className={styles.infoFooterSection}
              aria-labelledby="about-app-title"
            >
              <h3 id="about-app-title" className={styles.infoSectionTitle}>
                このアプリについて
              </h3>
              <p>
                距離は直線距離です。ピンは施設の代表位置、または個別のベンチの記録上の位置です。利用者の投稿のピンは、投稿した人が選んだ位置です。入口・休憩席・空席・営業状況を保証しません。出典・確認日は各スポットの詳細で確認できます。
              </p>
              <p>
                現在地は許可した場合だけ取得し、保存しません。現在地の座標を自動で送信することはありません。地図を表示すると、表示している範囲（現在地を表示しているときは、その周辺）とIPアドレスがOpenFreeMapに伝わります。スポットを投稿するときは、地図の中心の位置が送られます。現在地を地図の中心に表示したまま投稿すると、その位置が投稿の場所として保存され、公開されます。
              </p>

              <div className={styles.operatorLinks}>
                <a href="/terms.html">利用規約</a>
                <a href="/privacy.html">プライバシーポリシー</a>
                <a href="/admin.html">運営者向け管理</a>
              </div>
            </section>
          </div>
        </aside>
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

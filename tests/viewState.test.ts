import { describe, expect, it } from 'vitest';
import { areas } from '../src/lib/config';
import type { MapViewport } from '../src/lib/mapViewport';
import {
  initialViewState,
  viewReducer,
  type ViewAction,
  type ViewState,
} from '../src/app/viewState';

const spot = { id: 'test-spot', lat: 35.18, lon: 136.9 };
const point = { lat: 35.16, lon: 136.91 };
const viewport: MapViewport = {
  center: { lat: 35.17, lon: 136.905 },
  north: 35.18,
  south: 35.16,
  east: 136.92,
  west: 136.89,
};

/** いろいろな値を入れた state（初期値と違う値を持つもの） */
const busy: ViewState = {
  area: 'yaba',
  originSpotId: 'other-spot',
  origin: { lat: 35.1, lon: 136.8 },
  selected: 'other-spot',
  panel: 'place',
  expanded: true,
  sheetExtent: 'full',
  mapBounds: viewport,
  pendingViewport: viewport,
  cameraKey: 7,
  cameraFit: false,
  anchoredId: 'other-spot',
  locateRequest: 'none',
  peekByLocate: false,
};
const starts: [string, ViewState][] = [
  ['初期値', initialViewState],
  ['値の入った state', busy],
  [
    '一覧を peek で開いた state',
    { ...initialViewState, panel: 'results', sheetExtent: 'peek' },
  ],
];

/**
 * 元の App の setter の組を、同じ順で state に当てたもの（比べるための写し）。
 * 値を渡す setter はその値に、関数を渡す setter（cameraKey の +1・シートの拡大）は前の値から求める。
 */
type Setter = (state: ViewState) => Partial<ViewState>;
function applySetters(state: ViewState, setters: Setter[]): ViewState {
  return setters.reduce<ViewState>(
    (current, setter) => ({ ...current, ...setter(current) }),
    state,
  );
}
const set =
  (changes: Partial<ViewState>): Setter =>
  () =>
    changes;
const bumpCamera: Setter = (state) => ({ cameraKey: state.cameraKey + 1 });

/** 元のコードの setter の組（App.tsx の関数ごと）と、置き換えた action */
const cases: [string, ViewAction, Setter[]][] = [
  [
    'applySpotLink・chooseSuggestion → openSpotAsOrigin',
    { type: 'openSpotAsOrigin', spot },
    [
      set({ origin: { lat: spot.lat, lon: spot.lon } }),
      set({ area: 'spot' }),
      set({ originSpotId: spot.id }),
      set({ mapBounds: null }),
      set({ pendingViewport: null }),
      bumpCamera,
      set({ cameraFit: false }),
      set({ selected: spot.id }),
      set({ expanded: false }),
      set({ panel: 'place' }),
      set({ anchoredId: spot.id }),
    ],
  ],
  [
    'chooseArea（peek なし） → chooseArea',
    { type: 'chooseArea', id: 'hisaya', origin: areas[1], peek: false },
    [
      set({ area: 'hisaya' }),
      set({ origin: areas[1] }),
      set({ mapBounds: null }),
      set({ pendingViewport: null }),
      bumpCamera,
      set({ cameraFit: true }),
      set({ selected: null }),
      set({ panel: 'results' }),
    ],
  ],
  [
    'chooseArea（スマホ幅で新しく開く） → chooseArea peek',
    { type: 'chooseArea', id: 'hisaya', origin: areas[1], peek: true },
    [
      set({ area: 'hisaya' }),
      set({ origin: areas[1] }),
      set({ mapBounds: null }),
      set({ pendingViewport: null }),
      bumpCamera,
      set({ cameraFit: true }),
      set({ selected: null }),
      set({ sheetExtent: 'peek' }),
      set({ panel: 'results' }),
    ],
  ],
  [
    'handleLocated（カメラを合わせる） → focusLocation',
    { type: 'focusLocation', point, openList: null },
    [
      set({ origin: { lat: point.lat, lon: point.lon } }),
      set({ area: 'current' }),
      bumpCamera,
      set({ cameraFit: true }),
      set({ mapBounds: null }),
      set({ pendingViewport: null }),
      set({ selected: null }),
    ],
  ],
  [
    'handleLocated（一覧を peek で開く） → focusLocation peek',
    { type: 'focusLocation', point, openList: 'peek' },
    [
      set({ origin: { lat: point.lat, lon: point.lon } }),
      set({ area: 'current' }),
      bumpCamera,
      set({ cameraFit: true }),
      set({ mapBounds: null }),
      set({ pendingViewport: null }),
      set({ selected: null }),
      set({ panel: 'results' }),
      set({ sheetExtent: 'peek' }),
      set({ peekByLocate: true }),
    ],
  ],
  [
    'handleLocated（継続更新） → followLocation',
    { type: 'followLocation', point },
    [
      set({ origin: { lat: point.lat, lon: point.lon } }),
      set({ area: 'current' }),
    ],
  ],
  [
    'handleLocateReturn（現在地あり） → returnToLocation',
    { type: 'returnToLocation', point, openList: 'half' },
    [
      set({ anchoredId: null }),
      set({ origin: { lat: point.lat, lon: point.lon } }),
      bumpCamera,
      set({ cameraFit: true }),
      set({ area: 'current' }),
      set({ mapBounds: null }),
      set({ pendingViewport: null }),
      set({ selected: null }),
      set({ panel: 'results' }),
      set({ sheetExtent: 'half' }),
      set({ locateRequest: 'openList' }),
    ],
  ],
  [
    'handleLocateReturn（現在地なし） → returnToLocation null',
    { type: 'returnToLocation', point: null, openList: null },
    [set({ anchoredId: null }), set({ locateRequest: 'openList' })],
  ],
  [
    'selectSpot → selectSpot',
    { type: 'selectSpot', id: spot.id },
    [
      set({ pendingViewport: null }),
      set({ selected: spot.id }),
      set({ expanded: false }),
      set({ panel: 'place' }),
    ],
  ],
  [
    'selectSubmission → selectSubmission（submissionId は App の別の state）',
    { type: 'selectSubmission' },
    [
      set({ pendingViewport: null }),
      set({ selected: null }),
      set({ expanded: false }),
      set({ panel: 'submission' }),
    ],
  ],
  [
    'openResults → openResults',
    { type: 'openResults' },
    [
      set({ sheetExtent: 'half' }),
      set({ panel: 'results' }),
      set({ expanded: false }),
    ],
  ],
  [
    'closePanel → closePanel',
    { type: 'closePanel' },
    [
      set({ panel: 'closed' }),
      set({ selected: null }),
      set({ expanded: false }),
    ],
  ],
  [
    'searchHere → searchHere',
    { type: 'searchHere', viewport },
    [
      set({ origin: viewport.center }),
      set({ area: 'map' }),
      set({ mapBounds: viewport }),
      set({ pendingViewport: null }),
      set({ selected: null }),
      set({ sheetExtent: 'half' }),
      set({ panel: 'results' }),
      set({ expanded: false }),
    ],
  ],
  [
    'updateFilters（詳細を出していない） → filtersChanged',
    { type: 'filtersChanged', closePlace: false },
    [set({ mapBounds: null }), set({ pendingViewport: null })],
  ],
  [
    'updateFilters（詳細を出していた） → filtersChanged closePlace',
    { type: 'filtersChanged', closePlace: true },
    [
      set({ mapBounds: null }),
      set({ pendingViewport: null }),
      set({ selected: null }),
      set({ panel: 'closed' }),
    ],
  ],
  [
    'extendResults → extendSheet',
    { type: 'extendSheet' },
    [
      (state) => ({
        sheetExtent: state.sheetExtent === 'peek' ? 'half' : 'full',
      }),
    ],
  ],
  [
    'reduceResults（full） → shrinkSheet half',
    { type: 'shrinkSheet', extent: 'half' },
    [set({ sheetExtent: 'half' })],
  ],
  [
    'reduceResults（half） → shrinkSheet peek',
    { type: 'shrinkSheet', extent: 'peek' },
    [set({ sheetExtent: 'peek' })],
  ],
  [
    'reducePlace・詳細の開閉 → setExpanded false',
    { type: 'setExpanded', expanded: false },
    [set({ expanded: false })],
  ],
  [
    '「詳細を見る」 → setExpanded true',
    { type: 'setExpanded', expanded: true },
    [set({ expanded: true })],
  ],
  [
    '情報ボタン（開く） → setInfoOpen true',
    { type: 'setInfoOpen', open: true },
    [set({ panel: 'info' })],
  ],
  [
    '情報ボタン（閉じる） → setInfoOpen false',
    { type: 'setInfoOpen', open: false },
    [set({ panel: 'closed' })],
  ],
  [
    'retrySpots → retrySpots',
    { type: 'retrySpots' },
    [set({ panel: 'results' })],
  ],
  [
    'onViewportChange → viewportChanged',
    { type: 'viewportChanged', viewport },
    [set({ pendingViewport: viewport })],
  ],
  [
    '一覧の「絞り込みをリセット」 → clearSelection',
    { type: 'clearSelection' },
    [set({ selected: null })],
  ],
  [
    '描画中の起点の印の解除 → clearAnchor',
    { type: 'clearAnchor' },
    [set({ anchoredId: null })],
  ],
];

describe('viewReducer', () => {
  it('starts from the same values as the old useState calls', () => {
    expect(initialViewState).toEqual({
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
    });
    expect(initialViewState.origin).toBe(areas[0]);
  });

  describe.each(starts)('from %s', (_name, start) => {
    it.each(cases)(
      '%s gives the same state as the old setters',
      (_label, action, setters) => {
        expect(viewReducer(start, action)).toEqual(
          applySetters(start, setters),
        );
      },
    );

    it.each(cases)(
      '%s keeps the same values (same references) for the keys the old setters did not touch',
      (_label, action, setters) => {
        const touched = new Set(
          setters.flatMap((setter) => Object.keys(setter(start))),
        );
        const next = viewReducer(start, action);
        for (const key of Object.keys(start) as (keyof ViewState)[]) {
          if (!touched.has(key)) expect(next[key]).toBe(start[key]);
        }
      },
    );

    it.each(cases)('%s does not change the given state', (_label, action) => {
      const before = structuredClone(start);
      const frozen = Object.freeze({ ...start });
      viewReducer(frozen, action);
      viewReducer(start, action);
      expect(start).toEqual(before);
    });
  });

  it('opens a spot as the origin', () => {
    const next = viewReducer(busy, { type: 'openSpotAsOrigin', spot });
    expect(next).toMatchObject({
      origin: { lat: spot.lat, lon: spot.lon },
      area: 'spot',
      originSpotId: spot.id,
      selected: spot.id,
      anchoredId: spot.id,
      panel: 'place',
      expanded: false,
      mapBounds: null,
      pendingViewport: null,
      cameraKey: busy.cameraKey + 1,
      cameraFit: false,
    });
  });

  it('chooses an area and only shrinks the sheet when asked', () => {
    const start: ViewState = { ...busy, sheetExtent: 'full' };
    const kept = viewReducer(start, {
      type: 'chooseArea',
      id: 'yaba',
      origin: areas[2],
      peek: false,
    });
    expect(kept).toMatchObject({
      area: 'yaba',
      origin: areas[2],
      cameraFit: true,
      selected: null,
      panel: 'results',
      sheetExtent: 'full',
      cameraKey: start.cameraKey + 1,
    });
    const peek = viewReducer(start, {
      type: 'chooseArea',
      id: 'yaba',
      origin: areas[2],
      peek: true,
    });
    expect(peek.sheetExtent).toBe('peek');
    // 元の setOrigin(next) と同じく、地域の要素そのものを起点にする
    expect(kept.origin).toBe(areas[2]);
    expect(peek.origin).toBe(areas[2]);
  });

  it('uses the given viewport and its center as they are when searching here', () => {
    const next = viewReducer(busy, { type: 'searchHere', viewport });
    expect(next.origin).toBe(viewport.center);
    expect(next.mapBounds).toBe(viewport);
  });

  it('moves the camera to the current location, but only follows it on updates', () => {
    const focused = viewReducer(busy, {
      type: 'focusLocation',
      point,
      openList: null,
    });
    expect(focused).toMatchObject({
      area: 'current',
      origin: point,
      selected: null,
      cameraKey: busy.cameraKey + 1,
      cameraFit: true,
      panel: busy.panel,
      sheetExtent: busy.sheetExtent,
    });
    const followed = viewReducer(busy, { type: 'followLocation', point });
    expect(followed).toMatchObject({ area: 'current', origin: point });
    expect(followed.cameraKey).toBe(busy.cameraKey);
    expect(followed.selected).toBe(busy.selected);
    expect(followed.cameraFit).toBe(busy.cameraFit);
  });

  it('keeps only the coordinates of a located point', () => {
    const located = { lat: 35.16, lon: 136.91, accuracy: 12 };
    expect(
      viewReducer(busy, {
        type: 'focusLocation',
        point: located,
        openList: null,
      }).origin,
    ).toEqual({ lat: 35.16, lon: 136.91 });
  });

  it('returns to the current location, or only clears the anchor without one', () => {
    const back = viewReducer(busy, {
      type: 'returnToLocation',
      point,
      openList: 'keep',
    });
    expect(back).toMatchObject({
      anchoredId: null,
      area: 'current',
      origin: point,
      cameraKey: busy.cameraKey + 1,
      cameraFit: true,
      mapBounds: null,
      pendingViewport: null,
      selected: null,
      panel: 'results',
      sheetExtent: busy.sheetExtent,
      locateRequest: 'openList',
    });
    const none = viewReducer(busy, {
      type: 'returnToLocation',
      point: null,
      openList: null,
    });
    expect(none).toEqual({
      ...busy,
      anchoredId: null,
      locateRequest: 'openList',
    });
  });

  it.each([
    ['keep', 'full'],
    ['peek', 'peek'],
    ['half', 'half'],
  ] as const)(
    'opens the list with %s when moving to the location (full → %s)',
    (openList, sheetExtent) => {
      for (const type of ['focusLocation', 'returnToLocation'] as const)
        expect(viewReducer(busy, { type, point, openList })).toMatchObject({
          panel: 'results',
          sheetExtent,
          selected: null,
        });
    },
  );

  describe('locateRequest（現在地を待つ間の状態）', () => {
    type Request = ViewState['locateRequest'];
    const all: Request[] = ['none', 'openList', 'moveOnly', 'markerOnly'];
    /** 別の場所・物を選んだ */
    const toTarget: ViewAction[] = [
      { type: 'openSpotAsOrigin', spot },
      { type: 'chooseArea', id: 'yaba', origin: areas[2], peek: false },
      { type: 'selectSpot', id: spot.id },
      { type: 'selectSubmission' },
      { type: 'searchHere', viewport },
      { type: 'locateSuperseded', by: 'target' },
    ];
    /** 閉じた・別の画面を開いた */
    const toScreen: ViewAction[] = [
      { type: 'closePanel' },
      { type: 'setInfoOpen', open: true },
      { type: 'setInfoOpen', open: false },
      { type: 'locateSuperseded', by: 'screen' },
    ];
    const unchanged: ViewAction[] = [
      { type: 'openResults' },
      { type: 'extendSheet' },
      { type: 'shrinkSheet', extent: 'peek' },
      { type: 'filtersChanged', closePlace: true },
      { type: 'filtersChanged', closePlace: false },
      { type: 'viewportChanged', viewport },
      { type: 'retrySpots' },
      { type: 'setExpanded', expanded: false },
      { type: 'clearSelection' },
      { type: 'clearAnchor' },
      { type: 'followLocation', point },
    ];
    const after = (from: Request, action: ViewAction): Request =>
      viewReducer({ ...busy, locateRequest: from }, action).locateRequest;
    const results = (action: ViewAction): Request[] =>
      all.map((from) => after(from, action));

    it.each([point, null])('waits for the list after a press (%o)', (at) => {
      expect(
        results({ type: 'returnToLocation', point: at, openList: null }),
      ).toEqual(['openList', 'openList', 'openList', 'openList']);
    });

    it('ends when the location arrives', () => {
      expect(results({ type: 'focusLocation', point, openList: null })).toEqual(
        ['none', 'none', 'none', 'none'],
      );
    });

    it.each(toTarget)('$type gives the place up to the choice', (action) => {
      expect(results(action)).toEqual([
        'none',
        'markerOnly',
        'markerOnly',
        'markerOnly',
      ]);
    });

    it.each(toScreen)('$type gives up only the list', (action) => {
      expect(results(action)).toEqual([
        'none',
        'moveOnly',
        'moveOnly',
        'markerOnly',
      ]);
    });

    it.each(unchanged)('$type does not change it', (action) => {
      expect(results(action)).toEqual(all);
    });

    it('changes nothing else for locateSuperseded', () => {
      const waiting: ViewState = { ...busy, locateRequest: 'openList' };
      expect(
        viewReducer(waiting, { type: 'locateSuperseded', by: 'screen' }),
      ).toEqual({ ...waiting, locateRequest: 'moveOnly' });
      expect(
        viewReducer(busy, { type: 'locateSuperseded', by: 'target' }),
      ).toBe(busy);
    });
  });

  describe('spotsFailed (the spots could not be loaded)', () => {
    const opened = viewReducer(initialViewState, {
      type: 'returnToLocation',
      point,
      openList: 'peek',
    });
    const sizeAfter = (...actions: ViewAction[]) =>
      [...actions, { type: 'spotsFailed' } as const].reduce<ViewState>(
        viewReducer,
        opened,
      ).sheetExtent;

    it('makes the list opened small by the locate button half, only once', () => {
      expect(sizeAfter()).toBe('half');
      expect(sizeAfter({ type: 'closePanel' })).toBe('half');
      expect(
        sizeAfter(
          { type: 'spotsFailed' },
          { type: 'shrinkSheet', extent: 'peek' },
        ),
      ).toBe('peek');
    });

    it('forgets the locate button once an area newly opens the list, but not while the list stays open', () => {
      const area = {
        type: 'chooseArea',
        id: 'yaba',
        origin: areas[2],
      } as const;
      expect(sizeAfter({ type: 'closePanel' }, { ...area, peek: true })).toBe(
        'peek',
      );
      expect(sizeAfter({ ...area, peek: false })).toBe('half');
    });

    it('keeps the size the visitor chose afterwards', () => {
      expect(
        sizeAfter(
          { type: 'extendSheet' },
          { type: 'shrinkSheet', extent: 'peek' },
        ),
      ).toBe('peek');
      expect(sizeAfter({ type: 'extendSheet' }, { type: 'extendSheet' })).toBe(
        'full',
      );
    });

    it('changes nothing when the locate button did not open the list small', () => {
      for (const start of [
        initialViewState,
        busy,
        { ...busy, sheetExtent: 'peek' as const },
      ])
        expect(viewReducer(start, { type: 'spotsFailed' })).toBe(start);
    });
  });

  it('returns the same object when nothing changes (like a setter given the same value)', () => {
    expect(viewReducer(initialViewState, { type: 'closePanel' })).toBe(
      initialViewState,
    );
    expect(viewReducer(initialViewState, { type: 'clearAnchor' })).toBe(
      initialViewState,
    );
    expect(viewReducer(busy, { type: 'viewportChanged', viewport })).toBe(busy);
    const openList: ViewState = {
      ...busy,
      sheetExtent: 'half',
      panel: 'results',
      expanded: false,
    };
    expect(viewReducer(openList, { type: 'openResults' })).toBe(openList);
    const collapsed: ViewState = { ...busy, expanded: false };
    expect(
      viewReducer(collapsed, { type: 'setExpanded', expanded: false }),
    ).toBe(collapsed);
    for (const extent of ['half', 'peek'] as const) {
      const sized: ViewState = { ...busy, sheetExtent: extent };
      expect(viewReducer(sized, { type: 'shrinkSheet', extent })).toBe(sized);
    }
  });

  it('adds one to the camera key for each move, like the old updater function', () => {
    const twice = [
      { type: 'openSpotAsOrigin', spot },
      { type: 'focusLocation', point, openList: null },
    ] satisfies ViewAction[];
    expect(
      twice.reduce<ViewState>(viewReducer, initialViewState).cameraKey,
    ).toBe(2);
  });
});

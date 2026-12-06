import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, it, expect, vi } from 'vitest';
import App from '../src/app/App';
import Admin from '../src/admin/Admin';
import { loadSpots } from '../src/data/spotRepository';
import { loadTelemetryStore } from '../src/lib/telemetry';
import { spots } from './fixtures';

vi.mock('../src/data/spotRepository', () => ({ loadSpots: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
});

it('starts with the map, without an open information sheet', async () => {
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
  render(<App />);
  // 件数は読み上げ用の名前に入れる（バッジは飾りとして描く）
  await screen.findByRole('button', { name: 'スポット一覧を開く（3件）' });
  expect(
    screen.queryByRole('heading', { name: /休憩スポット.*件/ }),
  ).not.toBeInTheDocument();
  await userEvent.click(
    screen.getByRole('button', { name: /スポット一覧を開く/ }),
  );
  expect(screen.getAllByRole('article')).toHaveLength(3);
  await userEvent.click(
    screen.getByRole('button', { name: '結果一覧を閉じる' }),
  );
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
});

it('closes the list and spot details with Escape and returns to the list button without trapping', async () => {
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
  render(<App />);
  const listButton = await screen.findByRole('button', {
    name: 'スポット一覧を開く（3件）',
  });
  await userEvent.click(listButton);
  const results = screen.getByRole('region', { name: /休憩スポット\s*3件/ });
  // 開いてもフォーカスは動かさず（地図を操作しながら見る）、外の画面は inert にしない
  expect(listButton).toHaveFocus();
  expect(document.querySelector('[inert]')).toBeNull();
  // パネルの先頭から Shift+Tab でパネルの外へ出られる
  within(results)
    .getByRole('button', { name: 'シートを拡大または縮小' })
    .focus();
  await userEvent.tab({ shift: true });
  expect(results).not.toContainElement(document.activeElement as HTMLElement);

  // パネルの中で Escape を押すと閉じ、一覧ボタンへ戻る
  within(results).getByRole('button', { name: spots[0]!.name }).focus();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
  expect(listButton).toHaveFocus();

  // 一覧からスポットを選び、展開した詳細でも Escape 1回で閉じて一覧ボタンへ戻る
  await userEvent.click(listButton);
  await userEvent.click(screen.getByRole('button', { name: spots[0]!.name }));
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  expect(screen.getByRole('button', { name: '詳細を閉じる' })).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  expect(
    screen.queryByRole('region', { name: spots[0]!.name }),
  ).not.toBeInTheDocument();
  expect(listButton).toHaveFocus();

  // × で閉じたときも一覧ボタンへ戻る
  await userEvent.click(listButton);
  await userEvent.click(
    screen.getByRole('button', { name: '結果一覧を閉じる' }),
  );
  expect(listButton).toHaveFocus();
});

it('moves the focus to the details heading when the card that opened them is gone', async () => {
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
  render(<App />);
  const listButton = await screen.findByRole('button', {
    name: 'スポット一覧を開く（3件）',
  });
  await userEvent.click(listButton);
  // カードを押すと一覧ごと消える。フォーカスを body に落とさず、詳細の見出しへ移す
  await userEvent.click(screen.getByRole('button', { name: spots[0]!.name }));
  expect(
    screen.getByRole('heading', { name: spots[0]!.name, level: 2 }),
  ).toHaveFocus();
  // 開いた元（一覧ボタン）は、一覧を開いたときに覚えたまま
  await userEvent.keyboard('{Escape}');
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
  expect(listButton).toHaveFocus();

  // 使い方は i ボタンへ戻る
  const info = screen.getByRole('button', { name: '使い方・情報' });
  await userEvent.click(info);
  await userEvent.click(screen.getByRole('button', { name: '情報を閉じる' }));
  expect(info).toHaveFocus();
});

it('supports filtering and safe walking links in contextual panels', async () => {
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
  render(<App />);
  await userEvent.click(screen.getByRole('button', { name: /検索条件を開く/ }));
  expect(
    screen.getByText('掲載スポットはすべて無料対象（プロトタイプ版）'),
  ).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText('カテゴリ'), 'cafe');
  await userEvent.click(screen.getByRole('button', { name: /この条件で探す/ }));
  expect(screen.getAllByRole('article')).toHaveLength(1);
  await userEvent.click(screen.getByRole('button', { name: spots[1]!.name }));
  expect(screen.getByRole('link', { name: /徒歩ルート/ })).toHaveAttribute(
    'href',
    expect.stringContaining('travelmode=walking'),
  );
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  expect(screen.getByText('出典・確認日')).toBeInTheDocument();
  await userEvent.click(
    screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
  );
  await userEvent.click(
    screen.getByRole('button', { name: /スポット一覧を開く/ }),
  );
  await userEvent.click(
    screen.getByRole('button', { name: '絞り込みをリセット' }),
  );
  expect(screen.getAllByRole('article')).toHaveLength(3);
});

it('requests geolocation on mount and keeps manual area usable after denial', async () => {
  const getCurrentPosition = vi.fn((_success, error) => error({ code: 1 }));
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
  render(<App />);
  expect(getCurrentPosition).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/位置情報が許可されていません/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /検索条件を開く/ }));
  await userEvent.selectOptions(screen.getByLabelText('検索する地域'), 'yaba');
  expect(screen.getByText(/矢場町から近い順/)).toBeInTheDocument();
});

it('auto-locates on mount with high-to-low accuracy fallback, sorts nearest first, and shows walking distance/minutes', async () => {
  const getCurrentPosition = vi.fn(
    (
      success: PositionCallback,
      error?: PositionErrorCallback | null,
      options?: PositionOptions,
    ) => {
      if (options?.enableHighAccuracy) {
        error?.({
          code: 3,
          message: 'Timeout',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        });
        return;
      }
      success({
        coords: {
          latitude: spots[1]!.lat,
          longitude: spots[1]!.lon,
          accuracy: 35,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({}),
        },
        timestamp: Date.now(),
        toJSON: () => ({}),
      });
    },
  );
  const watchPosition = vi.fn(() => 1);
  const clearWatch = vi.fn();
  vi.stubGlobal('navigator', {
    geolocation: { getCurrentPosition, watchPosition, clearWatch },
  });
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
  render(<App />);
  await screen.findByRole('button', { name: /スポット一覧を開く/ });

  expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  expect(watchPosition).toHaveBeenCalledTimes(1);

  await userEvent.click(
    screen.getByRole('button', { name: /スポット一覧を開く/ }),
  );
  const articles = screen.getAllByRole('article');
  expect(articles[0]).toHaveTextContent(spots[1]!.name);
  expect(articles[0]).toHaveTextContent(/徒歩約\d+分/);
  expect(articles[0]).toHaveTextContent(/直線(約\d+m|10m未満)/);
  expect(articles[0]).toHaveTextContent('現在地からいちばん近い');
  expect(articles[1]).not.toHaveTextContent('現在地からいちばん近い');
  expect(
    within(articles[0]!).getByRole('list', {
      name: '屋根・座れる人数・電源・料金',
    }),
  ).toHaveTextContent('6〜10人座れる');
  expect(screen.getByText(/分速80mで割った目安/)).toBeInTheDocument();
});

it('recovers from fetch error and distinguishes empty DB data', async () => {
  vi.mocked(loadSpots)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValue({ schemaVersion: 1, spots: [] });
  render(<App />);
  await screen.findByRole('alert');
  await userEvent.click(screen.getByRole('button', { name: '再試行' }));
  await waitFor(() =>
    expect(screen.getByText('掲載スポットを確認中です')).toBeInTheDocument(),
  );
});

it('renders always-visible 1-tap quick chips below search bar and filters without forcing results sheet open', async () => {
  vi.mocked(loadSpots).mockResolvedValue({
    schemaVersion: 1,
    spots: [
      { ...spots[0]!, amenities: { indoor: true, toilet: true } },
      spots[1]!,
      spots[2]!,
    ],
  });
  render(<App />);
  await screen.findByRole('button', { name: /スポット一覧を開く/ });
  expect(
    screen.getByPlaceholderText('今すぐ無料で休める場所を探そう'),
  ).toBeInTheDocument();

  const quickGroup = screen.getByRole('group', { name: 'ワンタップ絞り込み' });
  const chipLabels = Array.from(quickGroup.querySelectorAll('button')).map(
    (btn) => btn.textContent,
  );
  expect(chipLabels).toEqual([
    '無料',
    '喫煙スペース',
    '屋内',
    'トイレ',
    '充電',
    '机あり',
    '自販機',
  ]);

  const indoorChip = screen.getByRole('button', { name: '屋内' });
  await userEvent.click(indoorChip);
  expect(indoorChip).toHaveAttribute('aria-pressed', 'true');
  // 1-tap chip updates map pins without forcing results sheet open
  expect(screen.queryByRole('article')).not.toBeInTheDocument();

  // Opening results shows 1 filtered spot
  await userEvent.click(
    screen.getByRole('button', { name: /スポット一覧を開く/ }),
  );
  expect(screen.getAllByRole('article')).toHaveLength(1);

  await userEvent.click(indoorChip);
  expect(indoorChip).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getAllByRole('article')).toHaveLength(3);
});

it('supports multi-select OR and mutual exclusivity with 指定なし across detailed filter categories, excluding unknown spots', async () => {
  vi.mocked(loadSpots).mockResolvedValue({
    schemaVersion: 1,
    spots: [
      {
        ...spots[0]!,
        seatCapacity: '10+',
        amenities: {
          seatingTypes: ['bench_backrest'],
          deskLevel: 'yes',
          roofLevel: 'indoor',
          smokingLevel: 'no_smoking_nearby',
          costTier: 'free',
          acLevel: 'strong',
          wifiLevel: 'yes',
          powerLevel: 'outlet',
          stayDuration: 'long',
        },
      },
      {
        ...spots[1]!,
        seatCapacity: '3-5',
        amenities: {
          seatingTypes: ['counter'],
          deskLevel: 'side_table',
          roofLevel: 'roofed',
          smokingLevel: 'allowed',
          costTier: 'conditional_free',
          acLevel: 'weak',
          wifiLevel: 'no',
          powerLevel: 'usb',
          stayDuration: 'short_15m',
        },
      },
      {
        ...spots[2]!,
        // 席のタイプ等が未確認（指定なし以外を選んだ場合は除外される）
        amenities: {},
      },
    ],
  });
  render(<App />);
  await screen.findByRole('button', { name: /検索条件を開く/ });
  await userEvent.click(screen.getByRole('button', { name: /検索条件を開く/ }));

  const seatingGroup = screen.getByRole('group', { name: '席のタイプ' });
  const unspecifiedBtn = seatingGroup.querySelector('button')!;
  expect(unspecifiedBtn).toHaveTextContent('指定なし');
  expect(unspecifiedBtn).toHaveAttribute('aria-pressed', 'true');

  const backrestBtn = screen.getByRole('button', {
    name: 'ベンチあり（背もたれあり）',
  });
  const counterBtn = screen.getByRole('button', { name: 'カウンター席' });

  // 1つ選択すると「指定なし」が解除され、一致する1件のみになる（未確認のspots[2]は表示されない）
  await userEvent.click(backrestBtn);
  expect(unspecifiedBtn).toHaveAttribute('aria-pressed', 'false');
  expect(backrestBtn).toHaveAttribute('aria-pressed', 'true');
  expect(
    screen.getByRole('button', { name: 'この条件で探す（1件）' }),
  ).toBeInTheDocument();

  // 複数選択するとOR条件で2件になる
  await userEvent.click(counterBtn);
  expect(counterBtn).toHaveAttribute('aria-pressed', 'true');
  expect(
    screen.getByRole('button', { name: 'この条件で探す（2件）' }),
  ).toBeInTheDocument();

  // 「指定なし」を押すと他の選択がすべて解除され、全3件に戻る
  await userEvent.click(unspecifiedBtn);
  expect(unspecifiedBtn).toHaveAttribute('aria-pressed', 'true');
  expect(backrestBtn).toHaveAttribute('aria-pressed', 'false');
  expect(counterBtn).toHaveAttribute('aria-pressed', 'false');
  expect(
    screen.getByRole('button', { name: 'この条件で探す（3件）' }),
  ).toBeInTheDocument();
});

it('suggests verified DB places and opens their details from search', async () => {
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
  render(<App />);
  await screen.findByRole('button', { name: /スポット一覧を開く/ });
  const search = screen.getByRole('combobox', { name: 'スポット名・場所' });
  await userEvent.type(search, 'カフェB');
  const option = screen.getByRole('option', { name: /架空テスト用のカフェB/ });
  await userEvent.click(option);
  expect(
    screen.getByRole('heading', { name: spots[1]!.name }),
  ).toBeInTheDocument();
});

it('renders whoo-style bottom dock, spot detail photo gallery, fake doors with demand telemetry, and LINE revisit guide', async () => {
  window.localStorage.clear();
  vi.mocked(loadSpots).mockResolvedValue({
    schemaVersion: 1,
    spots: [
      {
        ...spots[0]!,
        accessNote: '栄駅サカエチカクリスタル広場すぐ',
        seatCapacity: '10+',
        seatDetail: '約12席（ベンチ4台）',
        amenities: {
          indoor: true,
          toilet: true,
          power: true,
          seatingTypes: ['bench'],
        },
      },
      spots[1]!,
      spots[2]!,
    ],
  });
  render(<App />);
  await screen.findByRole('button', { name: /スポット一覧を開く/ });

  const dock = screen.getByRole('navigation', { name: 'メインアクション' });
  const dockButtons = Array.from(dock.querySelectorAll('button')).map((btn) =>
    btn.getAttribute('aria-label'),
  );
  // 左から 投稿 → 保存済みの場所（チャットは作らない）
  expect(dockButtons).toEqual(['投稿', '保存済みの場所']);

  // 「投稿」はスポット投稿のシートを開く（ログインの API が無い環境では「準備中」と出す）
  await userEvent.click(screen.getByRole('button', { name: '投稿' }));
  const submitSheet = screen.getByRole('dialog', { name: 'スポットを投稿' });
  expect(
    await within(submitSheet).findByText(/ログインは準備中です/),
  ).toBeInTheDocument();
  await userEvent.click(
    within(submitSheet).getByRole('button', { name: 'スポットの投稿を閉じる' }),
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  // スポット一覧からスポットを選択し、Peek表示・詳細表示（横スライドギャラリー・行き方・席数・フェイクドア）を確認
  await userEvent.click(
    screen.getByRole('button', { name: /スポット一覧を開く/ }),
  );
  expect(screen.getByText('10人以上座れる')).toBeInTheDocument();
  expect(
    screen.getByText(/行き方：栄駅サカエチカクリスタル広場すぐ/),
  ).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: spots[0]!.name }));
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));

  // 横スライド写真ギャラリー（プレースホルダー2枚）と席数詳細・行き方ボックス
  expect(
    screen.getByText('場所の写真（現地撮影後に反映）'),
  ).toBeInTheDocument();
  expect(
    screen.getByText('目印の写真（出口・店舗目印を反映）'),
  ).toBeInTheDocument();
  expect(screen.getByText('約12席（ベンチ4台）')).toBeInTheDocument();

  // スポット詳細内のフェイクドア（滞在しやすさ評価・口コミ）
  await userEvent.click(screen.getByRole('button', { name: '評価する' }));
  expect(
    screen.getByRole('heading', { name: 'この機能は近日公開予定です' }),
  ).toBeInTheDocument();
  await userEvent.click(
    screen.getByRole('button', { name: '近日公開案内を閉じる' }),
  );

  await userEvent.click(
    screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
  );

  // 右上「使い方・情報」パネルで3ステップガイド・LINE再訪導線・需要計測集計を確認
  await userEvent.click(screen.getByRole('button', { name: '使い方・情報' }));
  expect(
    screen.getByRole('heading', { name: '迷わず休める3ステップ' }),
  ).toBeInTheDocument();
  await userEvent.click(
    screen.getByRole('button', {
      name: 'LINE公式アカウントを友だち追加（無料）',
    }),
  );
  expect(
    screen.getByText('LINE公式アカウントURL準備中（近日連携）'),
  ).toBeInTheDocument();
});

it('shows an account button above the info icon that opens the account sheet', async () => {
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
  render(<App />);
  const accountBtn = await screen.findByRole('button', { name: 'アカウント' });
  const infoBtn = screen.getByRole('button', { name: '使い方・情報' });
  expect(
    accountBtn.compareDocumentPosition(infoBtn) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();

  // ログインAPIが無い環境（Vercel版・開発サーバー）では「準備中」と表示する
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('not found', { status: 404 })),
  );
  await userEvent.click(accountBtn);
  expect(
    screen.getByRole('heading', { name: 'アカウント' }),
  ).toBeInTheDocument();
  expect(await screen.findByText(/ログインは準備中です/)).toBeInTheDocument();
  vi.unstubAllGlobals();
});

it('offers only the configured login methods and shows the signed-in user', async () => {
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
  let signedIn = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/auth-providers')
        return Response.json({ google: true, line: false });
      if (url === '/api/auth/get-session')
        return Response.json(signedIn ? { user: { name: 'ざき' } } : null);
      if (url === '/api/auth/sign-out') {
        signedIn = false;
        return Response.json({ success: true });
      }
      return new Response('not found', { status: 404 });
    }),
  );
  render(<App />);
  await userEvent.click(
    await screen.findByRole('button', { name: 'アカウント' }),
  );
  expect(
    await screen.findByRole('button', { name: 'Googleでログイン' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'LINEでログイン' }),
  ).not.toBeInTheDocument();
  await userEvent.click(
    screen.getByRole('button', { name: 'アカウントを閉じる' }),
  );

  signedIn = true;
  await userEvent.click(screen.getByRole('button', { name: 'アカウント' }));
  expect(await screen.findByText('ざき')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'ログアウト' }));
  expect(
    await screen.findByRole('button', { name: 'Googleでログイン' }),
  ).toBeInTheDocument();
  vi.unstubAllGlobals();
});

it('opens full-screen search view on mobile portrait focus and toggles between search history and detailed filters without returning to map', async () => {
  window.localStorage.clear();
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === '(max-width: 799px)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
  render(<App />);
  await screen.findByRole('button', { name: /スポット一覧を開く/ });

  const search = screen.getByRole('combobox', { name: 'スポット名・場所' });
  await userEvent.click(search);

  expect(
    screen.getByRole('region', { name: '全画面検索' }),
  ).toBeInTheDocument();
  expect(screen.getByText('保存済みスポット')).toBeInTheDocument();
  expect(
    screen.getAllByText('ログインしてスポットを保存').length,
  ).toBeGreaterThanOrEqual(1);
  expect(screen.getByText('検索履歴')).toBeInTheDocument();

  // スマホ検索中に詳細検索ボタンを押すと、地図には戻らず検索履歴の部分が丸ごと詳細検索ページになる
  await userEvent.click(screen.getByRole('button', { name: /検索条件を開く/ }));
  expect(
    screen.queryByRole('region', { name: '全画面検索' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('region', { name: 'こだわり条件メニュー' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: '検索を閉じる' }),
  ).toBeInTheDocument();

  // もう一度詳細検索ボタンを押すと、詳細検索が消えて再び検索履歴画面が表示される
  await userEvent.click(
    screen.getByRole('button', { name: /検索条件を閉じる/ }),
  );
  expect(
    screen.queryByRole('region', { name: 'こだわり条件メニュー' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('region', { name: '全画面検索' }),
  ).toBeInTheDocument();
  expect(screen.getByText('検索履歴')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: '検索を閉じる' }));
  expect(
    screen.queryByRole('region', { name: '全画面検索' }),
  ).not.toBeInTheDocument();
});

it('shows search history on PC search focus and replaces it with detailed filters when filter button is toggled', async () => {
  window.localStorage.clear();
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
  render(<App />);
  await screen.findByRole('button', { name: /スポット一覧を開く/ });

  const search = screen.getByRole('combobox', { name: 'スポット名・場所' });
  await userEvent.click(search);

  expect(
    screen.getByRole('region', { name: '全画面検索' }),
  ).toBeInTheDocument();
  expect(screen.getByText('保存済みスポット')).toBeInTheDocument();
  expect(screen.getByText('検索履歴')).toBeInTheDocument();

  // PC検索中に詳細検索ボタンを押すと、検索履歴だったところが詳細検索ページに切り替わる
  await userEvent.click(screen.getByRole('button', { name: /検索条件を開く/ }));
  expect(
    screen.queryByRole('region', { name: '全画面検索' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('region', { name: 'こだわり条件メニュー' }),
  ).toBeInTheDocument();

  // もう一度押すと検索履歴に戻る
  await userEvent.click(
    screen.getByRole('button', { name: /検索条件を閉じる/ }),
  );
  expect(
    screen.queryByRole('region', { name: 'こだわり条件メニュー' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('region', { name: '全画面検索' }),
  ).toBeInTheDocument();
});

it('supports extended 30-spot fields and fake-door telemetry dashboard in Admin', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        revision: 1,
        data: { schemaVersion: 1, spots: [] },
      }),
    })
    .mockImplementationOnce(async (_url, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        revision: number;
        data: { schemaVersion: 1; spots: typeof spots };
      };
      return {
        ok: true,
        json: async () => ({
          revision: body.revision + 1,
          data: body.data,
        }),
      };
    });
  vi.stubGlobal('fetch', fetchMock);

  render(<Admin />);
  expect(
    screen.getByRole('heading', {
      name: 'フェイクドア需要計測ログ（この端末のクリック集計）',
    }),
  ).toBeInTheDocument();

  await userEvent.type(screen.getByLabelText('管理キー'), 'secret-key');
  await userEvent.click(screen.getByRole('button', { name: 'ログイン' }));

  await screen.findByRole('heading', { name: '新しいスポットを追加' });
  await userEvent.type(
    screen.getByLabelText('ID（英小文字・数字・ハイフン）'),
    'sakae-plaza-01',
  );
  await userEvent.type(screen.getByLabelText('名称'), '栄広場ベンチ');
  await userEvent.type(screen.getByLabelText('住所'), '名古屋市中区栄3');
  await userEvent.type(
    screen.getByLabelText('行き方メモ（出口・目印など200文字以内）'),
    '栄駅8番出口徒歩2分',
  );
  await userEvent.selectOptions(
    screen.getByLabelText('座れる人数の目安'),
    '10+',
  );
  await userEvent.type(
    screen.getByLabelText('詳細席数（120文字以内）'),
    '約9席（ベンチ3台）',
  );
  await userEvent.click(screen.getByLabelText('屋内（屋根付き）'));
  await userEvent.click(screen.getByLabelText('ベンチ'));

  await userEvent.click(
    screen.getByRole('button', { name: '＋ 写真入力欄を追加' }),
  );
  await userEvent.type(
    screen.getByLabelText('写真URL（https://... または /photos/...）'),
    '/photos/sakae-01.jpg',
  );
  await userEvent.type(
    screen.getByLabelText('休憩利用条件'),
    '無料で通行・休憩可能',
  );
  await userEvent.type(
    screen.getByLabelText('出典URL（HTTPS）'),
    'https://example.com/sakae',
  );
  await userEvent.type(screen.getByLabelText('出典名'), '現地調査記録');
  await userEvent.type(
    screen.getByLabelText('出典の権利・利用根拠'),
    '独自調査・撮影',
  );
  await userEvent.click(screen.getByRole('button', { name: 'スポットを登録' }));

  await waitFor(() =>
    expect(
      screen.getByText('DBへ保存しました。公開地図にも反映されます。'),
    ).toBeInTheDocument(),
  );
  expect(screen.getByText('栄広場ベンチ')).toBeInTheDocument();
});

it('ignores telemetry entries of removed features left in localStorage', () => {
  window.localStorage.setItem(
    'lespot.telemetry.v1',
    JSON.stringify({
      fake_door_dock_chat: {
        count: 3,
        lastClickedAt: '2026-11-01T00:00:00.000Z',
      },
      fake_door_dock_post: {
        count: 1,
        lastClickedAt: '2026-11-02T00:00:00.000Z',
      },
    }),
  );
  expect(Object.keys(loadTelemetryStore())).toEqual(['fake_door_dock_post']);
  window.localStorage.clear();
});

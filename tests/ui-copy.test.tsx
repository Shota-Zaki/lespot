import { readFileSync } from 'node:fs';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/app/App';
import { loadSpots } from '../src/data/spotRepository';
import { seatCapacityLabels } from '../src/lib/config';
import { spots } from './fixtures';

// 画面の文言を事実と要件書v3に合わせた変更（2026-12-07、A1〜A24）の検証。
// 文そのものに加えて、文が言っていること（ボタンの名前・人数の段階・「？」の表示）が
// 実際の画面の表記と同じであることを確かめる。

vi.mock('../src/data/spotRepository', () => ({ loadSpots: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 直す前の文に入っていた語。直した後の画面のどこにも出てはいけない */
const OLD_WORDS = [
  '久屋大通・矢場町',
  'すべて無料',
  'プロトタイプ版',
  '無料スポット',
  '今すぐ無料',
  '少なめ／普通／多め',
  '現地確認中',
  '現地確認後',
  '現地撮影',
  '掲載予定',
  '反映予定',
  '迷わず',
  '再訪ガイド',
  '栄周辺を表示',
];

function expectNoOldWords(element: HTMLElement): void {
  for (const word of OLD_WORDS) {
    expect(element.textContent, `「${word}」が残っていないこと`).not.toContain(
      word,
    );
  }
}

async function renderApp(data = spots) {
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots: data });
  render(<App />);
  await screen.findByRole('button', { name: /スポット一覧を開く/ });
}

async function openDetail(name: string): Promise<HTMLElement> {
  await userEvent.click(
    screen.getByRole('button', { name: /スポット一覧を開く/ }),
  );
  await userEvent.click(screen.getByRole('button', { name }));
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  return screen.getByRole('region', { name });
}

async function openInfo(): Promise<HTMLElement> {
  await userEvent.click(screen.getByRole('button', { name: '使い方・情報' }));
  const heading = screen.getByRole('heading', {
    name: '使い方・情報',
    level: 2,
  });
  return heading.closest('aside')!;
}

describe('index.html の説明（A1）', () => {
  it('describes Nagoya, not only the Sakae area', () => {
    const html = readFileSync('index.html', 'utf8');
    const description = /<meta\s+name="description"\s+content="([^"]*)"/.exec(
      html,
    )?.[1];
    expect(description).toBeDefined();
    expect(description).toContain('名古屋');
    expect(description).not.toContain('栄');
    expect(description).not.toContain('無料');
    expect(description).not.toMatch(/\d+件/);
  });
});

describe('スポットの詳細（A15〜A20）', () => {
  it('shows 未確認 and "no photo" texts for a spot without accessNote, seatDetail and photos', async () => {
    await renderApp();
    const target = spots[0]!;
    expect(target.accessNote).toBeUndefined();
    expect(target.seatDetail).toBeUndefined();
    expect(target.photos).toBeUndefined();
    const detail = await openDetail(target.name);

    expect(
      within(detail).getByText(`${target.address}（行き方・目印は未確認）`),
    ).toBeInTheDocument();
    expect(within(detail).getByText('席の数：未確認')).toBeInTheDocument();
    expect(
      within(detail).getByText('場所の写真はまだありません'),
    ).toBeInTheDocument();
    expect(
      within(detail).getByText('このスポットの写真は登録されていません'),
    ).toBeInTheDocument();
    expect(
      within(detail).getByText('目印の写真はまだありません'),
    ).toBeInTheDocument();
    expect(
      within(detail).getByText('最寄りの出口や目印の写真は登録されていません'),
    ).toBeInTheDocument();
    expectNoOldWords(detail);
    expect(detail.textContent).not.toContain('確認中');
  });

  it('shows the stored accessNote and seatDetail as they are when the spot has them', async () => {
    await renderApp();
    const target = spots[1]!;
    const detail = await openDetail(target.name);

    expect(within(detail).getByText(target.seatDetail!)).toBeInTheDocument();
    expect(target.seatDetail).toBe('約8席（テーブル4卓）');
    expect(
      within(detail).getAllByText(new RegExp(target.accessNote!)).length,
    ).toBeGreaterThanOrEqual(1);
    expect(detail.textContent).not.toContain('席の数：未確認');
    expect(detail.textContent).not.toContain('行き方・目印は未確認');
  });

  it('marks unknown roof, seats, power and cost with 「？」 and never as free or available', async () => {
    await renderApp();
    const target = spots[2]!;
    expect(target.cost).toBe('unknown');
    const detail = await openDetail(target.name);
    const badgeLists = within(detail).getAllByRole('list', {
      name: '屋根・座れる人数・電源・料金',
    });
    expect(badgeLists.length).toBeGreaterThanOrEqual(1);
    for (const list of badgeLists) {
      const items = within(list).getAllByRole('listitem');
      // 情報パネルの文「この4つは、分かっていないとき「？」と表示します」と、検索条件の先頭の文が指す表示
      // （見える文字は「項目名？」、読み上げは「項目名：未確認」）
      expect(
        items.map(
          (item) => item.querySelector('[aria-hidden="true"]')?.textContent,
        ),
      ).toEqual(['屋根？', '座れる人数？', '電源？', '料金？']);
      for (const item of items) {
        expect(item).toHaveAttribute('data-tone', 'unknown');
        expect(item.textContent).toContain('：未確認');
        expect(item.textContent).not.toMatch(/無料|あり|確認済み/);
      }
    }
  });
});

describe('位置情報の知らせ（A21〜A24）', () => {
  function expectNotice(text: string): void {
    const found = screen.getAllByText(text);
    expect(found.length).toBeGreaterThanOrEqual(1);
    for (const status of screen.getAllByRole('status')) {
      expect(status.textContent).not.toContain('栄');
    }
    expect(text).not.toContain('栄');
  }

  it('does not mention Sakae when the permission is denied', async () => {
    const getCurrentPosition = vi.fn((_success, error) => error({ code: 1 }));
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    await renderApp();
    expectNotice(
      '位置情報が許可されていません。ブラウザの設定で許可すると、現在地から探せます。',
    );
    expect(
      screen.getAllByText(/^位置情報が許可されていません。/).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('does not mention Sakae when the position cannot be acquired', async () => {
    const getCurrentPosition = vi.fn((_success, error) => error({ code: 2 }));
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    await renderApp();
    // 高精度 → 低精度の順に2回試してから知らせる
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    expectNotice(
      '現在地を取得できませんでした。もう一度試すか、地域を選んでください。',
    );
  });

  it('does not mention Sakae when the acquired position is out of range', async () => {
    const getCurrentPosition = vi.fn((success: PositionCallback) =>
      success({
        coords: { latitude: 999, longitude: 999, accuracy: 10 },
        timestamp: 0,
      } as unknown as GeolocationPosition),
    );
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    await renderApp();
    expectNotice('現在地を取得できませんでした。地域を選んで探せます。');
  });

  it('stays silent on mount and does not mention Sakae when geolocation is unsupported', async () => {
    vi.stubGlobal('navigator', {});
    await renderApp();
    // 起動時は知らせを出さない（押したときだけ）
    expect(screen.queryByText(/位置情報/)).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: /検索条件を開く/ }),
    );
    await userEvent.click(
      within(
        screen.getByRole('region', { name: 'こだわり条件メニュー' }),
      ).getByRole('button', { name: '現在地から探す' }),
    );
    expectNotice(
      'この環境は位置情報に対応していません。地域を選んで探せます。',
    );
    // 「地域を選んで探せます」のとおり、地域を選べる
    expect(screen.getByLabelText('検索する地域')).toBeInTheDocument();
  });
});

describe('情報パネル（A2〜A12）', () => {
  it('opens with the heading 使い方・情報 and describes Nagoya without claiming everything is free', async () => {
    await renderApp();
    const panel = await openInfo();
    expect(
      within(panel).getByText('名古屋の休憩できる場所を、地図と一覧で探せます'),
    ).toBeInTheDocument();
    expect(
      within(panel).getByRole('heading', {
        name: '使い方（3ステップ）',
        level: 3,
      }),
    ).toBeInTheDocument();
    expectNoOldWords(panel);
    // 「写真」はこのパネルに出さない（登録0件）
    expect(panel.textContent).not.toContain('写真');
    // 件数を文に固定しない
    expect(panel.textContent).not.toMatch(/\d+件/);
    expect(panel.textContent).not.toContain('確認済み');
  });

  it('lists the four seat stages exactly as the app labels them, and explains the 「？」 mark', async () => {
    await renderApp();
    const panel = await openInfo();
    const steps = within(panel).getByRole('region', {
      name: '使い方（3ステップ）',
    });
    const stages = Object.values(seatCapacityLabels).join('／');
    expect(stages).toBe('1〜2人／3〜5人／6〜10人／10人以上');
    expect(steps.textContent).toContain(`座れる人数の目安（${stages}）`);
    // 直前に挙げた4つ（屋根・座れる人数・電源・料金）のことだと分かる文
    expect(steps.textContent).toContain(
      '屋根、座れる人数の目安（1〜2人／3〜5人／6〜10人／10人以上）、電源、料金を確認できます。この4つは、分かっていないとき「？」と表示します。',
    );
    // 3ステップの中に、対象エリア・料金の言い切りが無い
    expect(steps.textContent).not.toContain('栄');
    expect(steps.textContent).not.toContain('無料スポット');
  });

  it('names buttons and filter headings that really exist on the screen', async () => {
    await renderApp();
    const panel = await openInfo();
    expect(panel.textContent).toContain(
      '検索欄の近くのボタン（無料・屋内・トイレ・充電など）',
    );
    expect(panel.textContent).toContain(
      '検索条件（カテゴリ、屋根、電源、座れる人数など）',
    );
    expect(panel.textContent).toContain('「Googleマップで徒歩ルート」');
    await userEvent.click(screen.getByRole('button', { name: '情報を閉じる' }));

    // 手順1：検索欄の近くのボタン
    const quick = screen.getByRole('group', { name: 'ワンタップ絞り込み' });
    for (const name of ['無料', '屋内', 'トイレ', '充電']) {
      expect(within(quick).getByRole('button', { name })).toBeInTheDocument();
    }
    // 手順1：検索条件の項目
    await userEvent.click(
      screen.getByRole('button', { name: /検索条件を開く/ }),
    );
    const filterPanel = screen.getByRole('region', {
      name: 'こだわり条件メニュー',
    });
    expect(within(filterPanel).getByLabelText('カテゴリ')).toBeInTheDocument();
    for (const name of [/屋根/, /電源/, /座れる人数/]) {
      expect(
        within(filterPanel).getByRole('group', { name }),
      ).toBeInTheDocument();
    }
    // 手順2：人数の段階は、検索条件の選択肢と同じ表記
    const seats = within(filterPanel).getByRole('group', {
      name: /座れる人数/,
    });
    for (const label of Object.values(seatCapacityLabels)) {
      expect(
        within(seats).getByRole('button', { name: label }),
      ).toBeInTheDocument();
    }
    await userEvent.click(
      screen.getByRole('button', { name: /検索条件を閉じる/ }),
    );

    // 手順3：ボタンの名前と、Googleマップへ渡す値（出発地・現在地を付けない）
    await userEvent.click(
      screen.getByRole('button', { name: /スポット一覧を開く/ }),
    );
    await userEvent.click(screen.getByRole('button', { name: spots[0]!.name }));
    const link = screen.getByRole('link', {
      name: /^Googleマップで徒歩ルート/,
    });
    const url = new URL(link.getAttribute('href')!);
    expect(url.origin + url.pathname).toBe('https://www.google.com/maps/dir/');
    expect([...url.searchParams.keys()].sort()).toEqual([
      'api',
      'destination',
      'travelmode',
    ]);
    expect(url.searchParams.get('destination')).toBe(
      `${spots[0]!.lat},${spots[0]!.lon}`,
    );
  });

  it('tells that the map centre is sent when submitting a spot, and keeps the location notes', async () => {
    await renderApp();
    const panel = await openInfo();
    const about = within(panel).getByRole('region', {
      name: 'このアプリについて',
    });
    expect(about.textContent).toContain(
      'スポットを投稿するときは、地図の中心の位置が送られます',
    );
    expect(about.textContent).toContain(
      '現在地は許可した場合だけ取得し、保存しません。',
    );
    expect(about.textContent).toContain(
      '現在地の座標を自動で送信することはありません。',
    );
    expect(about.textContent).toContain(
      '地図を表示すると、表示している範囲（現在地を表示しているときは、その周辺）とIPアドレスがOpenFreeMapに伝わります。',
    );
    expect(about.textContent).toContain(
      '現在地を地図の中心に表示したまま投稿すると、その位置が投稿の場所として保存され、公開されます。',
    );
    // 「現在地座標は送信しません」と言い切らない（投稿では、現在地を中心にしたままなら送られる）
    expect(about.textContent).not.toContain('現在地座標は送信しません');
    expect(about.textContent).not.toContain('保存も送信もしません');
    expect(about.textContent).toContain(
      'ピンは施設の代表位置、または個別のベンチの記録上の位置です。利用者の投稿のピンは、投稿した人が選んだ位置です。',
    );
  });

  it('keeps the provisional buttons, the LINE card and the demand telemetry unchanged', async () => {
    window.localStorage.clear();
    await renderApp();
    const panel = await openInfo();
    expect(
      within(panel).getByRole('heading', {
        name: 'LINE公式アカウントでマップを常備',
      }),
    ).toBeInTheDocument();
    expect(within(panel).getByText('おすすめ再訪導線')).toBeInTheDocument();
    expect(
      within(panel).getByText(
        '栄や矢場町で歩き疲れたとき、ブラウザで検索し直さなくてもLINEのトーク画面から1秒で無料休憩マップを開けます。',
      ),
    ).toBeInTheDocument();
    expect(
      within(panel).getByRole('button', {
        name: 'LINE公式アカウントを友だち追加（無料）',
      }),
    ).toBeInTheDocument();
    expect(
      within(panel).getByText('近日公開機能の需要計測（テスト集計）'),
    ).toBeInTheDocument();
    expect(
      within(panel).getByRole('button', { name: '集計をリセット' }),
    ).toBeInTheDocument();
    for (const name of ['利用規約', 'プライバシーポリシー', '運営者向け管理']) {
      expect(within(panel).getByRole('link', { name })).toBeInTheDocument();
    }
    await userEvent.click(screen.getByRole('button', { name: '情報を閉じる' }));

    // 詳細の仮ボタン「滞在しやすさ評価」と LINE の案内
    const detail = await openDetail(spots[0]!.name);
    expect(
      within(detail).getByText('みんなの滞在しやすさ評価'),
    ).toBeInTheDocument();
    expect(within(detail).getByText('5段階評価（準備中）')).toBeInTheDocument();
    expect(
      within(detail).getByRole('button', { name: '評価する' }),
    ).toBeInTheDocument();
    expect(
      within(detail).getByRole('button', {
        name: /次回もすぐ開くなら.*LINEで常備/,
      }),
    ).toBeInTheDocument();
  });
});

describe('検索（A13・A14）', () => {
  it('uses a placeholder that does not promise free spots, and explains 「？」 at the top of the filter panel', async () => {
    await renderApp();
    const search = screen.getByRole('combobox', { name: 'スポット名・場所' });
    expect(search).toHaveAttribute('placeholder', '休める場所を探す');
    await userEvent.click(
      screen.getByRole('button', { name: /検索条件を開く/ }),
    );
    const filterPanel = screen.getByRole('region', {
      name: 'こだわり条件メニュー',
    });
    // パネルの先頭の要素に出る
    expect(filterPanel.firstElementChild?.textContent).toBe(
      '屋根・座れる人数・電源・料金が分かっていないスポットは「？」と表示します',
    );
    expectNoOldWords(filterPanel);
  });

  it('keeps the provisional buttons of the search screen', async () => {
    window.localStorage.clear();
    await renderApp();
    await userEvent.click(
      screen.getByRole('combobox', { name: 'スポット名・場所' }),
    );
    const full = screen.getByRole('region', { name: '全画面検索' });
    for (const text of [
      '保存済みスポット',
      'ログインして保存',
      'お気に入り',
      'マイリスト',
      'ログインして作成',
    ]) {
      expect(within(full).getAllByText(text).length).toBeGreaterThanOrEqual(1);
    }
    expect(
      within(full).getAllByText('ログインしてスポットを保存').length,
    ).toBeGreaterThanOrEqual(1);
  });
});

describe('設備の見出し（確認済み設備 → 設備（出典の記載））', () => {
  it('shows the facilities under 設備（出典の記載） and never calls them 確認済み', async () => {
    const target = {
      ...spots[0]!,
      facilities: ['テスト用ベンチ', 'テスト用の机（現物は未確認）'],
    };
    await renderApp([target]);
    await userEvent.click(
      screen.getByRole('button', { name: /スポット一覧を開く/ }),
    );
    // 一覧のカード
    expect(
      within(screen.getByRole('article', { name: target.name })).getByText(
        '設備（出典の記載）：テスト用ベンチ・テスト用の机（現物は未確認）',
      ),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('確認済み設備');

    // 詳細
    await userEvent.click(screen.getByRole('button', { name: target.name }));
    await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
    const detail = screen.getByRole('region', { name: target.name });
    expect(
      within(detail).getByText(
        '設備（出典の記載）：テスト用ベンチ・テスト用の机（現物は未確認）',
      ),
    ).toBeInTheDocument();
    expect(detail.textContent).not.toContain('確認済み');
    expect(document.body.textContent).not.toContain('確認済み設備');
  });

  it('does not show the facilities heading for a spot without facilities', async () => {
    const target = { ...spots[0]!, facilities: [] };
    await renderApp([target]);
    await userEvent.click(
      screen.getByRole('button', { name: /スポット一覧を開く/ }),
    );
    // 一覧のカードそのものは出ている（利用条件の文）
    expect(
      within(screen.getByRole('article', { name: target.name })).getByText(
        target.conditions,
      ),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('設備（出典の記載）');
    expect(document.body.textContent).not.toContain('確認済み設備');

    await userEvent.click(screen.getByRole('button', { name: target.name }));
    await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
    const detail = screen.getByRole('region', { name: target.name });
    expect(within(detail).getByText(target.conditions)).toBeInTheDocument();
    expect(detail.textContent).not.toContain('設備（出典の記載）');
    expect(detail.textContent).not.toContain('設備：');
    expect(document.body.textContent).not.toContain('確認済み設備');
  });
});

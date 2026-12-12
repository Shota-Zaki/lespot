import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SubmissionModeration } from '../src/admin/SubmissionModeration';
import {
  SubmitSheet,
  resetSubmitSheetMemory,
} from '../src/components/sheets/SubmitSheet';
import { ReviewSection } from '../src/components/spots/ReviewSection';
import { SubmissionDetail } from '../src/components/spots/SubmissionDetail';
import { loadLocalFavorites, useFavorites } from '../src/hooks/useFavorites';
import type { AuthState } from '../src/lib/authClient';
import type { PublicSubmission } from '../src/lib/submissionRules';

// 共通の決まりをまとめる前と、画面の表示・端末の保存が変わっていないこと。
// 変えてよいのは「端末に残っていた、先頭が - の ID を読み込み時に捨てる」だけ。

const STORAGE_KEY = 'lespot.favorites.v1';
/** まとめる前に画面が使っていた、ゆるい形 */
const OLD_LOOSE_ID = /^[a-z0-9-]{1,64}$/;

/** まとめる前の、投稿欄の名前の文（口コミ・スポット投稿で同じ） */
function oldNameLine(name: string): string {
  const trimmed = name.trim();
  return trimmed
    ? `アカウントの表示名「${trimmed.slice(0, 40)}」で公開されます。`
    : '「利用者」という名前で公開されます。';
}

const NAMES = [
  'ざき',
  '  ざき  ',
  '　ざき　',
  'あ'.repeat(40),
  'あ'.repeat(41),
  `  ${'あ'.repeat(41)}  `,
  `${'あ'.repeat(39)} い`,
  '',
  '   ',
  '　',
  '😀'.repeat(20),
  '😀'.repeat(21),
  `a${'😀'.repeat(20)}`,
];

function signedInAs(name: string): AuthState {
  return {
    status: 'signedIn',
    providers: { google: true, line: false },
    user: { name, image: null },
  };
}

function renderSheet(auth: AuthState) {
  return render(
    <SubmitSheet
      auth={auth}
      center={{ lat: 35.17, lon: 136.9 }}
      centerIsCurrentLocation={false}
      openedOnPreview={false}
      onRequestLogin={() => {}}
      onShowOnMap={() => {}}
      onPublishedChange={() => {}}
      onClose={() => {}}
    />,
  );
}

function submission(change: Record<string, unknown>) {
  return {
    id: 'sub-1',
    name: '架空テスト用の投稿ベンチ',
    category: 'rest',
    lat: 35.171,
    lon: 136.909,
    cost: 'unknown',
    note: '',
    authorName: 'のだ',
    publishedBy: null,
    status: 'pending',
    createdAt: '2026-12-05T03:00:00.000Z',
    mine: false,
    myVote: null,
    confirms: 0,
    wrongs: 0,
    ...change,
  };
}

beforeEach(() => {
  window.localStorage.clear();
  resetSubmitSheetMemory();
});

describe('saved favorites on the device', () => {
  const IDS = [
    'a',
    '0',
    'a'.repeat(64),
    'a'.repeat(65),
    `a${'-'.repeat(63)}`,
    'a-',
    'a--b',
    'spot-a',
    'A',
    'a_b',
    'a b',
    '',
    '-',
    '-a',
    '--',
    `-${'a'.repeat(63)}`,
  ];

  it('keeps every id it kept before, except the ones that start with a hyphen', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(IDS));
    expect(loadLocalFavorites()).toEqual(
      IDS.filter((id) => OLD_LOOSE_ID.test(id) && !id.startsWith('-')),
    );
    expect(loadLocalFavorites()).toEqual([
      'a',
      '0',
      'a'.repeat(64),
      `a${'-'.repeat(63)}`,
      'a-',
      'a--b',
      'spot-a',
    ]);
  });

  it('returns an empty list, without throwing, when only hyphen ids are saved', () => {
    window.localStorage.setItem(STORAGE_KEY, '["-a","-","--"]');
    expect(loadLocalFavorites()).toEqual([]);
  });

  it('reads 200 saved ids as they are and only the first 200 of 201', () => {
    const ids = Array.from({ length: 201 }, (_, n) => `s-${n}`);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids.slice(0, 200)));
    expect(loadLocalFavorites()).toEqual(ids.slice(0, 200));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    expect(loadLocalFavorites()).toEqual(ids.slice(0, 200));
  });

  it('saves the 200th favorite on the device and refuses the 201st', async () => {
    const ids = Array.from({ length: 199 }, (_, n) => `s-${n}`);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    const { result } = renderHook(() => useFavorites(false));

    let message: string | null = 'not called';
    await act(async () => {
      message = await result.current.toggle('last-one');
    });
    expect(message).toBeNull();
    expect(result.current.ids).toHaveLength(200);
    expect(
      JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]'),
    ).toEqual([...ids, 'last-one']);

    await act(async () => {
      message = await result.current.toggle('one-more');
    });
    expect(message).toBe('保存できる件数の上限に達しています');
    expect(result.current.ids).toHaveLength(200);
    expect(result.current.has('one-more')).toBe(false);
    expect(
      JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]'),
    ).toEqual([...ids, 'last-one']);

    // 上限のときも、外すことはできる
    await act(async () => {
      message = await result.current.toggle('last-one');
    });
    expect(message).toBeNull();
    expect(result.current.ids).toHaveLength(199);
  });

  it('hands over to the account only as many as fit under the limit', async () => {
    const local = ['-a', 'local-1', 'local-2', 'local-3'];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(local));
    const server = Array.from({ length: 198 }, (_, n) => `s-${n}`);
    const sent: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: string, init?: RequestInit) => {
        if (init?.method === 'PUT') {
          const body = JSON.parse(String(init.body)) as { add: string[] };
          sent.push(body);
          return Response.json({ spotIds: [...server, ...body.add] });
        }
        return Response.json({ spotIds: server });
      }),
    );
    const { result } = renderHook(() => useFavorites(true));
    await vi.waitFor(() => expect(result.current.ids).toHaveLength(200));
    // 先頭が - の ID は送らない。上限に収まる2件だけ送り、残りは端末に残す
    expect(sent).toEqual([{ add: ['local-1', 'local-2'] }]);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('["local-3"]');
  });
});

describe('the name shown before posting', () => {
  it.each(NAMES.map((name) => [JSON.stringify(name).slice(0, 30), name]))(
    'shows the same line as before for %s in the submit sheet',
    (_label, name) => {
      const { container } = renderSheet(signedInAs(name));
      expect(container.textContent).toContain(
        `${oldNameLine(name)}写真やURLは投稿できません。`,
      );
    },
  );

  it.each(NAMES.map((name) => [JSON.stringify(name).slice(0, 30), name]))(
    'shows the same line as before for %s in the review form',
    async (_label, name) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ reviews: [] })),
      );
      const { container } = render(
        <ReviewSection
          spotId="spot-a"
          signedIn
          userName={name}
          onRequestLogin={() => {}}
        />,
      );
      await userEvent.click(
        screen.getByRole('button', { name: '口コミを見る' }),
      );
      const box = await screen.findByRole('textbox', { name: '口コミを書く' });
      expect(container.textContent).toContain(oldNameLine(name));
      // 入力欄の上限と、残りの表示は 400 のまま
      expect(box).toHaveAttribute('maxlength', '400');
      expect(container.textContent).toContain('0/400');
    },
  );

  it('shows the fallback line in the review form when no name is passed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ reviews: [] })),
    );
    const { container } = render(
      <ReviewSection spotId="spot-a" signedIn onRequestLogin={() => {}} />,
    );
    await userEvent.click(screen.getByRole('button', { name: '口コミを見る' }));
    await screen.findByRole('textbox', { name: '口コミを書く' });
    expect(container.textContent).toContain(
      '「利用者」という名前で公開されます。',
    );
  });
});

describe('cost labels on the screens', () => {
  it.each([
    ['unknown', '未確認'],
    ['free', '無料'],
    ['paid', '有料'],
  ] as const)('shows %s as %s in the detail of a post', (cost, label) => {
    const { container } = render(
      <SubmissionDetail
        submission={
          {
            ...submission({ status: 'published', publishedBy: 'users' }),
            cost,
          } as unknown as PublicSubmission
        }
        signedIn={false}
        onHidden={() => {}}
      />,
    );
    const fact = [...container.querySelectorAll('dt')].find(
      (dt) => dt.textContent === '料金',
    )?.parentElement;
    expect(fact?.querySelector('dd')?.textContent).toBe(label);
  });

  it('shows the cost of each waiting post in the submit sheet', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          submissions: [
            submission({ id: 'p1', name: '架空の投稿A', cost: 'unknown' }),
            submission({ id: 'p2', name: '架空の投稿B', cost: 'free' }),
            submission({ id: 'p3', name: '架空の投稿C', cost: 'paid' }),
            // 知らない料金は、まとめる前と同じく「未確認」として読む（src/lib/submissionApi.ts）
            submission({ id: 'p4', name: '架空の投稿D', cost: 'cheap' }),
          ],
        }),
      ),
    );
    renderSheet(signedInAs('ざき'));
    await userEvent.click(screen.getByRole('button', { name: '確認待ち' }));
    const meta = async (name: string) =>
      (await screen.findByText(name)).closest('li')?.querySelector('span')
        ?.textContent;
    expect(await meta('架空の投稿A')).toBe(
      'ベンチ・休憩スペース・料金：未確認・のだ',
    );
    expect(await meta('架空の投稿B')).toBe(
      'ベンチ・休憩スペース・料金：無料・のだ',
    );
    expect(await meta('架空の投稿C')).toBe(
      'ベンチ・休憩スペース・料金：有料・のだ',
    );
    expect(await meta('架空の投稿D')).toBe(
      'ベンチ・休憩スペース・料金：未確認・のだ',
    );
  });

  it('shows the cost of each post on the admin screen, unknown values as 未確認', async () => {
    const rows = [
      submission({ id: 'a1', name: '架空の投稿A', cost: 'unknown' }),
      submission({ id: 'a2', name: '架空の投稿B', cost: 'free' }),
      submission({ id: 'a3', name: '架空の投稿C', cost: 'paid' }),
      submission({ id: 'a4', name: '架空の投稿D', cost: 'cheap' }),
      submission({ id: 'a5', name: '架空の投稿E', cost: '' }),
      submission({ id: 'a6', name: '架空の投稿F', cost: null }),
      submission({ id: 'a7', name: '架空の投稿G', cost: 'FREE' }),
    ];
    const withoutCost: Record<string, unknown> = submission({
      id: 'a8',
      name: '架空の投稿H',
    });
    delete withoutCost.cost;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ submissions: [...rows, withoutCost] })),
    );
    render(<SubmissionModeration token="test-admin-token" />);
    await userEvent.click(screen.getByRole('button', { name: '読み込む' }));
    const line = async (name: string) =>
      (await screen.findByText(name)).closest('p')?.nextElementSibling
        ?.textContent;
    expect(await line('架空の投稿A')).toBe(
      'ベンチ・休憩スペース・料金：未確認',
    );
    expect(await line('架空の投稿B')).toBe('ベンチ・休憩スペース・料金：無料');
    expect(await line('架空の投稿C')).toBe('ベンチ・休憩スペース・料金：有料');
    for (const name of [
      '架空の投稿D',
      '架空の投稿E',
      '架空の投稿F',
      '架空の投稿G',
      '架空の投稿H',
    ])
      expect([name, await line(name)]).toEqual([
        name,
        'ベンチ・休憩スペース・料金：未確認',
      ]);
  });
});

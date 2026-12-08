import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Admin from '../src/admin/Admin';
import type { Spot } from '../src/lib/validation';

// 管理画面の設備の3択の追加観点（テスト役）。fetch をモックし、PUT の本文だけを見る。

const AMENITY_LABELS = ['屋内（屋根付き）', 'トイレ', '充電', '机', '自販機'];

const base: Spot = {
  id: '',
  name: '',
  category: 'rest',
  cost: 'free',
  lat: 35.1709,
  lon: 136.9084,
  address: '名古屋市中区栄3',
  conditions: '無料で休憩できる',
  facilities: ['ベンチ3台'],
  sourceUrl: 'https://example.com/source',
  sourceLabel: '現地調査記録',
  rights: '独自調査',
  verifiedAt: '2026-12-01',
  validUntil: '2027-12-01',
  published: true,
  fixture: false,
};

const onlyLevels: Spot = {
  ...base,
  id: 'extra-levels',
  name: '段階だけの場所',
  amenities: { roofLevel: 'roofed', costTier: 'free' },
};
const onlySeating: Spot = {
  ...base,
  id: 'extra-seating',
  name: '椅子だけの場所',
  amenities: { seatingTypes: ['bench', 'chair'] },
};
const singulars: Spot = {
  ...base,
  id: 'extra-singular',
  name: '喫煙所',
  category: 'smoking',
  smokingArea: 'outdoor',
  facilities: [],
  photos: [
    { url: '/photos/a.jpg', role: 'spot' },
    { url: '/photos/b.jpg', role: 'landmark', caption: '目印' },
  ],
  amenities: {
    toilet: false,
    desk: true,
    powerLevel: 'outlet',
    stayDuration: 'medium_1h',
  },
};
const full: Spot = {
  ...base,
  id: 'extra-full',
  name: '全部入り',
  facilities: ['屋根あり', 'コンセントあり', 'トイレあり'],
  amenities: {
    indoor: false,
    toilet: true,
    power: true,
    desk: false,
    vendingMachine: true,
    seatingTypes: ['bench'],
    roofLevel: 'roofed',
    powerLevels: ['outlet', 'usb'],
    deskLevel: 'side_table',
    costTier: 'free',
    acLevel: 'weak',
    wifiLevel: 'yes',
    smokingLevel: 'no_smoking',
    stayDurations: ['short_15m', 'long'],
  },
};

type PutBody = { revision: number; data: { schemaVersion: 1; spots: Spot[] } };

function mockApi(initial: Spot[]) {
  const puts: PutBody[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as PutBody;
        puts.push(body);
        return {
          ok: true,
          json: async () => ({ revision: body.revision + 1, data: body.data }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          revision: 1,
          data: { schemaVersion: 1, spots: structuredClone(initial) },
        }),
      };
    }),
  );
  return {
    lastSpots: () => puts.at(-1)!.data.spots,
    lastRaw: () => JSON.stringify(puts.at(-1)),
    putCount: () => puts.length,
  };
}

async function login() {
  render(<Admin />);
  await userEvent.type(screen.getByLabelText('管理キー'), 'secret-key');
  await userEvent.click(screen.getByRole('button', { name: 'ログイン' }));
  await screen.findByRole('heading', { name: '新しいスポットを追加' });
}

async function save(api: ReturnType<typeof mockApi>, button: string) {
  const before = api.putCount();
  await userEvent.click(screen.getByRole('button', { name: button }));
  await waitFor(() => expect(api.putCount()).toBe(before + 1));
  await screen.findByText('DBへ保存しました。公開地図にも反映されます。');
}

async function openEdit(index: number) {
  await userEvent.click(
    screen.getAllByRole('button', { name: '編集' })[index]!,
  );
  await screen.findByRole('heading', { name: 'スポットを編集' });
}

const choice = (label: string) =>
  screen.getByLabelText(label) as HTMLSelectElement;
const facilitiesBox = () =>
  screen.getByRole('textbox', {
    name: '設備（出典の記載）',
  }) as HTMLTextAreaElement;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('管理画面の設備（追加観点）', () => {
  it('いろいろな既存スポットを順に開いて何も変えずに保存しても、全スポットが変わらない', async () => {
    const initial = [onlyLevels, onlySeating, singulars, full];
    const api = mockApi(initial);
    await login();
    for (const index of [0, 1, 2, 3]) {
      await openEdit(index);
      await save(api, '変更を保存');
      expect(api.lastSpots()).toEqual(initial);
    }
    expect(api.lastRaw()).not.toContain('null');
  });

  it('全部入りのスポットで1つだけ変えても、ほかのキー（段階・椅子）は残る', async () => {
    const api = mockApi([full]);
    await login();
    await openEdit(0);
    expect(choice('屋内（屋根付き）')).toHaveValue('no');
    expect(choice('トイレ')).toHaveValue('yes');
    await userEvent.selectOptions(choice('トイレ'), '未確認');
    await userEvent.selectOptions(choice('屋内（屋根付き）'), 'あり');
    await save(api, '変更を保存');
    const expected = { ...full.amenities, indoor: true };
    delete expected.toilet;
    expect(api.lastSpots()[0]!.amenities).toEqual(expected);
    expect(api.lastSpots()[0]!.facilities).toEqual(full.facilities);
  });

  it('段階のキーだけのスポットを開くと5つとも未確認で、保存しても真偽値を足さない', async () => {
    const api = mockApi([onlyLevels]);
    await login();
    await openEdit(0);
    for (const label of AMENITY_LABELS) expect(choice(label)).toHaveValue('');
    await save(api, '変更を保存');
    expect(api.lastSpots()[0]!.amenities).toEqual({
      roofLevel: 'roofed',
      costTier: 'free',
    });
  });

  it('編集中の変更は、別のスポットを開くか新規登録に切り替えると残らない', async () => {
    const api = mockApi([full, onlyLevels]);
    await login();
    await openEdit(0);
    await userEvent.selectOptions(choice('充電'), 'なし');
    await userEvent.type(facilitiesBox(), '{Enter}追記');
    await openEdit(1);
    expect(choice('充電')).toHaveValue('');
    expect(facilitiesBox()).toHaveValue('ベンチ3台');
    await openEdit(0);
    expect(choice('充電')).toHaveValue('yes');
    expect(facilitiesBox()).toHaveValue('屋根あり\nコンセントあり\nトイレあり');

    await userEvent.click(screen.getByRole('button', { name: '新規登録' }));
    await screen.findByRole('heading', { name: '新しいスポットを追加' });
    for (const label of AMENITY_LABELS) expect(choice(label)).toHaveValue('');
    expect(facilitiesBox()).toHaveValue('');
    expect(api.putCount()).toBe(0);
  });

  it('設備のテキストが空のスポットを開いて保存すると facilities は空の配列のまま', async () => {
    const api = mockApi([singulars]);
    await login();
    await openEdit(0);
    expect(facilitiesBox()).toHaveValue('');
    await save(api, '変更を保存');
    expect(api.lastSpots()[0]!.facilities).toEqual([]);
    expect(api.lastSpots()).toEqual([singulars]);
  });

  it('設備のテキストを空白・空行だけにして保存すると facilities は空の配列', async () => {
    const api = mockApi([full]);
    await login();
    await openEdit(0);
    await userEvent.clear(facilitiesBox());
    await userEvent.type(facilitiesBox(), '  {Enter}{Enter} ');
    expect(facilitiesBox()).toHaveValue('  \n\n ');
    await save(api, '変更を保存');
    expect(api.lastSpots()[0]!.facilities).toEqual([]);
  });

  it('椅子の種類を付けて外しても、真偽値は増えず amenities を送らない', async () => {
    const api = mockApi([{ ...base, id: 'extra-plain', name: '何もない' }]);
    await login();
    await openEdit(0);
    await userEvent.click(screen.getByLabelText('ベンチ'));
    await userEvent.click(screen.getByLabelText('ベンチ'));
    await save(api, '変更を保存');
    expect('amenities' in api.lastSpots()[0]!).toBe(false);
  });

  it('3択はラベルと注記（aria-describedby）が結び付き、注記は未確認を保存しないと伝える', async () => {
    mockApi([]);
    await login();
    for (const label of AMENITY_LABELS) {
      // 名前はラベルの文字だけ（選んでいる値を含まない。aria-labelledby）
      const select = screen.getByRole('combobox', { name: label });
      expect(select).toBe(choice(label));
      expect(select).toHaveAccessibleName(label);
      expect(select).toHaveAccessibleDescription(
        expect.stringContaining('未確認'),
      );
    }
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Admin from '../src/admin/Admin';
import type { Spot } from '../src/lib/validation';

// 管理画面の設備の3択（未確認／あり／なし）と、保存し直しで値が変わらないことを確かめる。
// fetch をモックし、PUT /api/admin/spots の本文だけを見る（本番・管理キーには触れない）。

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

/** (a) amenities なし */
const spotA: Spot = { ...base, id: 'admin-a', name: '設備なしの場所' };
/** (b) 屋内あり・充電なし */
const spotB: Spot = {
  ...base,
  id: 'admin-b',
  name: '屋内ありの場所',
  amenities: { indoor: true, power: false },
};
/** (c) 管理画面に入力欄の無いキーも含む */
const spotC: Spot = {
  ...base,
  id: 'admin-c',
  name: '全部入りの場所',
  accessNote: '栄駅8番出口徒歩2分',
  seatCapacity: '3-5',
  seatDetail: '約4席',
  photos: [{ url: '/photos/admin-c.jpg', role: 'spot', caption: '入口' }],
  amenities: {
    indoor: false,
    toilet: true,
    power: true,
    desk: false,
    vendingMachine: true,
    seatingTypes: ['bench'],
    roofLevel: 'roofed',
    powerLevels: ['outlet'],
    deskLevel: 'side_table',
    costTier: 'free',
    acLevel: 'weak',
    wifiLevel: 'yes',
    smokingLevel: 'no_smoking',
    stayDurations: ['short_15m'],
  },
};

type PutBody = {
  revision: number;
  data: { schemaVersion: 1; spots: Spot[] };
};

function mockApi(initial: Spot[]) {
  const puts: PutBody[] = [];
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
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
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    lastSpots: () => puts.at(-1)!.data.spots,
    putCount: () => puts.length,
  };
}

async function login() {
  render(<Admin />);
  await userEvent.type(screen.getByLabelText('管理キー'), 'secret-key');
  await userEvent.click(screen.getByRole('button', { name: 'ログイン' }));
  await screen.findByRole('heading', { name: '新しいスポットを追加' });
}

async function fillNewSpot(id: string) {
  await userEvent.type(
    screen.getByLabelText('ID（英小文字・数字・ハイフン）'),
    id,
  );
  await userEvent.type(screen.getByLabelText('名称'), '新しい場所');
  await userEvent.type(screen.getByLabelText('住所'), '名古屋市中区栄3');
  await userEvent.type(screen.getByLabelText('休憩利用条件'), '無料');
  await userEvent.type(
    screen.getByLabelText('出典URL（HTTPS）'),
    'https://example.com/new',
  );
  await userEvent.type(screen.getByLabelText('出典名'), '現地調査記録');
  await userEvent.type(screen.getByLabelText('出典の権利・利用根拠'), '独自');
}

async function saveAndWait(
  api: ReturnType<typeof mockApi>,
  button: '変更を保存' | 'スポットを登録',
) {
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

function choice(label: string) {
  return screen.getByLabelText(label) as HTMLSelectElement;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('管理画面の設備（未確認／あり／なし）', () => {
  it('5つの設備は3択で、真偽値のチェックボックスは無い（椅子の種類はチェックボックスのまま）', async () => {
    mockApi([]);
    await login();
    for (const label of AMENITY_LABELS) {
      const select = choice(label);
      expect(select.tagName).toBe('SELECT');
      expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
        '未確認',
        'あり',
        'なし',
      ]);
      expect(select).toHaveDisplayValue('未確認');
    }
    const checkboxNames = screen
      .getAllByRole('checkbox')
      .map((box) => box.closest('label')?.textContent ?? '');
    expect(checkboxNames).toHaveLength(8);
    expect(checkboxNames).toContain('ベンチ');
    for (const name of checkboxNames) {
      expect(name).not.toMatch(/屋内|トイレ|充電|机|自販機/);
    }
  });

  it('新規で何も選ばずに登録すると amenities を送らない', async () => {
    const api = mockApi([]);
    await login();
    await fillNewSpot('new-plain');
    await saveAndWait(api, 'スポットを登録');
    const saved = api.lastSpots()[0]!;
    expect(saved.id).toBe('new-plain');
    expect('amenities' in saved).toBe(false);
  });

  it('新規で屋内＝あり・充電＝なしを選ぶと、その2つだけを送る', async () => {
    const api = mockApi([]);
    await login();
    await fillNewSpot('new-indoor');
    await userEvent.selectOptions(choice('屋内（屋根付き）'), 'あり');
    await userEvent.selectOptions(choice('充電'), 'なし');
    await saveAndWait(api, 'スポットを登録');
    const amenities = api.lastSpots()[0]!.amenities!;
    expect(amenities).toEqual({ indoor: true, power: false });
    expect(Object.keys(amenities).sort()).toEqual(['indoor', 'power']);
  });

  it('編集で開くと、元の値（あり／なし／未確認）がそのまま選ばれている', async () => {
    mockApi([spotA, spotB]);
    await login();
    await openEdit(1);
    expect(choice('屋内（屋根付き）')).toHaveValue('yes');
    expect(choice('充電')).toHaveValue('no');
    for (const label of ['トイレ', '机', '自販機']) {
      expect(choice(label)).toHaveValue('');
    }
    await openEdit(0);
    for (const label of AMENITY_LABELS) {
      expect(choice(label)).toHaveValue('');
    }
  });

  it('何も変えずに保存し直しても、どのスポットの値も変わらない', async () => {
    const initial = [spotA, spotB, spotC];
    const api = mockApi(initial);
    await login();
    for (const index of [0, 1, 2]) {
      await openEdit(index);
      await saveAndWait(api, '変更を保存');
      expect(api.lastSpots()).toEqual(initial);
    }
    // (c) の入力欄の無いキーも残る
    expect(api.lastSpots()[2]!.amenities).toEqual(spotC.amenities);
  });

  it('「なし」を「未確認」に戻すとキーを外し、全部未確認なら amenities を送らない', async () => {
    const api = mockApi([spotA, spotB]);
    await login();
    await openEdit(1);
    await userEvent.selectOptions(choice('充電'), '未確認');
    await saveAndWait(api, '変更を保存');
    const afterPower = api.lastSpots()[1]!;
    expect(afterPower.amenities).toEqual({ indoor: true });
    expect('power' in afterPower.amenities!).toBe(false);
    expect(api.lastSpots()[0]).toEqual(spotA);

    await openEdit(1);
    await userEvent.selectOptions(choice('屋内（屋根付き）'), '未確認');
    await saveAndWait(api, '変更を保存');
    expect('amenities' in api.lastSpots()[1]!).toBe(false);
    expect(JSON.stringify(api.lastSpots())).not.toContain('null');
  });

  it('設備のテキスト欄は「設備（出典の記載）」で、書き方の説明が結び付いている', async () => {
    mockApi([spotA]);
    await login();
    const field = screen.getByRole('textbox', { name: '設備（出典の記載）' });
    const description = field.getAttribute('aria-describedby');
    expect(description).toBeTruthy();
    for (const text of ['1行に1つ', '屋根あり', '電源なし', '休憩利用条件']) {
      expect(field).toHaveAccessibleDescription(expect.stringContaining(text));
    }
    expect(document.body.textContent).not.toContain('確認済み設備');
  });

  it('設備のテキストは今までどおり改行で分け、前後の空白と空行を捨てる', async () => {
    const api = mockApi([]);
    await login();
    await fillNewSpot('new-facilities');
    fireEvent.change(
      screen.getByRole('textbox', { name: '設備（出典の記載）' }),
      { target: { value: '屋根あり\n\n コンセントあり ' } },
    );
    await saveAndWait(api, 'スポットを登録');
    expect(api.lastSpots()[0]!.facilities).toEqual([
      '屋根あり',
      'コンセントあり',
    ]);
  });

  it('設備のテキストはキーボードで改行・行の途中の空白を入力でき、保存時に分ける', async () => {
    const api = mockApi([]);
    await login();
    await fillNewSpot('new-typed');
    const field = screen.getByRole('textbox', {
      name: '設備（出典の記載）',
    }) as HTMLTextAreaElement;
    await userEvent.type(
      field,
      '屋根あり{Enter}{Enter}  コンセント あり {Enter}',
    );
    // 入力中は打った文字のまま（改行・空白を消さない）
    expect(field.value).toBe('屋根あり\n\n  コンセント あり \n');
    await saveAndWait(api, 'スポットを登録');
    expect(api.lastSpots()[0]!.facilities).toEqual([
      '屋根あり',
      'コンセント あり',
    ]);
    // 保存後は新規の空の欄に戻る
    expect(field.value).toBe('');
  });

  it('設備のテキストは開くと1行に1つで表示し、何も変えずに保存すると配列が変わらない', async () => {
    const multi: Spot = {
      ...spotA,
      id: 'admin-multi',
      name: '設備が複数の場所',
      facilities: ['屋根あり', 'コンセント あり', 'ベンチ（背もたれあり）'],
    };
    const initial = [spotA, multi];
    const api = mockApi(initial);
    await login();
    await openEdit(1);
    expect(
      screen.getByRole('textbox', { name: '設備（出典の記載）' }),
    ).toHaveValue('屋根あり\nコンセント あり\nベンチ（背もたれあり）');
    await saveAndWait(api, '変更を保存');
    expect(api.lastSpots()).toEqual(initial);
  });
});

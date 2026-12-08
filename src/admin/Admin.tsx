import { useState } from 'react';
import {
  categories,
  costs,
  seatCapacityLabels,
  seatingTypeLabels,
  smokingAreaLabels,
} from '../lib/config';
import type {
  Dataset,
  PhotoRole,
  SeatCapacity,
  SmokingArea,
  SeatingType,
  Spot,
  SpotAmenities,
  SpotPhoto,
} from '../lib/validation';
import { ReviewModeration } from './ReviewModeration';
import { SubmissionModeration } from './SubmissionModeration';
import styles from './Admin.module.css';

type Stored = { revision: number; data: Dataset };

type AmenityBooleanKey =
  'indoor' | 'toilet' | 'power' | 'desk' | 'vendingMachine';

/** 未確認／あり／なしの3択。未確認はキーを持たない（`undefined`）で保存する */
const AMENITY_CHOICES: ReadonlyArray<{
  key: AmenityBooleanKey;
  label: string;
}> = [
  { key: 'indoor', label: '屋内（屋根付き）' },
  { key: 'toilet', label: 'トイレ' },
  { key: 'power', label: '充電' },
  { key: 'desk', label: '机' },
  { key: 'vendingMachine', label: '自販機' },
];

const AMENITY_NOTE_ID = 'admin-amenity-note';
const FACILITIES_HELP_ID = 'admin-facilities-help';
/**
 * select のラベルの文字の id。select は label の中にあるので、そのままだと Chrome は選んでいる値も名前に入れる
 * （読み上げで値が2回読まれる）。aria-labelledby でラベルの文字だけを名前にする
 */
const SELECT_LABEL_ID = {
  category: 'admin-select-label-category',
  cost: 'admin-select-label-cost',
  smokingArea: 'admin-select-label-smoking-area',
  seatCapacity: 'admin-select-label-seat-capacity',
  amenity: (key: AmenityBooleanKey) => `admin-select-label-amenity-${key}`,
  photoRole: (index: number) => `admin-select-label-photo-role-${index}`,
};

function amenityChoiceValue(value: boolean | undefined): '' | 'yes' | 'no' {
  if (value === true) return 'yes';
  if (value === false) return 'no';
  return '';
}

const SEATING_CHECKBOXES: ReadonlyArray<{
  value: SeatingType;
  label: string;
}> = [
  { value: 'bench', label: seatingTypeLabels.bench },
  { value: 'bench_backrest', label: seatingTypeLabels.bench_backrest },
  { value: 'bench_backless', label: seatingTypeLabels.bench_backless },
  { value: 'chair', label: seatingTypeLabels.chair },
  { value: 'single_chair', label: seatingTypeLabels.single_chair },
  { value: 'counter', label: seatingTypeLabels.counter },
  { value: 'sofa', label: seatingTypeLabels.sofa },
  { value: 'other', label: seatingTypeLabels.other },
];

const PHOTO_ROLE_OPTIONS: ReadonlyArray<{
  value: PhotoRole;
  label: string;
}> = [
  { value: 'spot', label: '場所の写真' },
  { value: 'landmark', label: '目印の写真' },
  { value: 'extra', label: '追加写真' },
];

function blank(): Spot {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: '',
    name: '',
    category: 'rest',
    cost: 'free',
    lat: 35.1709,
    lon: 136.9084,
    address: '',
    accessNote: undefined,
    seatCapacity: undefined,
    smokingArea: undefined,
    seatDetail: undefined,
    // 屋内・トイレ・充電・机・自販機は未確認（キーなし）で始める
    amenities: { seatingTypes: [] },
    photos: [],
    conditions: '',
    facilities: [],
    sourceUrl: '',
    sourceLabel: '',
    rights: '',
    verifiedAt: today,
    validUntil: today,
    published: true,
    fixture: false,
  };
}

function normalizeDraftForSave(draft: Spot): Spot {
  const cleanedPhotos: SpotPhoto[] = (draft.photos ?? [])
    .map((p) => {
      const url = p.url.trim();
      const caption = p.caption?.trim();
      return {
        url,
        ...(caption ? { caption } : {}),
        ...(p.role ? { role: p.role } : {}),
      };
    })
    .filter((p) => p.url.length > 0);

  const rawAmenities = draft.amenities;
  const cleanedAmenities: SpotAmenities | undefined = rawAmenities
    ? {
        ...(typeof rawAmenities.indoor === 'boolean'
          ? { indoor: rawAmenities.indoor }
          : {}),
        ...(typeof rawAmenities.toilet === 'boolean'
          ? { toilet: rawAmenities.toilet }
          : {}),
        ...(typeof rawAmenities.power === 'boolean'
          ? { power: rawAmenities.power }
          : {}),
        ...(typeof rawAmenities.desk === 'boolean'
          ? { desk: rawAmenities.desk }
          : {}),
        ...(typeof rawAmenities.vendingMachine === 'boolean'
          ? { vendingMachine: rawAmenities.vendingMachine }
          : {}),
        ...(rawAmenities.seatingTypes && rawAmenities.seatingTypes.length > 0
          ? { seatingTypes: rawAmenities.seatingTypes }
          : {}),
        ...(rawAmenities.deskLevel
          ? { deskLevel: rawAmenities.deskLevel }
          : {}),
        ...(rawAmenities.roofLevel
          ? { roofLevel: rawAmenities.roofLevel }
          : {}),
        ...(rawAmenities.smokingLevel
          ? { smokingLevel: rawAmenities.smokingLevel }
          : {}),
        ...(rawAmenities.costTier ? { costTier: rawAmenities.costTier } : {}),
        ...(rawAmenities.acLevel ? { acLevel: rawAmenities.acLevel } : {}),
        ...(rawAmenities.wifiLevel
          ? { wifiLevel: rawAmenities.wifiLevel }
          : {}),
        ...(rawAmenities.powerLevel
          ? { powerLevel: rawAmenities.powerLevel }
          : {}),
        ...(rawAmenities.powerLevels && rawAmenities.powerLevels.length > 0
          ? { powerLevels: rawAmenities.powerLevels }
          : {}),
        ...(rawAmenities.stayDuration
          ? { stayDuration: rawAmenities.stayDuration }
          : {}),
        ...(rawAmenities.stayDurations && rawAmenities.stayDurations.length > 0
          ? { stayDurations: rawAmenities.stayDurations }
          : {}),
      }
    : undefined;

  const hasAmenityKeys =
    cleanedAmenities && Object.keys(cleanedAmenities).length > 0;

  const trimmedAccess = draft.accessNote?.trim();
  const trimmedSeatDetail = draft.seatDetail?.trim();

  const normalized: Spot = {
    id: draft.id.trim(),
    name: draft.name.trim(),
    category: draft.category,
    cost: draft.cost,
    lat: draft.lat,
    lon: draft.lon,
    address: draft.address.trim(),
    ...(trimmedAccess ? { accessNote: trimmedAccess } : {}),
    ...(draft.seatCapacity ? { seatCapacity: draft.seatCapacity } : {}),
    ...(draft.category === 'smoking' && draft.smokingArea
      ? { smokingArea: draft.smokingArea }
      : {}),
    ...(trimmedSeatDetail ? { seatDetail: trimmedSeatDetail } : {}),
    ...(hasAmenityKeys ? { amenities: cleanedAmenities } : {}),
    ...(cleanedPhotos.length > 0 ? { photos: cleanedPhotos } : {}),
    conditions: draft.conditions.trim(),
    facilities: draft.facilities,
    sourceUrl: draft.sourceUrl.trim(),
    sourceLabel: draft.sourceLabel.trim(),
    rights: draft.rights.trim(),
    verifiedAt: draft.verifiedAt,
    validUntil: draft.validUntil,
    published: draft.published,
    fixture: false,
  };
  return normalized;
}

export default function Admin() {
  const [token, setToken] = useState('');
  const [record, setRecord] = useState<Stored | null>(null);
  const [draft, setDraft] = useState<Spot>(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  // 設備（出典の記載）の入力中の文字列。改行・行の途中の空白を入力中に消さないよう、
  // 配列への分割は保存するときだけ行う
  const [facilitiesText, setFacilitiesText] = useState('');

  async function request(
    method: 'GET' | 'PUT',
    body?: unknown,
  ): Promise<Stored> {
    const response = await fetch('/api/admin/spots', {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: 'no-store',
    });
    const payload: unknown = await response.json();
    if (!response.ok) {
      throw new Error(
        payload && typeof payload === 'object' && 'error' in payload
          ? String(payload.error)
          : '操作に失敗しました',
      );
    }
    return payload as Stored;
  }

  async function login() {
    setBusy(true);
    setMessage('');
    try {
      setRecord(await request('GET'));
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : '認証できませんでした',
      );
    } finally {
      setBusy(false);
    }
  }

  function change<K extends keyof Spot>(field: K, value: Spot[K]) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  /** `undefined`（未確認）はキーごと外す。`null` や `false` で埋めない */
  function setAmenityBoolean(
    key: AmenityBooleanKey,
    value: boolean | undefined,
  ) {
    setDraft((current) => {
      const amenities: SpotAmenities = { ...current.amenities };
      if (value === undefined) delete amenities[key];
      else amenities[key] = value;
      return { ...current, amenities };
    });
  }

  function toggleSeatingType(type: SeatingType, checked: boolean) {
    setDraft((current) => {
      const existing = current.amenities?.seatingTypes ?? [];
      const nextTypes = checked
        ? existing.includes(type)
          ? existing
          : [...existing, type]
        : existing.filter((t) => t !== type);
      return {
        ...current,
        amenities: {
          ...current.amenities,
          seatingTypes: nextTypes,
        },
      };
    });
  }

  function addPhotoRow() {
    setDraft((current) => {
      const existing = current.photos ?? [];
      if (existing.length >= 10) return current;
      const defaultRole: PhotoRole =
        existing.length === 0
          ? 'spot'
          : existing.length === 1
            ? 'landmark'
            : 'extra';
      return {
        ...current,
        photos: [...existing, { url: '', role: defaultRole, caption: '' }],
      };
    });
  }

  function updatePhotoRow(index: number, patch: Partial<SpotPhoto>) {
    setDraft((current) => {
      const existing = current.photos ?? [];
      return {
        ...current,
        photos: existing.map((item, i) =>
          i === index ? { ...item, ...patch } : item,
        ),
      };
    });
  }

  function removePhotoRow(index: number) {
    setDraft((current) => {
      const existing = current.photos ?? [];
      return {
        ...current,
        photos: existing.filter((_, i) => i !== index),
      };
    });
  }

  function startEdit(spot: Spot) {
    setEditing(spot.id);
    setDraft({
      ...spot,
      // 元の amenities の全キー（roofLevel・powerLevels など）をそのまま残す。
      // 未設定の真偽値を false で埋めない（未確認と「なし」を区別する）
      amenities: spot.amenities ? { ...spot.amenities } : undefined,
      photos: spot.photos ? spot.photos.map((p) => ({ ...p })) : [],
    });
    setFacilitiesText(spot.facilities.join('\n'));
    setMessage('');
  }

  function startAdd() {
    setEditing(null);
    setDraft(blank());
    setFacilitiesText('');
    setMessage('');
  }

  async function save(nextSpots: Spot[]) {
    if (!record) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await request('PUT', {
        revision: record.revision,
        data: { schemaVersion: 1, spots: nextSpots },
      });
      setRecord(result);
      startAdd();
      setMessage('DBへ保存しました。公開地図にも反映されます。');
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : '保存できませんでした',
      );
    } finally {
      setBusy(false);
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!record) return;
    // 今までと同じ分け方：改行で分け、前後の空白を除き、空行を捨てる
    const facilities = facilitiesText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanedDraft = normalizeDraftForSave({ ...draft, facilities });
    const next = editing
      ? record.data.spots.map((s) => (s.id === editing ? cleanedDraft : s))
      : [...record.data.spots, cleanedDraft];
    void save(next);
  }

  function remove(spot: Spot) {
    if (
      !record ||
      !window.confirm(
        `${spot.name}をDBから削除します。元に戻すには再登録が必要です。続けますか？`,
      )
    )
      return;
    void save(record.data.spots.filter((s) => s.id !== spot.id));
  }

  function exportBackup() {
    if (!record) return;
    const blob = new Blob([JSON.stringify(record, null, 2)], {
      type: 'application/json',
    });
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = `lespot-db-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(href);
  }

  return (
    <main className={styles.page}>
      <header className={styles.topbar}>
        <a href="/">LeSpotへ戻る</a>
        <strong>LeSpot 管理（30スポット登録対応）</strong>
      </header>
      {!record ? (
        <section className={styles.login}>
          <h1>スポット管理</h1>
          <p>
            更新権限を持つ運営者専用の画面です。認証キーはこの画面のメモリだけに保持します。
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void login();
            }}
          >
            <label>
              管理キー
              <input
                type="password"
                autoComplete="off"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                required
              />
            </label>
            <button type="submit" disabled={busy || !token}>
              ログイン
            </button>
          </form>
        </section>
      ) : (
        <>
          <div className={styles.heading}>
            <div>
              <h1>スポット管理</h1>
              <p>
                DB登録数：{record.data.spots.length}件（目標30件） · リビジョン{' '}
                {record.revision}
              </p>
            </div>
            <div className={styles.toolbar}>
              <button type="button" onClick={exportBackup}>
                JSONバックアップを保存
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecord(null);
                  setToken('');
                  startAdd();
                }}
              >
                ログアウト
              </button>
            </div>
          </div>
          <div className={styles.columns}>
            <section className={styles.list}>
              <div className={styles.sectionTitle}>
                <h2>登録済みの場所（{record.data.spots.length}件）</h2>
                <button type="button" onClick={startAdd}>
                  新規登録
                </button>
              </div>
              {record.data.spots.map((spot) => (
                <div className={styles.spotRow} key={spot.id}>
                  <div>
                    <strong>{spot.name}</strong>
                    <small>{spot.accessNote ?? spot.address}</small>
                    {spot.seatCapacity && (
                      <small className={styles.spotRowMeta}>
                        座れる人数：{seatCapacityLabels[spot.seatCapacity]}
                        {spot.seatDetail ? `（${spot.seatDetail}）` : ''}
                      </small>
                    )}
                  </div>
                  <div>
                    <button type="button" onClick={() => startEdit(spot)}>
                      編集
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(spot)}
                      disabled={busy}
                    >
                      削除
                    </button>
                  </div>
                </div>
              ))}
            </section>
            <section className={styles.editor}>
              <h2>{editing ? 'スポットを編集' : '新しいスポットを追加'}</h2>
              <form onSubmit={submit}>
                <div className={styles.two}>
                  <label>
                    ID（英小文字・数字・ハイフン）
                    <input
                      required
                      pattern="[a-z0-9][a-z0-9-]{0,63}"
                      placeholder="例: sakae-sakaechika-bench-01"
                      value={draft.id}
                      disabled={Boolean(editing)}
                      onChange={(e) => change('id', e.target.value)}
                    />
                  </label>
                  <label>
                    名称
                    <input
                      required
                      maxLength={600}
                      placeholder="例: サカエチカ クリスタル広場西ベンチ"
                      value={draft.name}
                      onChange={(e) => change('name', e.target.value)}
                    />
                  </label>
                </div>
                <div className={styles.two}>
                  <label>
                    <span id={SELECT_LABEL_ID.category}>カテゴリ</span>
                    <select
                      aria-labelledby={SELECT_LABEL_ID.category}
                      value={draft.category}
                      onChange={(e) =>
                        change('category', e.target.value as Spot['category'])
                      }
                    >
                      {Object.entries(categories).map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span id={SELECT_LABEL_ID.cost}>料金</span>
                    <select
                      aria-labelledby={SELECT_LABEL_ID.cost}
                      value={draft.cost}
                      onChange={(e) =>
                        change('cost', e.target.value as Spot['cost'])
                      }
                    >
                      {Object.entries(costs).map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {draft.category === 'smoking' && (
                  <label>
                    <span id={SELECT_LABEL_ID.smokingArea}>
                      喫煙所の屋内／屋外
                    </span>
                    <select
                      aria-labelledby={SELECT_LABEL_ID.smokingArea}
                      value={draft.smokingArea ?? ''}
                      onChange={(e) =>
                        change(
                          'smokingArea',
                          (e.target.value || undefined) as
                            SmokingArea | undefined,
                        )
                      }
                    >
                      <option value="">未確認</option>
                      {Object.entries(smokingAreaLabels).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  住所
                  <input
                    required
                    placeholder="例: 名古屋市中区栄三丁目4-6 先"
                    value={draft.address}
                    onChange={(e) => change('address', e.target.value)}
                  />
                </label>
                <label>
                  行き方メモ（出口・目印など200文字以内）
                  <input
                    maxLength={200}
                    placeholder="例: 栄駅8番出口から徒歩2分、サカエチカのゴンチャ前"
                    value={draft.accessNote ?? ''}
                    onChange={(e) => change('accessNote', e.target.value)}
                  />
                </label>
                <div className={styles.two}>
                  <label>
                    緯度
                    <input
                      type="number"
                      step="any"
                      min={34.8}
                      max={35.5}
                      required
                      value={draft.lat}
                      onChange={(e) => change('lat', Number(e.target.value))}
                    />
                  </label>
                  <label>
                    経度
                    <input
                      type="number"
                      step="any"
                      min={136.5}
                      max={137.3}
                      required
                      value={draft.lon}
                      onChange={(e) => change('lon', Number(e.target.value))}
                    />
                  </label>
                </div>

                <div className={styles.two}>
                  <label>
                    <span id={SELECT_LABEL_ID.seatCapacity}>
                      座れる人数の目安
                    </span>
                    <select
                      aria-labelledby={SELECT_LABEL_ID.seatCapacity}
                      value={draft.seatCapacity ?? ''}
                      onChange={(e) =>
                        change(
                          'seatCapacity',
                          (e.target.value || undefined) as
                            SeatCapacity | undefined,
                        )
                      }
                    >
                      <option value="">未確認</option>
                      {Object.entries(seatCapacityLabels).map(
                        ([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label>
                    詳細席数（120文字以内）
                    <input
                      maxLength={120}
                      placeholder="例: 約9席（3人掛けベンチ3台）"
                      value={draft.seatDetail ?? ''}
                      onChange={(e) => change('seatDetail', e.target.value)}
                    />
                  </label>
                </div>

                <fieldset className={styles.fieldset}>
                  <legend>こだわり設備（出典で確かめたものだけ選ぶ）</legend>
                  <p id={AMENITY_NOTE_ID} className={styles.help}>
                    「未確認」の項目は保存しません（利用者画面では「？」）。屋根・電源は「なし」を選んでも利用者画面は「？」のままです（屋根なし・電源なしと出すには、下の「設備（出典の記載）」に「屋根なし」「電源なし」と書きます）。
                  </p>
                  <div className={styles.choiceGrid}>
                    {AMENITY_CHOICES.map((item) => (
                      <label key={item.key}>
                        <span id={SELECT_LABEL_ID.amenity(item.key)}>
                          {item.label}
                        </span>
                        <select
                          aria-labelledby={SELECT_LABEL_ID.amenity(item.key)}
                          aria-describedby={AMENITY_NOTE_ID}
                          value={amenityChoiceValue(
                            draft.amenities?.[item.key],
                          )}
                          onChange={(e) =>
                            setAmenityBoolean(
                              item.key,
                              e.target.value === 'yes'
                                ? true
                                : e.target.value === 'no'
                                  ? false
                                  : undefined,
                            )
                          }
                        >
                          <option value="">未確認</option>
                          <option value="yes">あり</option>
                          <option value="no">なし</option>
                        </select>
                      </label>
                    ))}
                  </div>
                  <div className={styles.seatingCheckSection}>
                    <span className={styles.subLegend}>
                      椅子の種類（複数可）
                    </span>
                    <div className={styles.checkboxGrid}>
                      {SEATING_CHECKBOXES.map((item) => (
                        <label
                          key={item.value}
                          className={styles.checkboxLabel}
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(
                              draft.amenities?.seatingTypes?.includes(
                                item.value,
                              ),
                            )}
                            onChange={(e) =>
                              toggleSeatingType(item.value, e.target.checked)
                            }
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </fieldset>

                <fieldset className={styles.fieldset}>
                  <legend>
                    スポット写真（最大10枚・HTTPSまたは /photos/...）
                  </legend>
                  <div className={styles.photoRows}>
                    {(draft.photos ?? []).map((photo, index) => (
                      <div key={index} className={styles.photoRow}>
                        <div className={styles.photoRowTop}>
                          <label className={styles.photoRoleLabel}>
                            <span id={SELECT_LABEL_ID.photoRole(index)}>
                              種別
                            </span>
                            <select
                              aria-labelledby={SELECT_LABEL_ID.photoRole(index)}
                              value={photo.role ?? 'spot'}
                              onChange={(e) =>
                                updatePhotoRow(index, {
                                  role: e.target.value as PhotoRole,
                                })
                              }
                            >
                              {PHOTO_ROLE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className={styles.photoUrlLabel}>
                            写真URL（https://... または /photos/...）
                            <input
                              type="text"
                              placeholder="/photos/sakae-01-spot.jpg"
                              value={photo.url}
                              onChange={(e) =>
                                updatePhotoRow(index, { url: e.target.value })
                              }
                            />
                          </label>
                          <button
                            type="button"
                            className={styles.removePhotoBtn}
                            onClick={() => removePhotoRow(index)}
                          >
                            削除
                          </button>
                        </div>
                        <label>
                          キャプション（任意・120文字以内）
                          <input
                            type="text"
                            maxLength={120}
                            placeholder="例: クリスタル広場西側の木製ベンチ（場所の写真）"
                            value={photo.caption ?? ''}
                            onChange={(e) =>
                              updatePhotoRow(index, { caption: e.target.value })
                            }
                          />
                        </label>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={styles.addPhotoBtn}
                    disabled={(draft.photos?.length ?? 0) >= 10}
                    onClick={addPhotoRow}
                  >
                    ＋ 写真入力欄を追加
                  </button>
                </fieldset>

                <label>
                  休憩利用条件
                  <textarea
                    required
                    rows={3}
                    maxLength={600}
                    value={draft.conditions}
                    onChange={(e) => change('conditions', e.target.value)}
                  />
                </label>
                <label>
                  設備（出典の記載）
                  <textarea
                    rows={3}
                    aria-describedby={FACILITIES_HELP_ID}
                    value={facilitiesText}
                    onChange={(e) => setFacilitiesText(e.target.value)}
                  />
                </label>
                <p id={FACILITIES_HELP_ID} className={styles.help}>
                  1行に1つのことだけ書きます（例：屋根あり、コンセントあり、トイレあり、ベンチ3台）。屋根・電源は決まった形で書きます。屋根は「屋根あり」「屋根付きベンチ」「東屋」「屋内」「屋根なし」、電源は「コンセントあり」「USBポートあり」「電源あり」「充電可」「電源なし」、有料の電源は「コンセント有料」。料金・故障・時間・使える人などの条件はここではなく「休憩利用条件」に書きます（形に合わない行が1行でもあると、利用者画面の屋根・電源は「？」になります）。詳しくは
                  docs/ADDING_SPOTS.md。
                </p>
                <label>
                  出典URL（HTTPS）
                  <input
                    type="url"
                    required
                    value={draft.sourceUrl}
                    onChange={(e) => change('sourceUrl', e.target.value)}
                  />
                </label>
                <label>
                  出典名
                  <input
                    required
                    value={draft.sourceLabel}
                    onChange={(e) => change('sourceLabel', e.target.value)}
                  />
                </label>
                <label>
                  出典の権利・利用根拠
                  <textarea
                    required
                    rows={3}
                    value={draft.rights}
                    onChange={(e) => change('rights', e.target.value)}
                  />
                </label>
                <div className={styles.two}>
                  <label>
                    確認日
                    <input
                      type="date"
                      required
                      value={draft.verifiedAt}
                      onChange={(e) => change('verifiedAt', e.target.value)}
                    />
                  </label>
                  <label>
                    確認期限
                    <input
                      type="date"
                      required
                      value={draft.validUntil}
                      onChange={(e) => change('validUntil', e.target.value)}
                    />
                  </label>
                </div>
                <p className={styles.help}>
                  実在するスポットのみ登録してください。公開情報は保存後にDBから配信されます。変更前にバックアップを推奨します。
                </p>
                <button type="submit" className={styles.save} disabled={busy}>
                  {busy ? '保存中…' : editing ? '変更を保存' : 'スポットを登録'}
                </button>
              </form>
            </section>
          </div>
          <ReviewModeration
            token={token}
            spotNames={
              new Map(record.data.spots.map((spot) => [spot.id, spot.name]))
            }
          />
          <SubmissionModeration token={token} />
        </>
      )}

      <p role="status" className={styles.status}>
        {message}
      </p>
    </main>
  );
}

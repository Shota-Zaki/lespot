import { useState } from 'react';
import {
  categories,
  costs,
  seatCapacityLabels,
  seatingTypeLabels,
  smokingAreaLabels,
} from '../lib/config';
import {
  clearTelemetryStore,
  loadTelemetryStore,
  TELEMETRY_EVENT_LABELS,
  TELEMETRY_EVENT_ORDER,
  type TelemetryStore,
} from '../lib/telemetry';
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

const AMENITY_CHECKBOXES: ReadonlyArray<{
  key: 'indoor' | 'toilet' | 'power' | 'desk' | 'vendingMachine';
  label: string;
}> = [
  { key: 'indoor', label: '屋内（屋根付き）' },
  { key: 'toilet', label: 'トイレあり' },
  { key: 'power', label: '充電あり' },
  { key: 'desk', label: '机あり' },
  { key: 'vendingMachine', label: '自販機あり' },
];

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
    amenities: {
      indoor: false,
      toilet: false,
      power: false,
      desk: false,
      seatingTypes: [],
      vendingMachine: false,
    },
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
  const [telemetry, setTelemetry] = useState<TelemetryStore>(() =>
    loadTelemetryStore(),
  );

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

  function toggleAmenityBoolean(
    key: 'indoor' | 'toilet' | 'power' | 'desk' | 'vendingMachine',
    checked: boolean,
  ) {
    setDraft((current) => ({
      ...current,
      amenities: {
        ...current.amenities,
        [key]: checked,
      },
    }));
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
      amenities: {
        indoor: spot.amenities?.indoor ?? false,
        toilet: spot.amenities?.toilet ?? false,
        power: spot.amenities?.power ?? false,
        desk: spot.amenities?.desk ?? false,
        seatingTypes: spot.amenities?.seatingTypes ?? [],
        vendingMachine: spot.amenities?.vendingMachine ?? false,
      },
      photos: spot.photos ? spot.photos.map((p) => ({ ...p })) : [],
    });
    setMessage('');
  }

  function startAdd() {
    setEditing(null);
    setDraft(blank());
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
    const cleanedDraft = normalizeDraftForSave(draft);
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
        <strong>LeSpot 管理（30スポット登録・需要計測対応）</strong>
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
                    カテゴリ
                    <select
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
                    料金
                    <select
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
                    喫煙所の屋内／屋外
                    <select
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
                    座れる人数の目安
                    <select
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
                  <legend>こだわり設備（チェックでON）</legend>
                  <div className={styles.checkboxGrid}>
                    {AMENITY_CHECKBOXES.map((item) => (
                      <label key={item.key} className={styles.checkboxLabel}>
                        <input
                          type="checkbox"
                          checked={Boolean(draft.amenities?.[item.key])}
                          onChange={(e) =>
                            toggleAmenityBoolean(item.key, e.target.checked)
                          }
                        />
                        <span>{item.label}</span>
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
                            種別
                            <select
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
                  確認済み設備テキスト（1行に1件）
                  <textarea
                    rows={3}
                    value={draft.facilities.join('\n')}
                    onChange={(e) =>
                      change(
                        'facilities',
                        e.target.value
                          .split('\n')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      )
                    }
                  />
                </label>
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

      {/* フェイクドア需要計測ログ（この端末での検証用カウント表示＆リセット） */}
      <section
        className={styles.telemetrySection}
        aria-labelledby="admin-telemetry-title"
      >
        <div className={styles.sectionTitle}>
          <div>
            <h2 id="admin-telemetry-title">
              フェイクドア需要計測ログ（この端末のクリック集計）
            </h2>
            <p className={styles.help}>
              プロトタイプの「近日公開」ボタンおよびLINE友だち追加ボタンの押下回数を表示します。
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTelemetry(clearTelemetryStore())}
          >
            計測カウントをリセット
          </button>
        </div>
        <div className={styles.telemetryGrid}>
          {TELEMETRY_EVENT_ORDER.map((key) => {
            const entry = telemetry[key];
            return (
              <div key={key} className={styles.telemetryCard}>
                <span className={styles.telemetryLabel}>
                  {TELEMETRY_EVENT_LABELS[key]}
                </span>
                <strong className={styles.telemetryCount}>
                  {entry?.count ?? 0}回
                </strong>
                {entry?.lastClickedAt && (
                  <small className={styles.telemetryMeta}>
                    最終: {entry.lastClickedAt.slice(0, 19).replace('T', ' ')}
                    {entry.lastTarget ? `（${entry.lastTarget}）` : ''}
                  </small>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <p role="status" className={styles.status}>
        {message}
      </p>
    </main>
  );
}

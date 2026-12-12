import {
  categories,
  costs,
  seatCapacityLabels,
  seatingTypeLabels,
  smokingAreaLabels,
} from '../lib/config';
import type {
  PhotoRole,
  SeatCapacity,
  SmokingArea,
  SeatingType,
  Spot,
  SpotPhoto,
} from '../lib/validation';
import { amenityChoiceValue, type AmenityBooleanKey } from './spotDraft';
import styles from './Admin.module.css';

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

type SpotFormProps = {
  draft: Spot;
  /** 編集中のスポットの ID。新規登録のときは null */
  editing: string | null;
  busy: boolean;
  /** 設備（出典の記載）の入力中の文字列 */
  facilitiesText: string;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onFieldChange: <K extends keyof Spot>(field: K, value: Spot[K]) => void;
  onFacilitiesTextChange: (value: string) => void;
  onAmenityBooleanChange: (
    key: AmenityBooleanKey,
    value: boolean | undefined,
  ) => void;
  onSeatingTypeToggle: (type: SeatingType, checked: boolean) => void;
  onAddPhotoRow: () => void;
  onUpdatePhotoRow: (index: number, patch: Partial<SpotPhoto>) => void;
  onRemovePhotoRow: (index: number) => void;
};

/** 管理画面のスポットの編集フォーム。状態は持たず、値と変更の関数を Admin から受ける */
export function SpotForm({
  draft,
  editing,
  busy,
  facilitiesText,
  onSubmit: submit,
  onFieldChange: change,
  onFacilitiesTextChange: setFacilitiesText,
  onAmenityBooleanChange: setAmenityBoolean,
  onSeatingTypeToggle: toggleSeatingType,
  onAddPhotoRow: addPhotoRow,
  onUpdatePhotoRow: updatePhotoRow,
  onRemovePhotoRow: removePhotoRow,
}: SpotFormProps) {
  return (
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
              onChange={(e) => change('cost', e.target.value as Spot['cost'])}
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
            <span id={SELECT_LABEL_ID.smokingArea}>喫煙所の屋内／屋外</span>
            <select
              aria-labelledby={SELECT_LABEL_ID.smokingArea}
              value={draft.smokingArea ?? ''}
              onChange={(e) =>
                change(
                  'smokingArea',
                  (e.target.value || undefined) as SmokingArea | undefined,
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
            <span id={SELECT_LABEL_ID.seatCapacity}>座れる人数の目安</span>
            <select
              aria-labelledby={SELECT_LABEL_ID.seatCapacity}
              value={draft.seatCapacity ?? ''}
              onChange={(e) =>
                change(
                  'seatCapacity',
                  (e.target.value || undefined) as SeatCapacity | undefined,
                )
              }
            >
              <option value="">未確認</option>
              {Object.entries(seatCapacityLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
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
                <span id={SELECT_LABEL_ID.amenity(item.key)}>{item.label}</span>
                <select
                  aria-labelledby={SELECT_LABEL_ID.amenity(item.key)}
                  aria-describedby={AMENITY_NOTE_ID}
                  value={amenityChoiceValue(draft.amenities?.[item.key])}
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
            <span className={styles.subLegend}>椅子の種類（複数可）</span>
            <div className={styles.checkboxGrid}>
              {SEATING_CHECKBOXES.map((item) => (
                <label key={item.value} className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={Boolean(
                      draft.amenities?.seatingTypes?.includes(item.value),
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
          <legend>スポット写真（最大10枚・HTTPSまたは /photos/...）</legend>
          <div className={styles.photoRows}>
            {(draft.photos ?? []).map((photo, index) => (
              <div key={index} className={styles.photoRow}>
                <div className={styles.photoRowTop}>
                  <label className={styles.photoRoleLabel}>
                    <span id={SELECT_LABEL_ID.photoRole(index)}>種別</span>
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
  );
}

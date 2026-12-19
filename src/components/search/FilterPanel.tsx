import { areas, categories } from '../../lib/config';
import { toggleMultiFilterOption, type Filters } from '../../lib/search';
import { isPhoneWidth } from '../../lib/phoneWidth';
import type { useGeolocation } from '../../hooks/useGeolocation';
import {
  AC_LEVEL_OPTIONS,
  COST_TIER_OPTIONS,
  DESK_LEVEL_OPTIONS,
  POWER_LEVEL_OPTIONS,
  QUICK_AMENITY_CHIPS,
  ROOF_LEVEL_OPTIONS,
  SEAT_CAPACITY_OPTIONS,
  SEATING_TYPE_OPTIONS,
  SMOKING_AREA_OPTIONS,
  SMOKING_LEVEL_OPTIONS,
  STAY_DURATION_OPTIONS,
  WIFI_LEVEL_OPTIONS,
  type QuickChipKey,
} from './filterOptions';
import styles from './SearchControls.module.css';

function MultiChoiceSection<T extends string>({
  title,
  options,
  selected,
  onClear,
  onToggle,
}: {
  title: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  selected: readonly T[];
  onClear: () => void;
  onToggle: (value: T) => void;
}) {
  const isUnrestricted = selected.length === 0;
  return (
    <div className={styles.sectionBlock}>
      <span className={styles.sectionTitle}>{title}（複数選択可）</span>
      <div className={styles.chips} role="group" aria-label={title}>
        <button type="button" aria-pressed={isUnrestricted} onClick={onClear}>
          指定なし
        </button>
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            aria-pressed={selected.includes(opt.value)}
            onClick={() => onToggle(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 検索条件（こだわり条件メニュー）。開閉の状態は SearchControls が持つ */
export function FilterPanel({
  area,
  chooseArea,
  filters,
  setFilters,
  onResetFilters,
  resultCount,
  geo,
  onLocate,
  onShowResults,
  focusFilterToggle,
  mobileSearchOpen,
  areaLabelId,
  categoryLabelId,
  radiusLabelId,
  toggleQuickChip,
  setOpen,
  setMobileSearchOpen,
  setSuggestionsOpen,
}: {
  area: string;
  chooseArea: (id: string) => void;
  filters: Filters;
  setFilters: (filters: Filters) => void;
  onResetFilters: () => void;
  resultCount: number;
  geo: ReturnType<typeof useGeolocation>;
  onLocate: () => void;
  onShowResults: () => void;
  /** 「検索条件を開く」ボタンへフォーカスを移す（この面を閉じるとき） */
  focusFilterToggle: () => void;
  mobileSearchOpen: boolean;
  areaLabelId: string;
  categoryLabelId: string;
  radiusLabelId: string;
  toggleQuickChip: (key: QuickChipKey) => void;
  setOpen: (open: boolean) => void;
  setMobileSearchOpen: (open: boolean) => void;
  setSuggestionsOpen: (open: boolean) => void;
}) {
  const seatingTypes = filters.seatingTypes ?? [];
  const deskLevels = filters.deskLevels ?? [];
  const roofLevels = filters.roofLevels ?? [];
  const smokingLevels = filters.smokingLevels ?? [];
  const costTiers = filters.costTiers ?? [];
  const acLevels = filters.acLevels ?? [];
  const wifiLevels = filters.wifiLevels ?? [];
  const powerLevels = filters.powerLevels ?? [];
  const seatCapacities = filters.seatCapacities ?? [];
  const smokingAreas = filters.smokingAreas ?? [];
  const stayDurations = filters.stayDurations ?? [];

  function closePanel(): void {
    setOpen(false);
    setMobileSearchOpen(false);
    setSuggestionsOpen(false);
  }
  /**
   * 「現在地から探す」。スマホ幅では、この面が開いたままだと一覧を覆うので先に閉じる（PC 幅は開いたまま）。
   * 閉じてから onLocate を呼ぶ順にする。逆だと、消えるこのボタンが一覧を「開いた元」になり、
   * フォーカスが body に落ちる
   */
  function locateFromFilters(): void {
    if (isPhoneWidth()) {
      focusFilterToggle();
      closePanel();
    }
    onLocate();
  }

  return (
    <div
      className={`${styles.filterPanel} ${mobileSearchOpen ? styles.filterPanelMobileFull : ''}`}
      role="region"
      aria-label="こだわり条件メニュー"
    >
      <div className={styles.protoHeader}>
        <span className={styles.protoBadge}>
          屋根・座れる人数・電源・料金が分かっていないスポットは「？」と表示します
        </span>
      </div>

      <div className={styles.location}>
        <label>
          <span id={areaLabelId}>検索する地域</span>
          <select
            aria-labelledby={areaLabelId}
            value={area}
            onChange={(e) => chooseArea(e.target.value)}
          >
            {area === 'map' && <option value="map">地図の表示範囲</option>}
            {area === 'current' && <option value="current">現在地</option>}
            {area === 'spot' && <option value="spot">選んだスポット</option>}
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={styles.locate}
          onClick={locateFromFilters}
        >
          {geo.pending ? '取得中…' : '現在地から探す'}
        </button>
      </div>

      {/* カテゴリと直線距離を席のタイプなどの上に配置 */}
      <div className={styles.filters}>
        <label>
          <span id={categoryLabelId}>カテゴリ</span>
          <select
            aria-labelledby={categoryLabelId}
            value={filters.category}
            onChange={(e) =>
              setFilters({
                ...filters,
                category: e.target.value as Filters['category'],
              })
            }
          >
            <option value="all">すべて</option>
            {Object.entries(categories).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span id={radiusLabelId}>直線距離</span>
          <select
            aria-labelledby={radiusLabelId}
            value={filters.radius}
            onChange={(e) =>
              setFilters({ ...filters, radius: Number(e.target.value) })
            }
          >
            {[500, 1000, 3000, 10000].map((r) => (
              <option key={r} value={r}>
                {r < 1000 ? `${r}m` : `${r / 1000}km`}以内
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* 1. 席のタイプ */}
      <MultiChoiceSection
        title="席のタイプ"
        options={SEATING_TYPE_OPTIONS}
        selected={seatingTypes}
        onClear={() =>
          setFilters({ ...filters, seatingType: 'all', seatingTypes: [] })
        }
        onToggle={(val) =>
          setFilters({
            ...filters,
            seatingType: 'all',
            seatingTypes: toggleMultiFilterOption(seatingTypes, val),
          })
        }
      />

      {/* 2. 机の有無 */}
      <MultiChoiceSection
        title="机の有無"
        options={DESK_LEVEL_OPTIONS}
        selected={deskLevels}
        onClear={() => setFilters({ ...filters, deskLevels: [] })}
        onToggle={(val) =>
          setFilters({
            ...filters,
            deskLevels: toggleMultiFilterOption(deskLevels, val),
          })
        }
      />

      {/* 3. 喫煙環境の有無 */}
      <MultiChoiceSection
        title="喫煙環境の有無"
        options={SMOKING_LEVEL_OPTIONS}
        selected={smokingLevels}
        onClear={() => setFilters({ ...filters, smokingLevels: [] })}
        onToggle={(val) =>
          setFilters({
            ...filters,
            smokingLevels: toggleMultiFilterOption(smokingLevels, val),
          })
        }
      />

      {/* 4. 屋内・屋根の有無 */}
      <MultiChoiceSection
        title="屋内・屋根の有無"
        options={ROOF_LEVEL_OPTIONS}
        selected={roofLevels}
        onClear={() => setFilters({ ...filters, roofLevels: [] })}
        onToggle={(val) =>
          setFilters({
            ...filters,
            roofLevels: toggleMultiFilterOption(roofLevels, val),
          })
        }
      />

      {/* 5. 料金区分 */}
      <MultiChoiceSection
        title="料金区分"
        options={COST_TIER_OPTIONS}
        selected={costTiers}
        onClear={() => setFilters({ ...filters, costTiers: [] })}
        onToggle={(val) =>
          setFilters({
            ...filters,
            costTiers: toggleMultiFilterOption(costTiers, val),
          })
        }
      />

      {/* 6. 空調の有無 */}
      <MultiChoiceSection
        title="空調の有無"
        options={AC_LEVEL_OPTIONS}
        selected={acLevels}
        onClear={() => setFilters({ ...filters, acLevels: [] })}
        onToggle={(val) =>
          setFilters({
            ...filters,
            acLevels: toggleMultiFilterOption(acLevels, val),
          })
        }
      />

      {/* 7. フリーWi-Fiの有無 */}
      <MultiChoiceSection
        title="フリーWi-Fiの有無"
        options={WIFI_LEVEL_OPTIONS}
        selected={wifiLevels}
        onClear={() => setFilters({ ...filters, wifiLevels: [] })}
        onToggle={(val) =>
          setFilters({
            ...filters,
            wifiLevels: toggleMultiFilterOption(wifiLevels, val),
          })
        }
      />

      {/* 8. 充電・電源の有無 */}
      <MultiChoiceSection
        title="充電・電源の有無"
        options={POWER_LEVEL_OPTIONS}
        selected={powerLevels}
        onClear={() => setFilters({ ...filters, powerLevels: [] })}
        onToggle={(val) =>
          setFilters({
            ...filters,
            powerLevels: toggleMultiFilterOption(powerLevels, val),
          })
        }
      />

      {/* 9. 座れる人数の目安 */}
      <MultiChoiceSection
        title="座れる人数の目安"
        options={SEAT_CAPACITY_OPTIONS}
        selected={seatCapacities}
        onClear={() => setFilters({ ...filters, seatCapacities: [] })}
        onToggle={(val) =>
          setFilters({
            ...filters,
            seatCapacities: toggleMultiFilterOption(seatCapacities, val),
          })
        }
      />

      {/* 10. 喫煙所の屋内／屋外 */}
      <MultiChoiceSection
        title="喫煙所の屋内／屋外"
        options={SMOKING_AREA_OPTIONS}
        selected={smokingAreas}
        onClear={() => setFilters({ ...filters, smokingAreas: [] })}
        onToggle={(val) =>
          setFilters({
            ...filters,
            smokingAreas: toggleMultiFilterOption(smokingAreas, val),
          })
        }
      />

      {/* 11. 滞在時間の目安 */}
      <MultiChoiceSection
        title="滞在時間の目安"
        options={STAY_DURATION_OPTIONS}
        selected={stayDurations}
        onClear={() => setFilters({ ...filters, stayDurations: [] })}
        onToggle={(val) =>
          setFilters({
            ...filters,
            stayDurations: toggleMultiFilterOption(stayDurations, val),
          })
        }
      />

      <div className={styles.sectionBlock}>
        <span className={styles.sectionTitle}>
          クイック設備・条件（複数選択可）
        </span>
        <div className={styles.chips} aria-label="こだわり設備">
          {QUICK_AMENITY_CHIPS.map((chip) => (
            <button
              key={chip.key}
              type="button"
              aria-pressed={Boolean(filters[chip.key])}
              onClick={() => toggleQuickChip(chip.key)}
            >
              {chip.detailLabel}
            </button>
          ))}
        </div>
      </div>

      {geo.message && (
        <p role="status" className={styles.message}>
          {geo.message}
        </p>
      )}

      <div className={styles.drawerFooter}>
        <button
          type="button"
          className={styles.resetButton}
          onClick={onResetFilters}
        >
          条件をリセット
        </button>
        <button
          type="button"
          className={styles.applyButton}
          onClick={() => {
            closePanel();
            onShowResults();
          }}
        >
          この条件で探す（{resultCount}件）
        </button>
      </div>
    </div>
  );
}

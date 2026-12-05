export type TelemetryEventId =
  | 'fake_door_account'
  | 'fake_door_rating'
  | 'fake_door_review'
  | 'fake_door_place_save'
  | 'fake_door_dock_post'
  | 'fake_door_dock_chat'
  | 'fake_door_dock_saved'
  | 'line_official_add';

export interface TelemetryEntry {
  count: number;
  lastClickedAt: string;
  lastTarget?: string;
}

export type TelemetryStore = Partial<Record<TelemetryEventId, TelemetryEntry>>;

const STORAGE_KEY = 'lespot.telemetry.v1';

export const TELEMETRY_EVENT_LABELS: Record<TelemetryEventId, string> = {
  fake_door_account: 'アカウント・ログイン',
  fake_door_rating: '滞在しやすさ（5段階評価）',
  fake_door_review: '口コミ・最新メモ',
  fake_door_place_save: 'スポット詳細：保存ボタン',
  fake_door_dock_post: '下部ドック：投稿',
  fake_door_dock_chat: '下部ドック：チャット（口コミ）',
  fake_door_dock_saved: '下部ドック：保存済みの場所',
  line_official_add: 'LINE公式アカウント友だち追加',
};

export const TELEMETRY_EVENT_ORDER: ReadonlyArray<TelemetryEventId> = [
  'fake_door_account',
  'fake_door_rating',
  'fake_door_review',
  'fake_door_place_save',
  'fake_door_dock_post',
  'fake_door_dock_chat',
  'fake_door_dock_saved',
  'line_official_add',
];

export function loadTelemetryStore(): TelemetryStore {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const store: TelemetryStore = {};
    for (const key of TELEMETRY_EVENT_ORDER) {
      const entry = (parsed as Record<string, unknown>)[key];
      if (
        entry &&
        typeof entry === 'object' &&
        typeof (entry as { count?: unknown }).count === 'number' &&
        typeof (entry as { lastClickedAt?: unknown }).lastClickedAt === 'string'
      ) {
        store[key] = {
          count: (entry as { count: number }).count,
          lastClickedAt: (entry as { lastClickedAt: string }).lastClickedAt,
          lastTarget:
            typeof (entry as { lastTarget?: unknown }).lastTarget === 'string'
              ? (entry as { lastTarget: string }).lastTarget
              : undefined,
        };
      }
    }
    return store;
  } catch {
    return {};
  }
}

export function recordTelemetryEvent(
  eventId: TelemetryEventId,
  target?: string,
): TelemetryStore {
  const current = loadTelemetryStore();
  const prev = current[eventId];
  const nextEntry: TelemetryEntry = {
    count: (prev?.count ?? 0) + 1,
    lastClickedAt: new Date().toISOString(),
    ...(target
      ? { lastTarget: target }
      : prev?.lastTarget
        ? { lastTarget: prev.lastTarget }
        : {}),
  };
  const nextStore: TelemetryStore = {
    ...current,
    [eventId]: nextEntry,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextStore));
    } catch {
      // Ignore storage quota errors
    }
  }
  return nextStore;
}

export function clearTelemetryStore(): TelemetryStore {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  return {};
}

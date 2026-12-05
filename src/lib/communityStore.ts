import { categories, costs } from './config';

export type SpotCategory = keyof typeof categories;
export type SpotCost = keyof typeof costs;

export type ChatChannel = 'all' | 'sakae' | 'meieki' | 'osu';

export const CHAT_CHANNELS: { id: ChatChannel; label: string }[] = [
  { id: 'all', label: '全体' },
  { id: 'sakae', label: '栄' },
  { id: 'meieki', label: '名駅' },
  { id: 'osu', label: '大須・矢場町' },
];

export interface ChatMessage {
  id: string;
  channel: Exclude<ChatChannel, 'all'>;
  author: string;
  body: string;
  createdAt: string;
}

export type CrowdLevel = 'quiet' | 'normal' | 'busy';

export const CROWD_LABELS: Record<CrowdLevel, string> = {
  quiet: 'ゆったり',
  normal: 'ふつう',
  busy: 'やや混雑',
};

export interface UserSpotPost {
  id: string;
  spotName: string;
  areaLabel: string;
  category: SpotCategory;
  cost: SpotCost;
  crowd: CrowdLevel;
  memo: string;
  createdAt: string;
}

const SAVED_KEY = 'lespot:saved-spots:v1';
const CHAT_KEY = 'lespot:chat-messages:v1';
const POSTS_KEY = 'lespot:user-posts:v1';

export const INITIAL_CHAT_MESSAGES: ChatMessage[] = [
  {
    id: 'seed-1',
    channel: 'sakae',
    author: '栄さんぽ',
    body: '久屋大通パークの北側ベンチ、木陰があって風が気持ちいいです。',
    createdAt: '10分前',
  },
  {
    id: 'seed-2',
    channel: 'sakae',
    author: 'ナゴヤ移動中',
    body: 'オアシス21の地下広場、少し座って水分補給したい時に助かりました。',
    createdAt: '28分前',
  },
  {
    id: 'seed-3',
    channel: 'osu',
    author: '大須カフェ好き',
    body: '白川公園のベンチは午後の日差しが穏やかで読書しやすかったです。',
    createdAt: '1時間前',
  },
  {
    id: 'seed-4',
    channel: 'meieki',
    author: '名駅ユーザー',
    body: '名駅周辺で静かに休める場所を探している方、屋内ベンチの情報あれば教えてください！',
    createdAt: '2時間前',
  },
];

export function toggleSavedSpotId(ids: string[], spotId: string): string[] {
  if (ids.includes(spotId)) {
    return ids.filter((id) => id !== spotId);
  }
  return [spotId, ...ids];
}

export function filterChatMessages(
  messages: ChatMessage[],
  channel: ChatChannel,
): ChatMessage[] {
  if (channel === 'all') return messages;
  return messages.filter((msg) => msg.channel === channel);
}

export function createChatMessage(input: {
  channel: ChatChannel;
  author: string;
  body: string;
  now?: Date;
}): { ok: true; message: ChatMessage } | { ok: false; error: string } {
  const body = input.body.trim();
  if (!body) {
    return { ok: false, error: 'メッセージを入力してください。' };
  }
  if (body.length > 240) {
    return { ok: false, error: 'メッセージは240文字以内で入力してください。' };
  }
  const author = input.author.trim() || 'ゲスト';
  const targetChannel: Exclude<ChatChannel, 'all'> =
    input.channel === 'all' ? 'sakae' : input.channel;
  const now = input.now ?? new Date();
  const timeText = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return {
    ok: true,
    message: {
      id: `chat-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
      channel: targetChannel,
      author,
      body,
      createdAt: timeText,
    },
  };
}

export function createUserSpotPost(input: {
  spotName: string;
  areaLabel: string;
  category: SpotCategory;
  cost: SpotCost;
  crowd: CrowdLevel;
  memo: string;
  now?: Date;
}): { ok: true; post: UserSpotPost } | { ok: false; error: string } {
  const spotName = input.spotName.trim();
  const memo = input.memo.trim();
  if (!spotName) {
    return { ok: false, error: 'スポット名を入力してください。' };
  }
  if (!memo) {
    return { ok: false, error: 'ひとことメモを入力してください。' };
  }
  if (memo.length > 300) {
    return { ok: false, error: 'メモは300文字以内で入力してください。' };
  }
  const now = input.now ?? new Date();
  const dateText = `${now.getMonth() + 1}/${now.getDate()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return {
    ok: true,
    post: {
      id: `post-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
      spotName,
      areaLabel: input.areaLabel.trim() || '名古屋エリア',
      category: input.category,
      cost: input.cost,
      crowd: input.crowd,
      memo,
      createdAt: dateText,
    },
  };
}

function safeReadStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteStorage(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ストレージ制限時はメモリ内状態のみ維持
  }
}

export function loadSavedSpotIds(): string[] {
  const parsed = safeReadStorage<unknown>(SAVED_KEY, []);
  return Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === 'string')
    : [];
}

export function persistSavedSpotIds(ids: string[]): void {
  safeWriteStorage(SAVED_KEY, ids);
}

export function loadChatMessages(): ChatMessage[] {
  const parsed = safeReadStorage<unknown>(CHAT_KEY, null);
  if (Array.isArray(parsed) && parsed.length > 0) {
    return parsed as ChatMessage[];
  }
  return INITIAL_CHAT_MESSAGES;
}

export function persistChatMessages(messages: ChatMessage[]): void {
  safeWriteStorage(CHAT_KEY, messages);
}

export function loadUserPosts(): UserSpotPost[] {
  const parsed = safeReadStorage<unknown>(POSTS_KEY, []);
  return Array.isArray(parsed) ? (parsed as UserSpotPost[]) : [];
}

export function persistUserPosts(posts: UserSpotPost[]): void {
  safeWriteStorage(POSTS_KEY, posts);
}

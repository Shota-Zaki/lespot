import { categories } from './config';
import {
  isInSubmissionBounds,
  type ListedSubmission,
  type PublicSubmission,
  type SubmissionCost,
  type SubmissionStatus,
} from './submissionRules';
import { request } from './userApi';
import type { SpotCategory } from './validation';

// 利用者のスポット投稿の API 呼び出し（Cloudflare Worker の /api/submissions）。
// 開発サーバーなど API が無い環境では、公開済みの一覧は空として扱う（地図には何も出さない）。

const COSTS: readonly SubmissionCost[] = ['free', 'paid', 'unknown'];
const STATUSES: readonly SubmissionStatus[] = [
  'pending',
  'published',
  'hidden',
];

/** 形の合わないものは捨てる（境界検証）。料金が読めなければ「未確認」として扱う */
function parsePublic(value: unknown): PublicSubmission | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (
    typeof v.id !== 'string' ||
    typeof v.name !== 'string' ||
    typeof v.category !== 'string' ||
    !(v.category in categories) ||
    typeof v.lat !== 'number' ||
    typeof v.lon !== 'number' ||
    !isInSubmissionBounds({ lat: v.lat, lon: v.lon })
  )
    return null;
  return {
    id: v.id,
    name: v.name,
    category: v.category as SpotCategory,
    lat: v.lat,
    lon: v.lon,
    cost: COSTS.includes(v.cost as SubmissionCost)
      ? (v.cost as SubmissionCost)
      : 'unknown',
    note: typeof v.note === 'string' ? v.note : '',
    authorName: typeof v.authorName === 'string' ? v.authorName : '利用者',
    publishedBy:
      v.publishedBy === 'users' || v.publishedBy === 'admin'
        ? v.publishedBy
        : null,
  };
}

function parseListed(value: unknown): ListedSubmission | null {
  const base = parsePublic(value);
  if (!base) return null;
  const v = value as Record<string, unknown>;
  if (!STATUSES.includes(v.status as SubmissionStatus)) return null;
  return {
    ...base,
    status: v.status as SubmissionStatus,
    createdAt: typeof v.createdAt === 'string' ? v.createdAt : '',
    mine: v.mine === true,
    myVote: v.myVote === 'confirm' || v.myVote === 'wrong' ? v.myVote : null,
    confirms: typeof v.confirms === 'number' ? v.confirms : 0,
  };
}

function list<T>(value: unknown, parse: (item: unknown) => T | null): T[] {
  return Array.isArray(value)
    ? value.map(parse).filter((item): item is T => item !== null)
    : [];
}

/**
 * 公開済みの投稿。API が無い・読めないときは空。
 * fresh は、公開・取り消しの直後に、ブラウザに残った60秒前の一覧を出さないために使う。
 */
export async function fetchPublishedSubmissions(
  fresh = false,
): Promise<PublicSubmission[]> {
  try {
    const data = (await request(
      '/api/submissions',
      'GET',
      undefined,
      fresh ? 'no-store' : undefined,
    )) as { submissions?: unknown } | null;
    return list(data?.submissions, parsePublic);
  } catch {
    return [];
  }
}

/** 確認待ちの投稿と、自分の投稿（ログインが必要） */
export async function fetchPendingSubmissions(): Promise<ListedSubmission[]> {
  const data = (await request(
    '/api/submissions/pending',
    'GET',
    undefined,
    'no-store',
  )) as { submissions?: unknown } | null;
  if (!Array.isArray(data?.submissions))
    throw new Error('投稿の機能はまだこの環境で使えません');
  return list(data.submissions, parseListed);
}

export interface SubmissionDraft {
  name: string;
  category: SpotCategory;
  lat: number;
  lon: number;
  cost: SubmissionCost;
  note: string;
}

export async function postSubmission(
  draft: SubmissionDraft,
): Promise<ListedSubmission> {
  const data = (await request('/api/submissions', 'POST', draft)) as {
    submission?: unknown;
  } | null;
  const submission = parseListed(data?.submission);
  if (!submission) throw new Error('投稿の機能はまだこの環境で使えません');
  return submission;
}

/** 票を入れたあとの状態と、確認の数 */
export async function voteSubmission(
  id: string,
  kind: 'confirm' | 'report',
): Promise<{ status: SubmissionStatus; confirms: number }> {
  const data = (await request(
    `/api/submissions/${encodeURIComponent(id)}/${kind}`,
    'POST',
  )) as { status?: unknown; confirms?: unknown } | null;
  if (!STATUSES.includes(data?.status as SubmissionStatus))
    throw new Error('投稿の機能はまだこの環境で使えません');
  return {
    status: data!.status as SubmissionStatus,
    confirms: typeof data!.confirms === 'number' ? data!.confirms : 0,
  };
}

export async function deleteSubmission(id: string): Promise<void> {
  await request(`/api/submissions/${encodeURIComponent(id)}`, 'DELETE');
}

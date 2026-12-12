import { z } from 'zod';
import { categories } from './config';
import { anyNumber, validItemsIn } from './responseSchemas';
import {
  isInSubmissionBounds,
  type ListedSubmission,
  type PublicSubmission,
  type SubmissionCost,
  type SubmissionStatus,
} from './submissionRules';
import { request } from './userApi';
import { costSchema, type SpotCategory } from './validation';

// 利用者のスポット投稿の API 呼び出し（Cloudflare Worker の /api/submissions）。
// 開発サーバーなど API が無い環境では、公開済みの一覧は空として扱う（地図には何も出さない）。

const statusSchema = z.enum(['pending', 'published', 'hidden']);

/** 公開済みの投稿の項目。読めない項目は既定の値にして、その1件は残す（料金は「未確認」） */
const publicShape = {
  id: z.string(),
  name: z.string(),
  // categorySchema（z.enum）にすると、手書きの確認（in）が通していた toString などを断るようになる。
  // 受け入れ方を変えないために、同じ確認のままにしてある
  category: z.custom<SpotCategory>(
    (value) => typeof value === 'string' && value in categories,
  ),
  lat: z.number(),
  lon: z.number(),
  cost: costSchema.catch('unknown'),
  note: z.string().catch(''),
  authorName: z.string().catch('利用者'),
  publishedBy: z.enum(['users', 'admin']).nullable().catch(null),
};

/** 形の合わないものは捨てる（境界検証） */
const publicSchema = z.object(publicShape).refine(isInSubmissionBounds);

const listedSchema = z
  .object({
    ...publicShape,
    status: statusSchema,
    createdAt: z.string().catch(''),
    mine: z.boolean().catch(false),
    myVote: z.enum(['confirm', 'wrong']).nullable().catch(null),
    confirms: anyNumber.catch(0),
  })
  .refine(isInSubmissionBounds);

const voteResultSchema = z.object({
  status: statusSchema,
  confirms: anyNumber.catch(0),
});

/**
 * 公開済みの投稿。API が無い・読めないときは空。
 * fresh は、公開・取り消しの直後に、ブラウザに残った60秒前の一覧を出さないために使う。
 */
export async function fetchPublishedSubmissions(
  fresh = false,
): Promise<PublicSubmission[]> {
  try {
    const data = await request(
      '/api/submissions',
      'GET',
      undefined,
      fresh ? 'no-store' : undefined,
    );
    return validItemsIn(data, 'submissions', publicSchema) ?? [];
  } catch {
    return [];
  }
}

/** 確認待ちの投稿と、自分の投稿（ログインが必要） */
export async function fetchPendingSubmissions(): Promise<ListedSubmission[]> {
  const data = await request(
    '/api/submissions/pending',
    'GET',
    undefined,
    'no-store',
  );
  const submissions = validItemsIn(data, 'submissions', listedSchema);
  if (!submissions) throw new Error('投稿の機能はまだこの環境で使えません');
  return submissions;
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
  const parsed = z
    .object({ submission: listedSchema })
    .safeParse(await request('/api/submissions', 'POST', draft));
  if (!parsed.success) throw new Error('投稿の機能はまだこの環境で使えません');
  return parsed.data.submission;
}

/** 票を入れたあとの状態と、確認の数 */
export async function voteSubmission(
  id: string,
  kind: 'confirm' | 'report',
): Promise<{ status: SubmissionStatus; confirms: number }> {
  const parsed = voteResultSchema.safeParse(
    await request(`/api/submissions/${encodeURIComponent(id)}/${kind}`, 'POST'),
  );
  if (!parsed.success) throw new Error('投稿の機能はまだこの環境で使えません');
  return parsed.data;
}

export async function deleteSubmission(id: string): Promise<void> {
  await request(`/api/submissions/${encodeURIComponent(id)}`, 'DELETE');
}

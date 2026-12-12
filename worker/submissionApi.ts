import { z } from 'zod';
import { adminAccess } from './adminAuth';
import type { Env } from './d1';
import {
  HOUR_MS,
  MAX_USER_BODY,
  UUID_PATTERN,
  badOrigin,
  failureResponse,
  json,
  loginRequired,
  notAllowed,
  notFound,
  publicJson,
  readJson,
  sameOrigin,
  tooLarge,
  tooMany,
  tooNewAccount,
  under,
  writer,
} from './http';
import { refund, spend, spendInWindow } from './limiter';
import type { GetUser } from './session';
import {
  MAX_PENDING_PER_USER,
  MAX_PENDING_READS_PER_HOUR,
  MAX_SUBMISSION_DELETES_PER_HOUR,
  MAX_SUBMISSION_TRIES_PER_HOUR,
  MAX_SUBMISSIONS_PER_HOUR,
  MAX_SUBMISSION_VOTES_PER_HOUR,
  createSubmission,
  deleteOwnSubmission,
  listForUser,
  listSubmissionsForAdmin,
  moderateSubmission,
  publishedSubmissionsBody,
  submissionInputSchema,
  voteOnSubmission,
} from './submissions';

// 利用者のスポット投稿・確認・報告の API（I-32）。
// 公開済みの一覧はログイン不要。それ以外はログインが必要で、書き込みは同一オリジンからの送信だけ受け付ける。

async function publicList(env: Env): Promise<Response> {
  return publicJson(await publishedSubmissionsBody(env.DB));
}

async function submissions(
  request: Request,
  env: Env,
  getUser: GetUser,
  rest: string,
): Promise<Response> {
  const method = request.method;
  if (rest === '') {
    if (method === 'GET') return publicList(env);
    if (method !== 'POST') return notAllowed();
    const user = await writer(request, env, getUser);
    if (user instanceof Response) return user;
    const payload = await readJson(request, MAX_USER_BODY);
    if (payload === 'too_large') return tooLarge();
    const input = submissionInputSchema.parse(payload);
    // 試した回数（断られた分も数える）と、実際に投稿した件数の両方で止める
    const busy =
      '短い時間に多くのスポットが投稿されました。時間をおいてください';
    if (
      !spend(
        `submission-tries:${user.id}`,
        1,
        MAX_SUBMISSION_TRIES_PER_HOUR,
        HOUR_MS,
      )
    )
      return tooMany(busy);
    const postsKey = `submissions:${user.id}`;
    const postsWindow = spendInWindow(
      postsKey,
      1,
      MAX_SUBMISSIONS_PER_HOUR,
      HOUR_MS,
    );
    if (postsWindow === null) return tooMany(busy);
    const submission = await createSubmission(env.DB, user, input);
    if (!submission) {
      // 確認待ちの上限で断ったときは、投稿の枠を使わない（試した回数には数える）
      refund(postsKey, 1, postsWindow);
      return json(
        {
          error: `確認待ちの投稿は${MAX_PENDING_PER_USER}件までです。公開されるか、取り消してから投稿してください`,
        },
        409,
      );
    }
    return json({ submission }, 201);
  }
  if (rest === '/pending') {
    if (method !== 'GET') return notAllowed();
    const user = await getUser(request, env);
    if (!user) return loginRequired();
    if (
      !spend(
        `submission-reads:${user.id}`,
        1,
        MAX_PENDING_READS_PER_HOUR,
        HOUR_MS,
      )
    )
      return tooMany('読み込みの操作が多すぎます。時間をおいてください');
    // json() の応答は Cache-Control: no-store
    return json({ submissions: await listForUser(env.DB, user.id) });
  }
  const [, id, action, ...extra] = rest.split('/');
  if (!id || !UUID_PATTERN.test(id) || extra.length > 0) return notFound();
  if (action === undefined) {
    if (method !== 'DELETE') return notAllowed();
    const user = await writer(request, env, getUser);
    if (user instanceof Response) return user;
    if (
      !spend(
        `submission-deletes:${user.id}`,
        1,
        MAX_SUBMISSION_DELETES_PER_HOUR,
        HOUR_MS,
      )
    )
      return tooMany('取り消しの操作が多すぎます。時間をおいてください');
    if (!(await deleteOwnSubmission(env.DB, user.id, id))) return notFound();
    return json({ ok: true });
  }
  if (action === 'confirm' || action === 'report') {
    if (method !== 'POST') return notAllowed();
    const user = await writer(request, env, getUser);
    if (user instanceof Response) return user;
    const tooNew = tooNewAccount(user);
    if (tooNew) return tooNew;
    if (
      !spend(
        `submission-votes:${user.id}`,
        1,
        MAX_SUBMISSION_VOTES_PER_HOUR,
        HOUR_MS,
      )
    )
      return tooMany('確認・報告の操作が多すぎます。時間をおいてください');
    const result = await voteOnSubmission(
      env.DB,
      user.id,
      id,
      action === 'confirm' ? 'confirm' : 'wrong',
    );
    if (!result.ok)
      return result.reason === 'own'
        ? json({ error: '自分の投稿は確認・報告できません' }, 403)
        : notFound();
    return json({ ok: true, status: result.status, confirms: result.confirms });
  }
  return notFound();
}

const adminActionSchema = z
  .object({ action: z.enum(['publish', 'hide', 'delete']) })
  .strict();

async function adminSubmissions(
  request: Request,
  env: Env,
  rest: string,
): Promise<Response> {
  const denied = await adminAccess(request, env);
  if (denied) return denied;
  const method = request.method;
  if (rest === '') {
    if (method !== 'GET') return notAllowed();
    return json({ submissions: await listSubmissionsForAdmin(env.DB) });
  }
  const id = rest.slice(1);
  if (!UUID_PATTERN.test(id)) return notFound();
  if (method !== 'POST') return notAllowed();
  if (!sameOrigin(request)) return badOrigin();
  const payload = await readJson(request, MAX_USER_BODY);
  if (payload === 'too_large') return tooLarge();
  const { action } = adminActionSchema.parse(payload);
  if (!(await moderateSubmission(env.DB, id, action))) return notFound();
  return json({ ok: true });
}

/** 該当する API なら応答を返す。どれにも当たらなければ null */
export async function handleSubmissionApi(
  request: Request,
  env: Env,
  getUser: GetUser,
): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  try {
    const adminRest = under(pathname, '/api/admin/submissions');
    if (adminRest !== null)
      return await adminSubmissions(request, env, adminRest);
    const rest = under(pathname, '/api/submissions');
    if (rest !== null) return await submissions(request, env, getUser, rest);
    return null;
  } catch (error) {
    return failureResponse(request, error);
  }
}

// 管理画面の通信（スポットの保存、口コミの確認、利用者の投稿の確認）で共通の部分。

const FAILED = '操作に失敗しました';

export interface AdminRequestInit {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** あれば JSON にして送る */
  body?: unknown;
  /** 404 のときにだけ出す文（その機能がまだ無い環境向け） */
  notFoundMessage?: string;
}

/**
 * 管理キーを付けて管理 API を呼ぶ。path は `/api/admin/...` の全体。
 * 成功なら応答の JSON（読めなければ null）を返す。
 * 失敗なら Error を投げる。文は 404 用の文、応答の error、「操作に失敗しました」の順。
 */
export async function adminRequest(
  token: string,
  path: string,
  { method = 'GET', body, notFoundMessage }: AdminRequestInit = {},
): Promise<unknown> {
  const response = await fetch(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: 'no-store',
  });
  // HTML のエラー画面など JSON でない応答は、生の解釈エラーを出さず null として扱う
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      response.status === 404 && notFoundMessage
        ? notFoundMessage
        : payload && typeof payload === 'object' && 'error' in payload
          ? String(payload.error)
          : FAILED,
    );
  return payload;
}

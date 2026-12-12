import { z } from 'zod';

// API の応答を確かめるときに、画面と管理画面で共通に使う部品。

/**
 * 型が number なら通す。z.number() は有限の値だけを通すが、
 * 手書きの確認（typeof）は有限でない値も通していたので、同じ受け入れ方にしてある。
 */
export const anyNumber = z.custom<number>((value) => typeof value === 'number');

/**
 * T と同じ型。From（Worker が返す型）が T に代入できないと型エラーになる。
 * 画面の受け取る形と Worker の返す形が食い違ったこと（項目の型が変わった、必須の項目が無くなった）を、
 * 型検査で見つけるために使う。Worker の型に項目を足しただけでは、エラーにならない。
 */
// 検査は制約 From extends T が行う。後ろの条件式は常に T になるが、From を使わないと noUnusedParameters に当たるので残す。
export type Accepts<T, From extends T> = [From] extends [T] ? T : never;

/**
 * 応答の data[key] が配列なら、形の合う要素だけを返す（合わない要素は1件ずつ捨てる）。
 * 配列でなければ null。
 */
export function validItemsIn<T>(
  data: unknown,
  key: string,
  item: z.ZodType<T>,
): T[] | null {
  const envelope = z.looseObject({}).safeParse(data);
  const list: unknown = envelope.success ? envelope.data[key] : null;
  if (!Array.isArray(list)) return null;
  return list.flatMap((entry: unknown) => {
    const parsed = item.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

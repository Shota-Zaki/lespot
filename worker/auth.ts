import { betterAuth } from 'better-auth';
import type { D1Database, Env } from './d1';

// Google / LINE ログイン（要件書v3 7章）。閲覧にはログインは不要。
// 秘密の値（BETTER_AUTH_SECRET、各クライアントシークレット）は wrangler secret だけに置く。

export const AUTH_BASE_PATH = '/api/auth';

export type AuthProviders = { google: boolean; line: boolean };

export function enabledProviders(env: Env): AuthProviders {
  return {
    google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    line: Boolean(env.LINE_CHANNEL_ID && env.LINE_CHANNEL_SECRET),
  };
}

/** ログインが使える状態か（秘密鍵と少なくとも1つのログイン方法が設定済み） */
export function authConfigured(env: Env): boolean {
  const p = enabledProviders(env);
  return Boolean(env.BETTER_AUTH_SECRET && (p.google || p.line));
}

/**
 * LINE はメールアドレスの取得に別途申請が要るため、メールは受け取らず
 * LINE の利用者ID から作った到達しないアドレスを使う（.invalid は配送されない予約ドメイン）。
 * これにより Google のアカウントとメールで勝手に結び付くこともない。
 */
export function lineEmail(sub: string): string {
  return `line-${sub.toLowerCase().replace(/[^a-z0-9]/g, '')}@users.lespot.invalid`;
}

export function createAuth(
  env: Pick<
    Env,
    | 'BETTER_AUTH_SECRET'
    | 'BETTER_AUTH_URL'
    | 'GOOGLE_CLIENT_ID'
    | 'GOOGLE_CLIENT_SECRET'
    | 'LINE_CHANNEL_ID'
    | 'LINE_CHANNEL_SECRET'
  > & { DB: D1Database },
) {
  return betterAuth({
    appName: 'LeSpot',
    basePath: AUTH_BASE_PATH,
    ...(env.BETTER_AUTH_URL ? { baseURL: env.BETTER_AUTH_URL } : {}),
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB as never,
    telemetry: { enabled: false },
    socialProviders: {
      ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
            },
          }
        : {}),
      ...(env.LINE_CHANNEL_ID && env.LINE_CHANNEL_SECRET
        ? {
            line: {
              clientId: env.LINE_CHANNEL_ID,
              clientSecret: env.LINE_CHANNEL_SECRET,
              // openid と profile だけを求め、メールは受け取らない
              disableDefaultScope: true,
              scope: ['openid', 'profile'],
              mapProfileToUser: (profile: { sub?: string }) => ({
                email: lineEmail(String(profile.sub ?? '')),
              }),
            },
          }
        : {}),
    },
    // 別のログイン方法同士を自動で結び付けない。OAuthのトークンは暗号化して保存する
    account: { accountLinking: { enabled: false }, encryptOAuthTokens: true },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      // D1の読み込み回数を減らすため、5分間はCookie内のセッション情報を使う
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    // IPアドレスは保存しない
    advanced: { ipAddress: { disableIpTracking: true } },
  });
}

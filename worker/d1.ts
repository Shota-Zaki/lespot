// Worker で使う Cloudflare D1 の最小限の型。
// @cloudflare/workers-types を入れずに済むよう、使うメソッドだけを宣言する。

export interface D1Result<T = unknown> {
  results: T[];
  meta: { changes: number; last_row_id?: number };
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  /** 渡した文を1つのトランザクションで順に実行する */
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

export interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

/** Workers Rate Limiting バインディング（wrangler.jsonc の ratelimits）。使うメソッドだけ */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  DB: D1Database;
  ASSETS: AssetsFetcher;
  /** 書き込み（/api/* の GET・HEAD 以外。/api/auth/* と /api/admin/* を除く）の送信元 IP ごとの回数制限。無ければ数えない */
  WRITE_RATE_LIMITER?: RateLimiter;
  /** 管理 API（/api/admin/*）の送信元 IP ごとの回数制限。無ければ数えない */
  ADMIN_RATE_LIMITER?: RateLimiter;
  /** 管理APIのBearerトークン（wrangler secret で設定） */
  LESPOT_ADMIN_TOKEN?: string;
  /** ログイン（Better Auth）。秘密の値はすべて wrangler secret / .dev.vars に置く */
  BETTER_AUTH_SECRET?: string;
  /** 公開URL（例：https://lespot.zakkolab.com）。OAuthの戻り先に使う */
  BETTER_AUTH_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  LINE_CHANNEL_ID?: string;
  LINE_CHANNEL_SECRET?: string;
}

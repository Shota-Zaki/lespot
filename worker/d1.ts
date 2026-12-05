// Worker で使う Cloudflare D1 の最小限の型。
// @cloudflare/workers-types を入れずに済むよう、使うメソッドだけを宣言する。

export interface D1Result<T = unknown> {
  results: T[];
  meta: { changes: number };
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
}

export interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  DB: D1Database;
  ASSETS: AssetsFetcher;
  /** 管理APIのBearerトークン（wrangler secret で設定） */
  LESPOT_ADMIN_TOKEN?: string;
}

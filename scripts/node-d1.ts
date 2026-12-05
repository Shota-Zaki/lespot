import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { D1Database, D1PreparedStatement, D1Result } from '../worker/d1';

/**
 * node:sqlite の上に Cloudflare D1 の API（使う部分だけ）を再現する。
 * テストと、認証テーブルのSQL生成（scripts/auth-schema.ts）で使う。本番では使わない。
 */
export function createNodeD1(): D1Database & { sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:');
  const execute = (sql: string, params: unknown[]): D1Result => {
    const stmt = sqlite.prepare(sql);
    const args = params.map((v) =>
      typeof v === 'boolean' ? Number(v) : v,
    ) as SQLInputValue[];
    if (stmt.columns().length > 0)
      return { results: stmt.all(...args) as never[], meta: { changes: 0 } };
    const info = stmt.run(...args);
    return {
      results: [],
      meta: {
        changes: Number(info.changes),
        last_row_id: Number(info.lastInsertRowid),
      },
    };
  };
  type NodeStatement = D1PreparedStatement & { exec: () => D1Result };
  const statement = (sql: string, params: unknown[] = []): NodeStatement => ({
    bind: (...values) => statement(sql, values),
    first: async <T>() =>
      (execute(sql, params).results[0] as T | undefined) ?? null,
    all: async <T>() => execute(sql, params) as D1Result<T>,
    run: async () => execute(sql, params),
    exec: () => execute(sql, params),
  });
  return {
    sqlite,
    prepare: (sql) => statement(sql),
    exec: async (sql: string) => {
      sqlite.exec(sql);
      return { count: 0, duration: 0 };
    },
    batch: async (statements) => {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map((s) => (s as NodeStatement).exec());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

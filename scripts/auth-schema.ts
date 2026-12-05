// Better Auth が使うテーブルの CREATE 文を出力する（migrations/0002_auth.sql の作成用）。
// 使い方：node --import tsx scripts/auth-schema.ts > migrations/0002_auth.sql
import { getMigrations } from 'better-auth/db/migration';
import { createAuth } from '../worker/auth';
import { createNodeD1 } from './node-d1';

const auth = createAuth({
  DB: createNodeD1(),
  BETTER_AUTH_SECRET: 'schema-generation-only-0123456789abcdef',
  BETTER_AUTH_URL: 'http://localhost:8787',
  GOOGLE_CLIENT_ID: 'x',
  GOOGLE_CLIENT_SECRET: 'x',
  LINE_CHANNEL_ID: 'x',
  LINE_CHANNEL_SECRET: 'x',
});
const { compileMigrations } = await getMigrations(auth.options);
process.stdout.write(
  `-- Better Auth（ログイン）のテーブル。scripts/auth-schema.ts で生成。\n${await compileMigrations()}\n`,
);

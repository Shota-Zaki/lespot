// PRが他の人の変更やデータを消していないかを確認する。
// 使い方: node --import tsx scripts/pr-guard.ts <base> <head> [--allow-removal] [--branch <name>]
// 例:     node --import tsx scripts/pr-guard.ts origin/main HEAD --branch noda
import { execFileSync } from 'node:child_process';

const ALLOWED_BRANCHES = ['suzaki', 'noda'];
const HISTORY_LIMIT = 300;

const args = process.argv.slice(2);
const positional = args.filter(
  (arg, i) => !arg.startsWith('--') && args[i - 1] !== '--branch',
);
const base = positional[0] ?? 'origin/main';
const head = positional[1] ?? 'HEAD';
const allowRemoval = args.includes('--allow-removal');
const branchIndex = args.indexOf('--branch');
const branch = branchIndex >= 0 ? args[branchIndex + 1] : undefined;

function git(...gitArgs: string[]): string {
  return execFileSync('git', gitArgs, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
}

function tryGit(...gitArgs: string[]): string | undefined {
  try {
    return git(...gitArgs);
  } catch {
    return undefined;
  }
}

const errors: string[] = [];
const removalErrors: string[] = [];

// 1. 作業ブランチ
if (branch !== undefined && !ALLOWED_BRANCHES.includes(branch)) {
  errors.push(
    `ブランチ「${branch}」からのPRです。作業ブランチは ${ALLOWED_BRANCHES.join(' / ')} のどれかに固定されています（CONTRIBUTING.md）。`,
  );
}

const mergeBase = git('merge-base', base, head);

// 2. GitHub画面からのアップロード
const uploadCommits = git('log', '--format=%h %s', `${base}..${head}`)
  .split('\n')
  .filter((line) => /\sAdd files via upload$/.test(line));
if (uploadCommits.length > 0) {
  errors.push(
    [
      'GitHub画面の「Add files via upload」によるCommitが含まれています。古いファイルで新しい変更を上書きする原因になるため使用禁止です。',
      'gitで最新のmainを取り込んだブランチ上で編集し直してください（CONTRIBUTING.md 3章）。',
      ...uploadCommits.map((line) => `  - ${line}`),
    ].join('\n'),
  );
}

// 3. ファイルの削除と、古い版での上書き
const changes = git('diff', '--name-status', '--no-renames', mergeBase, head)
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [status = '', path = ''] = line.split('\t');
    return { status, path };
  });

for (const { status, path } of changes) {
  if (status === 'D') {
    removalErrors.push(`- ファイルを削除しています: ${path}`);
    continue;
  }
  if (status !== 'M') continue;

  const newBlob = git('rev-parse', `${head}:${path}`);
  const baseBlob = tryGit('rev-parse', `${base}:${path}`);
  if (newBlob === baseBlob) continue;

  const commits = git(
    'log',
    `--max-count=${HISTORY_LIMIT}`,
    '--format=%H',
    base,
    '--',
    path,
  )
    .split('\n')
    .filter(Boolean);
  // 最新の版（現在のmain）以外の、過去の版と完全に一致していないか
  for (const commit of commits.slice(1)) {
    const oldBlob = tryGit('rev-parse', `${commit}:${path}`);
    if (oldBlob === newBlob) {
      removalErrors.push(
        `- ${path} が過去の版（${commit.slice(0, 7)}時点）と同じ内容に戻っています。古いコピーで上書きした可能性があります。`,
      );
      break;
    }
  }
}

// 4. スポットデータの件数減少
type Dataset = { spots?: { id?: unknown }[] };

function spotIds(ref: string, path: string): Set<string> | undefined {
  const raw = tryGit('show', `${ref}:${path}`);
  if (raw === undefined) return undefined;
  try {
    const data = JSON.parse(raw) as Dataset;
    return new Set(
      (data.spots ?? [])
        .map((spot) => spot.id)
        .filter((id): id is string => typeof id === 'string'),
    );
  } catch {
    return undefined;
  }
}

const dataFiles = git('ls-tree', '--name-only', mergeBase, 'data/')
  .split('\n')
  .filter((path) => path.endsWith('.json'));
for (const path of dataFiles) {
  const before = spotIds(mergeBase, path);
  const after = spotIds(head, path);
  if (before === undefined || after === undefined) continue;
  const removed = [...before].filter((id) => !after.has(id));
  if (removed.length > 0) {
    removalErrors.push(
      `- ${path} からスポットが${removed.length}件消えています: ${removed.slice(0, 20).join(', ')}${removed.length > 20 ? ' …' : ''}`,
    );
  }
}

if (removalErrors.length > 0) {
  if (allowRemoval) {
    console.log(
      'allow-removal ラベルがあるため、次の削除・巻き戻しを許可します:',
    );
    for (const message of removalErrors) console.log(`  ${message}`);
  } else {
    errors.push(
      [
        '削除・巻き戻しの疑いがあります。',
        ...removalErrors,
        '意図した削除・巻き戻しなら、PR本文に理由を書き、PRに allow-removal ラベルを付けてください。意図していなければ、最新のmainを取り込んで消えた内容を戻してください。',
      ].join('\n'),
    );
  }
}

if (errors.length > 0) {
  console.error('PRチェックで問題が見つかりました。\n');
  for (const message of errors) console.error(`✗ ${message}\n`);
  process.exit(1);
}

console.log(
  `PRチェックOK（比較: ${base.slice(0, 12)}...${head.slice(0, 12)}、変更${changes.length}ファイル）`,
);

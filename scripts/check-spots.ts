/**
 * data/spots/ のスポットファイルを検査して、結果を日本語で表示する。
 *   node --import tsx scripts/check-spots.ts
 * 問題（✗）があれば終了コード1。注意（!）だけなら0。
 */
import { appendFileSync } from 'node:fs';
import { readSpotFiles, SPOTS_DIR } from './spot-files';

const { spots, errors, warnings } = readSpotFiles();

// GitHub Actions では、結果をPRのチェック画面（Summary）にも出す。
// ログを開かなくても、どのファイルの何を直せばよいかが分かるようにするため。
const summaryFile = process.env.GITHUB_STEP_SUMMARY;
if (summaryFile) {
  const lines = [
    '## スポットファイルの検査（data/spots/）',
    '',
    errors.length > 0
      ? `**直す必要がある問題が${errors.length}件あります。** 項目の説明は docs/ADDING_SPOTS.md にあります。`
      : `問題なし（${spots.length}件）。`,
    '',
    ...errors.map((message) => `- ✗ ${message}`),
    ...(warnings.length > 0 ? ['', '### 注意（登録はできます）', ''] : []),
    ...warnings.map((message) => `- ! ${message}`),
    '',
  ];
  appendFileSync(summaryFile, lines.join('\n'));
}
for (const message of warnings) console.log(`! ${message}`);
for (const message of errors) console.error(`✗ ${message}`);
if (errors.length > 0) {
  console.error(
    `\n${errors.length}件の問題があります。docs/ADDING_SPOTS.md の項目説明を見て直してください。`,
  );
  process.exit(1);
}
const byCategory = new Map<string, number>();
for (const spot of spots)
  byCategory.set(spot.category, (byCategory.get(spot.category) ?? 0) + 1);
console.log(
  `OK: ${SPOTS_DIR}/ の${spots.length}件はすべて登録できる形式です（${[...byCategory].map(([k, n]) => `${k} ${n}件`).join('、')}）。`,
);

/**
 * data/spots/ のスポットファイルを検査して、結果を日本語で表示する。
 *   node --import tsx scripts/check-spots.ts
 * 問題（✗）があれば終了コード1。注意（!）だけなら0。
 */
import { readSpotFiles, SPOTS_DIR } from './spot-files';

const { spots, errors, warnings } = readSpotFiles();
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

/**
 * data/spots/ のスポットファイル（1件1ファイル）を読み込んで検査する。
 * 追加の手順は docs/ADDING_SPOTS.md。検査は `node --import tsx scripts/check-spots.ts` と
 * `npm test`（tests/spot-files.test.ts）の両方から使う。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  datasetSchema,
  spotSchema,
  type Dataset,
  type Spot,
} from '../src/lib/validation';
import { distanceMeters } from '../src/lib/search';

export const SPOTS_DIR = 'data/spots';

/** これより近い同じカテゴリのスポットは、二重登録の疑いとして知らせる */
const DUPLICATE_METERS = 10;

export interface SpotFilesResult {
  spots: Spot[];
  /** 直さないと登録できない問題。「ファイル名: 内容」の形 */
  errors: string[];
  /** 登録はできるが、人が確認したほうがよい点 */
  warnings: string[];
}

export function readSpotFiles(
  dir = SPOTS_DIR,
  today = new Date().toISOString().slice(0, 10),
): SpotFilesResult {
  const spots: Spot[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort();

  for (const file of files) {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    } catch {
      errors.push(`${file}: JSONとして読めません（カンマや引用符を確認）`);
      continue;
    }
    const parsed = spotSchema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const where = issue.path.length ? issue.path.join('.') : '全体';
        errors.push(`${file}: ${where} — ${issue.message}`);
      }
      continue;
    }
    const spot = parsed.data;
    if (file !== `${spot.id}.json`)
      errors.push(
        `${file}: ファイル名は id と同じ「${spot.id}.json」にしてください`,
      );
    if (spot.verifiedAt > today)
      errors.push(
        `${file}: verifiedAt（確認日）が未来の日付です: ${spot.verifiedAt}`,
      );
    if (spot.validUntil < today)
      warnings.push(
        `${file}: 確認期限（validUntil ${spot.validUntil}）が切れています。再確認が必要です`,
      );
    spots.push(spot);
  }

  for (let i = 0; i < spots.length; i++) {
    for (let j = i + 1; j < spots.length; j++) {
      const a = spots[i]!;
      const b = spots[j]!;
      if (a.category !== b.category) continue;
      const meters = distanceMeters(a, b);
      if (meters < DUPLICATE_METERS)
        warnings.push(
          `${a.id}.json と ${b.id}.json: 同じカテゴリで約${meters.toFixed(1)}mしか離れていません。同じ場所の二重登録でないか確認してください`,
        );
    }
  }

  const whole = datasetSchema.safeParse({ schemaVersion: 1, spots });
  if (!whole.success && errors.length === 0)
    for (const issue of whole.error.issues) errors.push(issue.message);

  return { spots, errors, warnings };
}

/** 問題が1つでもあれば例外にする。登録スクリプト用 */
export function loadSpotDataset(dir = SPOTS_DIR): Dataset {
  const { spots, errors } = readSpotFiles(dir);
  if (errors.length > 0)
    throw new Error(
      `スポットファイルに問題があります:\n${errors.map((e) => `- ${e}`).join('\n')}`,
    );
  return { schemaVersion: 1, spots };
}

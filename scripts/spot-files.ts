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

/** 確認期限は確認日からこの日数まで（今の運用は30日。docs/ADDING_SPOTS.md） */
const MAX_VALID_DAYS = 30;

/** 手順書の例をそのまま写したときに残る文字 */
const PLACEHOLDER = /〇〇|○○|example/i;

/**
 * 出典URLが手順書の例のままか。
 * 「examples」を含む実在のページを止めないよう、例示用のドメインと手順書の例のURLだけを見る。
 */
function isPlaceholderUrl(url: string): boolean {
  if (/〇〇|○○/.test(url)) return true;
  try {
    const { hostname, pathname } = new URL(url);
    return (
      /(^|\.)example(\.(com|org|net))?$/i.test(hostname) ||
      pathname.toLowerCase() === '/example'
    );
  } catch {
    return false;
  }
}

/** OpenStreetMap の地点（node/123 など）。書き方の違い（末尾の / や # 以降）を無視して比べる */
function osmElement(url: string): string | null {
  const { hostname, pathname } = new URL(url);
  if (hostname !== 'www.openstreetmap.org' && hostname !== 'openstreetmap.org')
    return null;
  const match = /^\/(node|way|relation)\/(\d+)/.exec(pathname);
  return match ? `${match[1]}/${match[2]}` : null;
}

/** Google の地図・検索は出典にできない（AGENTS.md） */
function isGoogleSource(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      /(^|\.)google\.[a-z.]+$/.test(host) ||
      /(^|\.)goo\.gl$/.test(host) ||
      /(^|\.)googleusercontent\.com$/.test(host)
    );
  } catch {
    return false;
  }
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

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
    if (spot.fixture)
      errors.push(
        `${file}: fixture は false にしてください（テスト用・架空のスポットは登録できません）`,
      );
    if (!spot.published)
      errors.push(
        `${file}: published は true にしてください（載せないスポットはファイルを作りません）`,
      );
    if (daysBetween(spot.verifiedAt, spot.validUntil) > MAX_VALID_DAYS)
      errors.push(
        `${file}: validUntil（確認期限）は verifiedAt（確認日）の30日後までにしてください: ${spot.verifiedAt} → ${spot.validUntil}`,
      );
    if (isGoogleSource(spot.sourceUrl))
      errors.push(
        `${file}: sourceUrl にGoogleのページは使えません。公式サイト・自治体の公開データ・OpenStreetMapなどを出典にしてください`,
      );
    if (
      PLACEHOLDER.test(spot.name) ||
      PLACEHOLDER.test(spot.address) ||
      isPlaceholderUrl(spot.sourceUrl)
    )
      errors.push(
        `${file}: 手順書の例の文字（〇〇、example）が残っています。実際の名前・住所・出典に直してください`,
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

  const bySource = new Map<string, string>();
  for (const spot of spots) {
    // OpenStreetMap の同じ地点を別のIDで二重に登録していないか
    const element = osmElement(spot.sourceUrl);
    if (!element) continue;
    const first = bySource.get(element);
    if (first)
      errors.push(
        `${spot.id}.json: ${first}.json と同じOpenStreetMapの地点（${spot.sourceUrl}）です。二重登録になっています`,
      );
    else bySource.set(element, spot.id);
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

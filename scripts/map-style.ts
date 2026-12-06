/**
 * 地図のスタイル（public/map-style.json）を作り直す。
 *   npm run map:style
 * OpenFreeMap の bright を GET し、src/lib/roadMapStyle.ts の buildMapStyle で変換して書き出す
 * （2026-12-06 オーナー決定：スタイル JSON を自分で置く。画面は毎回 bright を取らない）。
 * 見た目を変えるときは roadMapStyle.ts を直してから、このスクリプトで再生成し、差分を確かめて Commit する。
 * 手順は docs/OPERATIONS.md の「地図タイル」。
 */
import { writeFileSync } from 'node:fs';
import { format, resolveConfig } from 'prettier';
import type { StyleSpecification } from 'maplibre-gl';
import { buildMapStyle, MAP_STYLE_SOURCE_URL } from '../src/lib/roadMapStyle';

const OUTPUT = 'public/map-style.json';

const res = await fetch(MAP_STYLE_SOURCE_URL, {
  signal: AbortSignal.timeout(20_000),
});
if (!res.ok) {
  console.error(
    `${MAP_STYLE_SOURCE_URL} を取得できません（状態 ${res.status}）`,
  );
  process.exit(1);
}
const bright = (await res.json()) as StyleSpecification;
if (bright.version !== 8 || !Array.isArray(bright.layers)) {
  console.error(
    '取得したスタイルの形が想定と違います（version 8 と layers が必要）',
  );
  process.exit(1);
}

const fetchedOn = new Date().toISOString().slice(0, 10);
const style = buildMapStyle(bright, fetchedOn);
const options = (await resolveConfig(OUTPUT)) ?? {};
const text = await format(JSON.stringify(style), {
  ...options,
  filepath: OUTPUT,
});
writeFileSync(OUTPUT, text);
console.log(
  `${OUTPUT} を書き出しました（レイヤー ${style.layers.length} 件、取得日 ${fetchedOn}）`,
);

// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readSpotFiles } from '../scripts/spot-files';
import { spot } from './fixtures';

describe('data/spots（1件1ファイルのスポット）', () => {
  const { spots, errors } = readSpotFiles();

  it('すべてのファイルが登録できる形式である', () => {
    expect(errors).toEqual([]);
    expect(spots.length).toBeGreaterThan(0);
    for (const s of spots) expect(s.fixture).toBe(false);
  });

  it('OSM由来のベンチは料金を未確認とし、OpenStreetMapを出典にする', () => {
    for (const s of spots.filter((x) => x.id.startsWith('osm-bench-'))) {
      expect(s.cost).toBe('unknown');
      expect(s.rights).toContain('OpenStreetMap contributors');
      expect(s.sourceUrl).toBe(
        `https://www.openstreetmap.org/node/${s.id.slice('osm-bench-'.length)}`,
      );
    }
  });
});

describe('readSpotFiles の検査', () => {
  const today = '2026-12-05';
  const valid = {
    ...spot,
    id: 'check-input',
    name: 'Check input',
    fixture: false,
    verifiedAt: '2026-12-01',
    validUntil: '2026-12-31',
  };
  let dir = '';
  function write(files: Record<string, unknown>): string {
    dir = mkdtempSync(join(tmpdir(), 'lespot-spots-'));
    for (const [name, body] of Object.entries(files))
      writeFileSync(
        join(dir, name),
        typeof body === 'string' ? body : JSON.stringify(body),
      );
    return dir;
  }
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('正しいファイルを受け付ける', () => {
    const result = readSpotFiles(write({ 'check-input.json': valid }), today);
    expect(result.errors).toEqual([]);
    expect(result.spots).toHaveLength(1);
  });

  it('壊れたJSON・項目の不足・ファイル名の不一致・未来の確認日を、ファイル名付きで知らせる', () => {
    const result = readSpotFiles(
      write({
        'broken.json': '{',
        'no-source.json': { ...valid, id: 'no-source', sourceUrl: undefined },
        'other-name.json': valid,
        'future.json': { ...valid, id: 'future', verifiedAt: '2026-12-06' },
      }),
      today,
    );
    expect(result.errors.some((e) => e.startsWith('broken.json:'))).toBe(true);
    expect(
      result.errors.some((e) => e.startsWith('no-source.json: sourceUrl')),
    ).toBe(true);
    expect(result.errors.some((e) => e.includes('check-input.json'))).toBe(
      true,
    );
    expect(result.errors.some((e) => e.startsWith('future.json:'))).toBe(true);
  });

  it('期限切れと、近すぎる同カテゴリのスポットは注意として知らせる', () => {
    const result = readSpotFiles(
      write({
        'check-input.json': { ...valid, validUntil: '2026-12-02' },
        'check-near.json': { ...valid, id: 'check-near' },
      }),
      today,
    );
    expect(result.errors).toEqual([]);
    expect(result.warnings.some((w) => w.includes('期限'))).toBe(true);
    expect(result.warnings.some((w) => w.includes('二重登録'))).toBe(true);
  });
});

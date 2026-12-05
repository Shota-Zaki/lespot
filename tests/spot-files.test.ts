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
    address: '名古屋市中区栄1丁目',
    sourceUrl: 'https://www.city.nagoya.jp/kurashi/park.html',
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

  it('AIが間違えやすい点（架空・非公開・長すぎる期限・Google出典・例の写し・同じOSM地点）を止める', () => {
    const osm = 'https://www.openstreetmap.org/node/123';
    const cases: Record<string, [Record<string, unknown>, string]> = {
      'fixture.json': [{ fixture: true }, 'fixture'],
      'hidden.json': [{ published: false }, 'published'],
      'long.json': [{ validUntil: '2027-02-01' }, '30日後まで'],
      'one-day-over.json': [{ validUntil: '2027-01-01' }, '30日後まで'],
      'copied-url.json': [
        { sourceUrl: 'https://www.city.nagoya.jp/example' },
        '例の文字',
      ],
      // 「examples」を含む実在のページは止めない
      'real-url.json': [
        { sourceUrl: 'https://www.city.nagoya.jp/examples/park.html' },
        '',
      ],
      'reversed.json': [{ validUntil: '2026-11-30' }, '確認日以降'],
      'google.json': [
        { sourceUrl: 'https://www.google.com/maps/place/x' },
        'Google',
      ],
      'short-link.json': [
        { sourceUrl: 'https://maps.app.goo.gl/abc' },
        'Google',
      ],
      'copied.json': [{ name: '〇〇公園のベンチ' }, '例の文字'],
      'osm-a.json': [{ sourceUrl: osm, lat: 35.1 }, ''],
      'osm-b.json': [
        { sourceUrl: `${osm}/#map=19/35.2/136.9`, lat: 35.2 },
        '同じOpenStreetMapの地点',
      ],
      // 番号が同じでも、種類（node と way）が違えば別の地点
      'osm-c.json': [
        { sourceUrl: 'https://www.openstreetmap.org/way/123', lat: 35.3 },
        '',
      ],
    };
    const files = Object.fromEntries(
      Object.entries(cases).map(([name, [patch]]) => [
        name,
        { ...valid, id: name.replace('.json', ''), ...patch },
      ]),
    );
    const result = readSpotFiles(write(files), today);
    for (const [name, [, expected]] of Object.entries(cases)) {
      const mine = result.errors.filter((e) => e.startsWith(`${name}:`));
      if (expected === '') expect(mine).toEqual([]);
      else
        expect([name, mine.some((e) => e.includes(expected)), mine]).toEqual([
          name,
          true,
          mine,
        ]);
    }
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildShareUrl,
  readSpotParam,
  withSpotParam,
} from '../src/lib/spotLink';
import { spotSchema } from '../src/lib/validation';
import { spot } from './fixtures';

// 個別スポットを共有するURL（I-22）。URLに書くのはスポットIDだけ。

describe('readSpotParam', () => {
  it('reads a well-formed spot id', () => {
    expect(readSpotParam('?spot=noritake-garden')).toEqual({
      kind: 'spot',
      id: 'noritake-garden',
    });
    expect(readSpotParam('?utm_source=x&spot=tsuruma-park')).toEqual({
      kind: 'spot',
      id: 'tsuruma-park',
    });
  });

  it('tells a missing spot from a malformed one, and never returns the raw value', () => {
    expect(readSpotParam('')).toEqual({ kind: 'none' });
    expect(readSpotParam('?utm_source=x')).toEqual({ kind: 'none' });
    for (const search of [
      '?spot=',
      '?spot',
      '?spot=%3Cscript%3E',
      '?spot=Noritake',
      '?spot=-leading-hyphen',
      '?spot=a%20b',
      '?spot=35.1709,136.9084',
      `?spot=${'a'.repeat(65)}`,
    ])
      expect(readSpotParam(search)).toEqual({ kind: 'invalid' });
  });

  it('uses the first value when spot is repeated', () => {
    expect(readSpotParam('?spot=tsuruma-park&spot=noritake-garden')).toEqual({
      kind: 'spot',
      id: 'tsuruma-park',
    });
    expect(readSpotParam('?spot=%3Cscript%3E&spot=tsuruma-park')).toEqual({
      kind: 'invalid',
    });
  });

  it('accepts exactly the ids the spot schema accepts', () => {
    // 公開用のスキーマは合成データの名前と fixture の印を拒否するので、IDだけを見られる形にする
    const base = { ...spot, name: '休憩場所', fixture: false };
    for (const id of ['a', 'a-1', '0abc', 'a'.repeat(64)]) {
      expect(spotSchema.safeParse({ ...base, id }).success).toBe(true);
      expect(readSpotParam(`?spot=${id}`)).toEqual({ kind: 'spot', id });
    }
    for (const id of ['A', '-a', 'a_b', 'a'.repeat(65)]) {
      expect(spotSchema.safeParse({ ...base, id }).success).toBe(false);
      expect(readSpotParam(`?spot=${id}`)).toEqual({ kind: 'invalid' });
    }
  });
});

describe('withSpotParam', () => {
  const base = 'https://lespot.example';

  it('adds, replaces and removes only the spot', () => {
    expect(withSpotParam(`${base}/`, 'tsuruma-park')).toBe(
      `${base}/?spot=tsuruma-park`,
    );
    expect(withSpotParam(`${base}/?spot=tsuruma-park`, 'noritake-garden')).toBe(
      `${base}/?spot=noritake-garden`,
    );
    expect(withSpotParam(`${base}/?spot=tsuruma-park`, null)).toBe(`${base}/`);
    expect(withSpotParam(`${base}/`, null)).toBe(`${base}/`);
  });

  it('keeps the other query parameters and the hash as written', () => {
    expect(
      withSpotParam(`${base}/?utm_source=x&spot=tsuruma-park#spot-map`, null),
    ).toBe(`${base}/?utm_source=x#spot-map`);
    expect(
      withSpotParam(
        `${base}/?utm_source=a%20b&spot=tsuruma-park&ref=c+d#spot-map`,
        'noritake-garden',
      ),
    ).toBe(`${base}/?utm_source=a%20b&ref=c+d&spot=noritake-garden#spot-map`);
    expect(
      withSpotParam(`${base}/?utm_source=x#spot-map`, 'tsuruma-park'),
    ).toBe(`${base}/?utm_source=x&spot=tsuruma-park#spot-map`);
  });

  it('removes every spot, including a malformed or repeated one', () => {
    expect(
      withSpotParam(`${base}/?spot=%3Cscript%3E&a=1&spot=tsuruma-park`, null),
    ).toBe(`${base}/?a=1`);
    expect(withSpotParam(`${base}/?spot&a=1`, null)).toBe(`${base}/?a=1`);
  });

  it('does not write a value that is not a spot id', () => {
    expect(withSpotParam(`${base}/?a=1`, '<script>')).toBe(`${base}/?a=1`);
    expect(withSpotParam(`${base}/`, '35.1709,136.9084')).toBe(`${base}/`);
  });
});

describe('buildShareUrl', () => {
  it('is the origin and the spot id only', () => {
    expect(buildShareUrl('https://lespot.example', 'tsuruma-park')).toBe(
      'https://lespot.example/?spot=tsuruma-park',
    );
    // 今のURLを渡されても、ほかのクエリ・ハッシュ・パスは含めない
    expect(
      buildShareUrl(
        'https://lespot.example/terms.html?utm_source=x#spot-map',
        'tsuruma-park',
      ),
    ).toBe('https://lespot.example/?spot=tsuruma-park');
  });

  it('refuses a value that is not a spot id', () => {
    expect(buildShareUrl('https://lespot.example', '<script>')).toBeNull();
    expect(buildShareUrl('https://lespot.example', '')).toBeNull();
  });
});

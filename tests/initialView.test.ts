import { describe, expect, it } from 'vitest';
import {
  FIT_COUNT,
  FIT_MAX_ZOOM,
  FIT_MIN_ZOOM,
  PIN_EXTENT,
  RESULTS_PANEL_FALLBACK,
  addPanelRoom,
  fitPaddingFor,
  fitZoomAround,
  type FitPadding,
} from '../src/lib/initialView';

const sakae = { lat: 35.1709, lon: 136.9084 };
const size = { width: 1280, height: 800 };
const padding: FitPadding = { top: 80, right: 80, bottom: 80, left: 80 };

/** 経度1度あたりの、ズーム z の画面の px（512px タイル） */
const pxPerLon = (zoom: number) => (512 * 2 ** zoom) / 360;

/** 起点から東へ dx px（ズーム z）の地点 */
function east(dxPx: number, zoom: number) {
  return { lat: sakae.lat, lon: sakae.lon + dxPx / pxPerLon(zoom) };
}

describe('fitZoomAround（起点を中心に近いピンが入るズーム）', () => {
  it('対象が0件ならズーム16のまま', () => {
    expect(fitZoomAround(sakae, [], size, padding)).toBe(FIT_MAX_ZOOM);
  });

  it('ズーム16で全部が余白の内側に入っていれば16のまま（上げない）', () => {
    const near = [east(100, 16), { lat: sakae.lat - 0.0005, lon: sakae.lon }];
    expect(fitZoomAround(sakae, near, size, padding)).toBe(16);
  });

  it('遠い点は、そのピンが余白の端に入るズームまで下げる', () => {
    // ズーム14で中心から東へ (640 - 80 - 17) px の点は、ズーム14でちょうど右の余白の端に入る
    const edge = 640 - padding.right - PIN_EXTENT.right;
    const zoom = fitZoomAround(sakae, [east(edge, 14)], size, padding);
    expect(zoom).toBeLessThanOrEqual(14);
    expect(zoom).toBeGreaterThan(13.98);
    // 求めたズームで、ピンの右端は余白の内側にある
    const dx = (edge / pxPerLon(14)) * pxPerLon(zoom);
    expect(dx + PIN_EXTENT.right).toBeLessThanOrEqual(640 - padding.right);
  });

  it('下限13で止める（それより遠い点は入らないまま）', () => {
    const far = { lat: sakae.lat, lon: sakae.lon + 0.2 };
    expect(fitZoomAround(sakae, [far], size, padding)).toBe(FIT_MIN_ZOOM);
  });

  it('近い順の先頭5件だけを見て、6件目以降は見ない', () => {
    const five = Array.from({ length: FIT_COUNT }, (_, i) =>
      east(50 + i * 10, 16),
    );
    const far = { lat: sakae.lat, lon: sakae.lon + 0.2 };
    expect(fitZoomAround(sakae, [...five, far], size, padding)).toBe(16);
    expect(fitZoomAround(sakae, [far, ...five], size, padding)).toBe(
      FIT_MIN_ZOOM,
    );
  });

  it('同じ距離の北と南の点は、上下の余白の違いで必要なズームが変わる', () => {
    const uneven: FitPadding = { top: 200, right: 80, bottom: 60, left: 80 };
    const d = 0.01;
    const north = fitZoomAround(
      sakae,
      [{ lat: sakae.lat + d, lon: sakae.lon }],
      size,
      uneven,
    );
    const south = fitZoomAround(
      sakae,
      [{ lat: sakae.lat - d, lon: sakae.lon }],
      size,
      uneven,
    );
    // 上の余白が広い（上に使える高さが狭い）ので、北の点のほうがズームを下げる
    expect(north).toBeLessThan(south);
    expect(north).toBeGreaterThanOrEqual(FIT_MIN_ZOOM);
    expect(south).toBeLessThanOrEqual(FIT_MAX_ZOOM);
  });

  it('画面の大きさが分からない（0）ときはズーム16', () => {
    const far = { lat: sakae.lat, lon: sakae.lon + 0.02 };
    expect(fitZoomAround(sakae, [far], { width: 0, height: 0 }, padding)).toBe(
      FIT_MAX_ZOOM,
    );
  });

  it('余白を除くとピンが入らないほど低い画面では合わせない（ズーム16）', () => {
    const far = { lat: sakae.lat, lon: sakae.lon + 0.02 };
    expect(
      fitZoomAround(sakae, [far], { width: 800, height: 200 }, padding),
    ).toBe(FIT_MAX_ZOOM);
  });
});

describe('addPanelRoom（開いている一覧の分を避ける）', () => {
  it('スマホ幅は下にシートの高さ＋8px、PC は左にパネルの右端＋16px を取る', () => {
    const panel = { left: 16, width: 412, height: 170 };
    expect(addPanelRoom(fitPaddingFor(390), 390, panel)).toEqual({
      ...fitPaddingFor(390),
      bottom: 178,
    });
    expect(addPanelRoom(fitPaddingFor(1280), 1280, panel)).toEqual({
      ...fitPaddingFor(1280),
      left: 444,
    });
  });

  it('一覧の分を避けると、同じ点でもズームが下がる（左の点）', () => {
    const west = { lat: sakae.lat, lon: sakae.lon - 0.004 };
    const plain = fitZoomAround(sakae, [west], size, fitPaddingFor(1280));
    const withPanel = fitZoomAround(
      sakae,
      [west],
      size,
      addPanelRoom(fitPaddingFor(1280), 1280, RESULTS_PANEL_FALLBACK),
    );
    expect(withPanel).toBeLessThan(plain);
  });
});

describe('fitPaddingFor（部品を避ける余白）', () => {
  it('799px 以下と 800px 以上で分け、スマホは上を広く取る（ワンタップの列）', () => {
    const phone = fitPaddingFor(390);
    const desktop = fitPaddingFor(1280);
    expect(fitPaddingFor(799)).toEqual(phone);
    expect(fitPaddingFor(800)).toEqual(desktop);
    expect(phone.top).toBeGreaterThan(desktop.top);
    for (const value of [...Object.values(phone), ...Object.values(desktop)])
      expect(value).toBeGreaterThan(0);
  });
});

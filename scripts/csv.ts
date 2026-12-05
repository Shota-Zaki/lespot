import { parse } from 'csv-parse/sync';
import { parseDataset, type Dataset } from '../src/lib/validation';

export const columns = [
  'id',
  'name',
  'category',
  'lat',
  'lon',
  'address',
  'cost',
  'conditions',
  'facilities',
  'sourceUrl',
  'sourceLabel',
  'rights',
  'verifiedAt',
  'validUntil',
  'published',
  'fixture',
];

export const optionalColumns = [
  'accessNote',
  'seatCapacity',
  'smokingArea',
  'seatDetail',
  'amenities',
  'photos',
];

/** 旧CSVの列。読み込みだけ受け付け、validation の normalizeLegacySpot で新形式へ読み替える */
const legacyColumns = ['seatScale'];

const allAllowedColumns = new Set([
  ...columns,
  ...optionalColumns,
  ...legacyColumns,
]);

export function exportCsv(data: Dataset): string {
  const quote = (value: unknown) => {
    const text = String(value ?? '');
    if (/^[\s]*[=+@-]/u.test(text))
      throw new Error('表計算で数式として解釈される値はCSVへ出力できません');
    return `"${text.replaceAll('"', '""')}"`;
  };
  const parsed = parseDataset(data);
  const hasExtended = parsed.spots.some(
    (s) =>
      s.accessNote !== undefined ||
      s.seatCapacity !== undefined ||
      s.smokingArea !== undefined ||
      s.seatDetail !== undefined ||
      s.amenities !== undefined ||
      s.photos !== undefined,
  );
  const exportHeaders = hasExtended
    ? [...columns, ...optionalColumns]
    : columns;

  return (
    [
      exportHeaders.join(','),
      ...parsed.spots.map((spot) => {
        const row: Record<string, unknown> = {
          ...spot,
          facilities: spot.facilities.join('|'),
          accessNote: spot.accessNote ?? '',
          seatCapacity: spot.seatCapacity ?? '',
          smokingArea: spot.smokingArea ?? '',
          seatDetail: spot.seatDetail ?? '',
          amenities: spot.amenities ? JSON.stringify(spot.amenities) : '',
          photos: spot.photos ? JSON.stringify(spot.photos) : '',
        };
        return exportHeaders.map((column) => quote(row[column])).join(',');
      }),
    ].join('\r\n') + '\r\n'
  );
}

export function importCsv(content: string, today?: string): Dataset {
  const records = parse(content, {
    bom: true,
    skip_empty_lines: true,
    columns: (headers: string[]) => {
      if (
        new Set(headers).size !== headers.length ||
        columns.some((c) => !headers.includes(c)) ||
        headers.some((h) => !allAllowedColumns.has(h))
      )
        throw new Error(
          'CSV列が一致しません。data/template.csvを使用してください',
        );
      return headers;
    },
  }) as Record<string, string>[];
  const ids = new Set<string>();
  for (const row of records) {
    if (!['true', 'false'].includes(row.published ?? ''))
      throw new Error('publishedはtrueまたはfalseで指定してください');
    if (!row.id || ids.has(row.id))
      throw new Error('IDが空欄または重複しています');
    ids.add(row.id);
  }
  const spots = records
    .filter((r) => r.published === 'true')
    .map((r) => {
      const base: Record<string, unknown> = {
        id: r.id,
        name: r.name,
        category: r.category,
        lat: r.lat?.trim() ? Number(r.lat) : NaN,
        lon: r.lon?.trim() ? Number(r.lon) : NaN,
        address: r.address,
        cost: r.cost,
        conditions: r.conditions,
        facilities: r.facilities?.trim()
          ? r.facilities.split('|').map((x) => x.trim())
          : [],
        sourceUrl: r.sourceUrl,
        sourceLabel: r.sourceLabel,
        rights: r.rights,
        verifiedAt: r.verifiedAt,
        validUntil: r.validUntil,
        published: r.published === 'true',
        fixture: r.fixture === 'false' ? false : true,
      };
      if (r.accessNote?.trim()) base.accessNote = r.accessNote.trim();
      if (r.seatCapacity?.trim()) base.seatCapacity = r.seatCapacity.trim();
      if (r.smokingArea?.trim()) base.smokingArea = r.smokingArea.trim();
      if (r.seatScale?.trim()) base.seatScale = r.seatScale.trim();
      if (r.seatDetail?.trim()) base.seatDetail = r.seatDetail.trim();
      if (r.amenities?.trim()) base.amenities = JSON.parse(r.amenities);
      if (r.photos?.trim()) base.photos = JSON.parse(r.photos);
      return base;
    });
  return parseDataset({ schemaVersion: 1, spots }, today);
}

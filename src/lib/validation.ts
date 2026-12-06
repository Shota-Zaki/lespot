import { z } from 'zod';

const text = z.string().trim().min(1).max(600);
const httpsUrl = z.url().refine((v) => {
  const u = new URL(v);
  return u.protocol === 'https:' && !u.username && !u.password;
}, '出典は認証情報を含まないHTTPS URLにしてください');

const photoUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((v) => {
    if (v.startsWith('/photos/')) {
      return (
        !v.includes('..') &&
        !v.includes('\\') &&
        /^\/photos\/[A-Za-z0-9._/-]+$/.test(v)
      );
    }
    try {
      const u = new URL(v);
      return u.protocol === 'https:' && !u.username && !u.password;
    } catch {
      return false;
    }
  }, '写真URLはHTTPSまたは /photos/... の相対パスにしてください');

/** 2月公開時のカテゴリ（要件書v3 3章）。rest=ベンチ・休憩スペース */
export const categorySchema = z.enum([
  'rest',
  'smoking',
  'toilet',
  'charging',
  'cafe',
]);
/** 旧カテゴリ（park/public/other）は休憩スペースとして読む。cafeはそのまま */
const LEGACY_CATEGORY: Record<string, z.infer<typeof categorySchema>> = {
  park: 'rest',
  public: 'rest',
  other: 'rest',
};
export const costSchema = z.enum(['free', 'paid', 'unknown']);
/** 座れる人数の目安（要件書v3 4章）。正確な数は持たない */
export const seatCapacitySchema = z.enum(['1-2', '3-5', '6-10', '10+']);
/** 喫煙所の屋内／屋外（喫煙所カテゴリだけ） */
export const smokingAreaSchema = z.enum(['indoor', 'outdoor']);
export const seatingTypeSchema = z.enum([
  'bench',
  'chair',
  'sofa',
  'bench_backrest',
  'bench_backless',
  'single_chair',
  'counter',
  'other',
]);
export const deskLevelSchema = z.enum(['yes', 'side_table', 'no']);
export const roofLevelSchema = z.enum(['indoor', 'roofed', 'outdoor']);
export const smokingLevelSchema = z.enum([
  'allowed',
  'no_smoking_nearby',
  'no_smoking',
]);
export const costTierSchema = z.enum([
  'free',
  'conditional_free',
  'paid',
  'unknown',
]);
export const acLevelSchema = z.enum(['strong', 'weak', 'none']);
export const wifiLevelSchema = z.enum(['yes', 'no']);
export const powerLevelSchema = z.enum([
  'outlet',
  'usb',
  'both',
  'paid_nearby',
  'none',
]);
export const stayDurationSchema = z.enum(['short_15m', 'medium_1h', 'long']);
export const photoRoleSchema = z.enum(['spot', 'landmark', 'extra']);

export const amenitiesSchema = z.strictObject({
  indoor: z.boolean().optional(),
  toilet: z.boolean().optional(),
  power: z.boolean().optional(),
  desk: z.boolean().optional(),
  seatingTypes: z.array(seatingTypeSchema).max(8).optional(),
  vendingMachine: z.boolean().optional(),
  deskLevel: deskLevelSchema.optional(),
  roofLevel: roofLevelSchema.optional(),
  smokingLevel: smokingLevelSchema.optional(),
  costTier: costTierSchema.optional(),
  acLevel: acLevelSchema.optional(),
  wifiLevel: wifiLevelSchema.optional(),
  powerLevel: powerLevelSchema.optional(),
  powerLevels: z.array(powerLevelSchema).max(5).optional(),
  stayDuration: stayDurationSchema.optional(),
  stayDurations: z.array(stayDurationSchema).max(3).optional(),
});

export const photoSchema = z.strictObject({
  url: photoUrlSchema,
  caption: z.string().trim().max(120).optional(),
  role: photoRoleSchema.optional(),
});

export const coordinatesSchema = z.object({
  lat: z.number().min(-85).max(85),
  lon: z.number().min(-180).max(180),
});

/**
 * 旧形式のレコード（Redisの既存データなど）を新形式へ読み替える。
 * - 旧カテゴリ → rest
 * - 混み具合（amenities.crowdLevel）は機能削除のため捨てる
 * - seatScale（少/普通/多）は新しい4段階に確実に対応する「多め（15人以上）」だけ 10+ に移し、
 *   それ以外は推測せず未確認にする
 */
export function normalizeLegacySpot(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
  const src = input as Record<string, unknown>;
  const out: Record<string, unknown> = { ...src };
  if (typeof src.category === 'string' && src.category in LEGACY_CATEGORY)
    out.category = LEGACY_CATEGORY[src.category];
  if ('seatScale' in src) {
    delete out.seatScale;
    if (src.seatScale === 'many' && out.seatCapacity === undefined)
      out.seatCapacity = '10+';
  }
  const amenities = src.amenities;
  if (
    amenities &&
    typeof amenities === 'object' &&
    !Array.isArray(amenities) &&
    'crowdLevel' in amenities
  ) {
    const rest = { ...(amenities as Record<string, unknown>) };
    delete rest.crowdLevel;
    out.amenities = rest;
  }
  return out;
}

/** スポットIDの形。URLから読んだ値（共有URLの spot）もこの形だけを受け付ける */
export const SPOT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

const spotObjectSchema = z
  .strictObject({
    id: z.string().regex(SPOT_ID_PATTERN),
    name: text,
    category: categorySchema,
    lat: z.number().min(34.8).max(35.5),
    lon: z.number().min(136.5).max(137.3),
    address: text,
    cost: costSchema,
    conditions: text,
    facilities: z.array(text).max(20),
    sourceUrl: httpsUrl,
    sourceLabel: text,
    rights: text,
    verifiedAt: z.iso.date(),
    validUntil: z.iso.date(),
    published: z.literal(true),
    fixture: z.literal(false),
    accessNote: z.string().trim().min(1).max(200).optional(),
    seatCapacity: seatCapacitySchema.optional(),
    smokingArea: smokingAreaSchema.optional(),
    seatDetail: z.string().trim().min(1).max(120).optional(),
    amenities: amenitiesSchema.optional(),
    photos: z.array(photoSchema).max(10).optional(),
  })
  .superRefine((s, ctx) => {
    if (s.validUntil < s.verifiedAt)
      ctx.addIssue({
        code: 'custom',
        message: '確認期限は確認日以降にしてください',
      });
    if (
      /^(test|fixture|sample|demo)(-|$)/i.test(s.id) ||
      /架空|テスト用/.test(s.name)
    )
      ctx.addIssue({
        code: 'custom',
        message: 'テスト用データは公開できません',
      });
    if (s.smokingArea && s.category !== 'smoking')
      ctx.addIssue({
        code: 'custom',
        message: '屋内／屋外の区分は喫煙所だけに設定できます',
      });
  });

export const spotSchema = z.preprocess(normalizeLegacySpot, spotObjectSchema);

export const datasetSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    spots: z.array(spotSchema).max(500),
  })
  .superRefine((d, ctx) => {
    const ids = new Set<string>();
    for (const s of d.spots) {
      if (ids.has(s.id))
        ctx.addIssue({ code: 'custom', message: `ID重複: ${s.id}` });
      ids.add(s.id);
    }
  });

export type Spot = z.infer<typeof spotSchema>;
export type SpotAmenities = z.infer<typeof amenitiesSchema>;
export type SpotPhoto = z.infer<typeof photoSchema>;
export type PhotoRole = z.infer<typeof photoRoleSchema>;
export type SeatCapacity = z.infer<typeof seatCapacitySchema>;
export type SmokingArea = z.infer<typeof smokingAreaSchema>;
export type SpotCategory = z.infer<typeof categorySchema>;
export type SeatingType = z.infer<typeof seatingTypeSchema>;
export type DeskLevel = z.infer<typeof deskLevelSchema>;
export type RoofLevel = z.infer<typeof roofLevelSchema>;
export type SmokingLevel = z.infer<typeof smokingLevelSchema>;
export type CostTier = z.infer<typeof costTierSchema>;
export type AcLevel = z.infer<typeof acLevelSchema>;
export type WifiLevel = z.infer<typeof wifiLevelSchema>;
export type PowerLevel = z.infer<typeof powerLevelSchema>;
export type StayDuration = z.infer<typeof stayDurationSchema>;
export type Coordinates = z.infer<typeof coordinatesSchema>;
export type Dataset = z.infer<typeof datasetSchema>;

export function parseDataset(
  input: unknown,
  today = new Date().toISOString().slice(0, 10),
): Dataset {
  const data = datasetSchema.parse(input);
  if (data.spots.some((s) => s.verifiedAt > today))
    throw new Error('未来の確認日は公開できません');
  return data;
}

export function isFresh(spot: Spot, today: string): boolean {
  return today <= spot.validUntil;
}

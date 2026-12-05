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

export const categorySchema = z.enum(['park', 'public', 'cafe', 'other']);
export const costSchema = z.enum(['free', 'paid', 'unknown']);
export const seatScaleSchema = z.enum(['few', 'normal', 'many']);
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
export const crowdLevelSchema = z.enum(['quiet', 'normal', 'lively']);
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
  crowdLevel: crowdLevelSchema.optional(),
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

export const spotSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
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
    seatScale: seatScaleSchema.optional(),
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
  });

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
export type SeatScale = z.infer<typeof seatScaleSchema>;
export type SeatingType = z.infer<typeof seatingTypeSchema>;
export type DeskLevel = z.infer<typeof deskLevelSchema>;
export type RoofLevel = z.infer<typeof roofLevelSchema>;
export type SmokingLevel = z.infer<typeof smokingLevelSchema>;
export type CostTier = z.infer<typeof costTierSchema>;
export type AcLevel = z.infer<typeof acLevelSchema>;
export type WifiLevel = z.infer<typeof wifiLevelSchema>;
export type PowerLevel = z.infer<typeof powerLevelSchema>;
export type CrowdLevel = z.infer<typeof crowdLevelSchema>;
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

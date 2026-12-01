export const categories = {
  park: '公園・広場',
  public: '公共施設',
  cafe: 'カフェ',
  other: 'その他',
} as const;

export const costs = {
  free: '無料',
  paid: '有料',
  unknown: '料金未確認',
} as const;

export const seatScaleLabels = {
  few: '少なめ（～5人）',
  normal: '普通（6人から～15人）',
  many: '多め（15人～）',
} as const;

export const seatingTypeLabels = {
  bench: 'ベンチ',
  chair: '椅子',
  sofa: 'ソファ',
  bench_backrest: 'ベンチあり（背もたれあり）',
  bench_backless: 'ベンチあり（背もたれなし）',
  single_chair: '1人掛け椅子',
  counter: 'カウンター席',
  other: 'その他',
} as const;

export const deskLevelLabels = {
  yes: 'あり（PC・スマホ作業しやすい）',
  side_table: '小さなサイドテーブルのみあり',
  no: 'なし',
} as const;

export const roofLevelLabels = {
  indoor: '完全屋内（雨風・寒さをしのげる）',
  roofed: '屋根あり・半屋外（雨は防げるが外気あり）',
  outdoor: '完全屋外（屋根なし）',
} as const;

export const smokingLevelLabels = {
  allowed: '喫煙可',
  no_smoking_nearby: '禁煙（近くに喫煙所あり）',
  no_smoking: '禁煙（近くに喫煙所なし）',
} as const;

export const costTierLabels = {
  free: '完全無料',
  conditional_free: '条件付き無料（施設利用者向けなど）',
  paid: '有料',
} as const;

export const acLevelLabels = {
  strong: 'しっかり効いている',
  weak: '弱め',
  none: 'なし',
} as const;

export const wifiLevelLabels = {
  yes: 'あり（施設・市営Wi-Fi等）',
  no: 'なし',
} as const;

export const powerLevelLabels = {
  outlet: '無料コンセントあり',
  usb: '無料USBポートあり',
  both: 'コンセント、USB両方あり',
  paid_nearby: '有料充電スポットが近くにある',
  none: 'なし',
} as const;

export const crowdLevelLabels = {
  quiet: '静かめ',
  normal: '普通',
  lively: 'にぎやか',
} as const;

export const stayDurationLabels = {
  short_15m: '15分くらい',
  medium_1h: '30分～1時間',
  long: '1時間以上余裕',
} as const;

// 地域検索用の概略中心。施設の入口や休憩席の位置を意味しない。
export const areas = [
  { id: 'sakae', name: '栄', lat: 35.1709, lon: 136.9084 },
  { id: 'hisaya', name: '久屋大通', lat: 35.1746, lon: 136.9083 },
  { id: 'yaba', name: '矢場町', lat: 35.1638, lon: 136.9082 },
] as const;

export const defaultFilters = {
  query: '',
  category: 'all',
  radius: 3000,
  freeOnly: false,
  smokingSpace: false,
  indoor: false,
  toilet: false,
  power: false,
  desk: false,
  seatingType: 'all',
  vendingMachine: false,
  seatingTypes: [],
  deskLevels: [],
  roofLevels: [],
  smokingLevels: [],
  costTiers: [],
  acLevels: [],
  wifiLevels: [],
  powerLevels: [],
  seatScales: [],
  crowdLevels: [],
  stayDurations: [],
} as const;

// LINE公式アカウント友だち追加URL（未設定時は空文字。設定すると外部リンクとして遷移）
export const LINE_OFFICIAL_URL = '';

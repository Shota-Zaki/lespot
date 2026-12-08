import { seatCapacityLabels } from './config';
import type {
  AcLevel,
  Coordinates,
  CostTier,
  DeskLevel,
  PowerLevel,
  RoofLevel,
  SeatCapacity,
  SeatingType,
  SmokingArea,
  SmokingLevel,
  Spot,
  StayDuration,
  WifiLevel,
} from './validation';

export interface Filters {
  query: string;
  category: Spot['category'] | 'all';
  radius: number;
  freeOnly?: boolean;
  smokingSpace?: boolean;
  indoor: boolean;
  toilet: boolean;
  power: boolean;
  desk: boolean;
  seatingType: 'all' | SeatingType;
  vendingMachine: boolean;
  seatingTypes?: readonly SeatingType[];
  deskLevels?: readonly DeskLevel[];
  roofLevels?: readonly RoofLevel[];
  smokingLevels?: readonly SmokingLevel[];
  costTiers?: readonly Exclude<CostTier, 'unknown'>[];
  acLevels?: readonly AcLevel[];
  wifiLevels?: readonly WifiLevel[];
  powerLevels?: readonly PowerLevel[];
  seatCapacities?: readonly SeatCapacity[];
  smokingAreas?: readonly SmokingArea[];
  stayDurations?: readonly StayDuration[];
}

export type SearchResult = {
  spot: Spot;
  /** 検索の起点（エリア中心・地図中心・現在地）からの直線距離。並び順に使う */
  distance: number;
  /** 現在地からの直線距離。位置情報が許可されているときだけ入る */
  fromUser?: number;
};

/**
 * 設備の文から読むトイレ・机・自販機の語（下の readItemText で読む）。屋根と電源は resolveRoofLevel・resolvePowerState で決める。
 * 机は「サイドテーブル」「小テーブル」を先に書く（一致した語の全体を取るため）。
 * 同じ語は、設備の名前だけの行の部品にもある：トイレ・お手洗い・化粧室・自販機・自動販売機は OTHER_ITEM、
 * サイドテーブル・小テーブル・机・テーブル・デスクは SEAT_ITEM。語を足すときは両方に足す（足さないと、その語の行は読めない行になる）
 */
const ITEM_TERMS = {
  toilet: /トイレ|お手洗い|化粧室/,
  desk: /サイドテーブル|小テーブル|机|テーブル|デスク/,
  vendingMachine: /自販機|自動販売機/,
} as const;
type TextItem = keyof typeof ITEM_TERMS;
const TEXT_ITEMS = Object.keys(ITEM_TERMS) as TextItem[];

type AmenityKey = TextItem | 'indoor' | 'power';

/**
 * 設備の文（屋根・電源）の読み方。
 * 設備の文1件は、区切りで分けた節のすべてが下の「決まった形」（ROOF_FORMS・POWER_FORMS）に
 * 全体一致するときだけ根拠にする。1つの文の中では、一覧に無い書き方は「あり」にも「なし」にもならない。
 * どの文も、次の3つのどれかでなければならない：屋根の決まった形の文、電源の決まった形の文、
 * 中立の文（屋根・電源の語を含まない、設備の項目だけの文。NEUTRAL_FORMS。「ベンチ3台」「トイレあり」「背もたれなし」）。
 * どれでもない文（「故障中」「屋内は有料」「館内工事中」「電源あり ※故障中」、料金・時間・場所のメモ）は、
 * どの設備への注記か分からないので、1つでもあればそのスポットの屋根・電源の両方を unclear（決められない）にし、「？」と出す。
 * 許すものを決めておく方式なので、知らない書き方は「あり」「なし」ではなく「？」になる。
 * トイレ・机・自販機も同じ考え方で読む（readItemText。中立の文の項目の語を読み、読めない文があれば不明）。
 */
type Form<R extends string> = readonly [form: RegExp, reading: R];

/** 節の区切り（そろえた後）。かっこは区切りにしない（かっこを含む節は決まった形に合わない） */
const CLAUSE_SEPARATORS = /[、。・,;/|\s]+/;
/** 見えない文字（ソフトハイフン・ゼロ幅・方向制御・BOM）。コード番号の範囲で書く（ソースに見えない文字を置かない） */
const INVISIBLE = new RegExp(
  `[${[
    [0xad],
    [0x200b, 0x200f],
    [0x202a, 0x202e],
    [0x2060, 0x2064],
    [0x2066, 0x2069],
    [0xfeff],
  ]
    .map((range) => range.map((code) => String.fromCharCode(code)).join('-'))
    .join('')}]`,
  'g',
);

/** NFKC・小文字にそろえ、見えない文字とコロンの前後の空白を取り除く */
function normalizeFacility(item: string): string {
  return item
    .normalize('NFKC')
    .toLocaleLowerCase('ja')
    .replace(INVISIBLE, '')
    .replace(/\s*:\s*/g, ':')
    .trim();
}

/** 決まった形の部品 */
const HAS = String.raw`(?:あり|有り|有|あります|ある)`;
const NONE = String.raw`(?:(?:なし|無し|ナシ|ない|無い)(?:です)?|ありません)`;
const CROSS = String.raw`[×✕✖✗]`;
/** 屋根のある場所にも無い場所にも使う名詞 */
const OPEN_PLACE = String.raw`(?:ベンチ|椅子|イス|席|座席|テーブル席|休憩スペース|広場|通路)`;
/** 上に加えて、それ自体に屋根がある場所の名詞（「屋根なしの東屋」は読まない） */
const PLACE = String.raw`(?:${OPEN_PLACE}|休憩所|休憩コーナー|待合室|東屋|ロビー|ラウンジ)`;
const INDOOR_WORD = String.raw`(?:屋内|室内|館内|地下街)`;

type RoofReading = 'roofed' | 'indoor' | 'noRoof' | 'notIndoor';

/** 屋根の語。「屋外」だけの節は「屋内ではない」と読む（屋根なしとは言っていない）。「地下」だけは語にしない */
const ROOF_TERMS =
  /完全屋外|半屋外|屋外|屋根|テラス席|テラス|ひさし|高架下|屋内|室内|館内|地下街|東屋|あずまや/;
/** 屋根の決まった形（節全体が一致するときだけ根拠にする） */
const ROOF_FORMS: readonly Form<RoofReading>[] = [
  // 屋根なし・屋根はありません・屋根:なし・屋根なしです・屋根×
  [
    new RegExp(String.raw`^屋根(?:は|が|も)?:?(?:${NONE}|不可|${CROSS}|ng)$`),
    'noRoof',
  ],
  // 屋根なしベンチ・完全屋外
  [
    new RegExp(String.raw`^屋根(?:なし|無し|のない)の?${OPEN_PLACE}$`),
    'noRoof',
  ],
  [new RegExp(String.raw`^完全屋外(?:の?${OPEN_PLACE})?$`), 'noRoof'],
  // 屋根・屋根あり・屋根:あり・屋根があります・屋根付き
  [
    new RegExp(
      String.raw`^屋根(?:(?:は|が|も)?:?${HAS}|付き|つき|付|完備|設置済み)?$`,
    ),
    'roofed',
  ],
  // 屋根付きベンチ・屋根のある休憩スペース
  [
    new RegExp(
      String.raw`^屋根(?:付き|つき|付|あり|のある)の?${PLACE}${HAS}?$`,
    ),
    'roofed',
  ],
  // 半屋外・高架下のベンチ・テラス席・ひさしあり
  [
    new RegExp(
      String.raw`^(?:半屋外|高架下|テラス|ひさし)(?:の?${PLACE})?${HAS}?$`,
    ),
    'roofed',
  ],
  // 東屋・東屋あり・東屋のベンチ（「東屋なし」「近くに東屋」は読まない）
  [
    new RegExp(String.raw`^(?:東屋|あずまや)(?:の?${OPEN_PLACE})?${HAS}?$`),
    'roofed',
  ],
  // 屋内・完全屋内・館内の休憩スペース・地下街のベンチ
  [
    new RegExp(String.raw`^(?:完全)?${INDOOR_WORD}(?:の?${PLACE})?${HAS}?$`),
    'indoor',
  ],
  // 屋内ではない・屋外・屋外のベンチ
  [
    new RegExp(String.raw`^${INDOOR_WORD}(?:では|じゃ)(?:ない|ありません)$`),
    'notIndoor',
  ],
  [new RegExp(String.raw`^屋外(?:の?${PLACE})?$`), 'notIndoor'],
];

/**
 * outlet・usb・other は「ある」、paid は「有料充電が近くにある」、charged は「その電源そのものが有料」、denied は「無い」。
 * ignored は「有料充電なし」（電源が無いとは言っていない）。
 * noUsb は「USB が無い」（コンセントなど、ほかの電源が無いとは言っていない）。
 * usbCharged は「USB が有料」（charged と同じ扱い。noUsb とは矛盾する）
 */
type PowerReading =
  | 'outlet'
  | 'usb'
  | 'other'
  | 'paid'
  | 'charged'
  | 'denied'
  | 'ignored'
  | 'noUsb'
  | 'usbCharged';

const POWER_TERMS =
  /有料充電|コンセント|usb|電源|充電|chargespot|チャージスポット/;
/** 語の前に付いてよい場所（各席にコンセントあり） */
const POWER_WHERE = String.raw`(?:(?:各席|全席|カウンター席)に?)?`;
const POWER_UNIT = String.raw`(?:ポート|席|[1-9][0-9]*口)?`;
/** 語の後ろに付いてよい肯定の語尾（無くてもよい） */
const POWER_CAN = String.raw`(?:(?:は|が|も)?:?の?(?:利用|使用)?(?:${HAS}|付き|つき|完備|設置済み|可|可能|ok|できます|できる|使えます|使える|無料|[○◎◯]))?`;
const PAID_WORD = String.raw`(?:有料充電|chargespot|チャージスポット)`;
/** 語の後ろに付く打ち消し（電源なし・コンセント使用不可・充電できません・USBポートなし） */
const POWER_DENIAL = String.raw`(?:ポート)?(?:は|が|も)?:?の?(?:使用|利用)?は?(?:${NONE}|不可|禁止|${CROSS}|ng|できません|できない|出来ません|出来ない|使えません|使えない)`;
/**
 * 電源の決まった形（節全体が一致するときだけ根拠にする）。
 * 「有料」を含む節は、有料充電の形だけを読む。「充電スポット」は、有料と書いてあるときだけ読む（貸出式の有料充電を指すことが多い）。
 */
const POWER_FORMS: readonly Form<PowerReading>[] = [
  // コンセント・コンセントあり・コンセント:あり・各席にコンセントあり・コンセント2口・コンセント付き席
  [
    new RegExp(String.raw`^${POWER_WHERE}コンセント${POWER_UNIT}${POWER_CAN}$`),
    'outlet',
  ],
  [new RegExp(String.raw`^コンセント(?:付き|つき)の?席${HAS}?$`), 'outlet'],
  // USB・USBポート・USB充電ポートあり
  [
    new RegExp(
      String.raw`^${POWER_WHERE}usb(?:充電)?${POWER_UNIT}${POWER_CAN}$`,
    ),
    'usb',
  ],
  // 電源・電源あり・充電可・充電できます・電源無料・電源○
  [
    new RegExp(
      String.raw`^${POWER_WHERE}(?:電源|充電)${POWER_UNIT}${POWER_CAN}$`,
    ),
    'other',
  ],
  [new RegExp(String.raw`^電源(?:付き|つき)の?席${HAS}?$`), 'other'],
  // スマホ充電可・携帯の充電できます（肯定の語尾があるときだけ読む。「スマホ充電」「スマホ充電器」は読まない）
  [
    new RegExp(
      String.raw`^(?:スマホ|スマートフォン|携帯)の?充電(?:あり|可|可能|ok|できます|できる)$`,
    ),
    'other',
  ],
  // 電源なし・電源はありません・電源:なし・コンセント使用不可・充電できません・コンセントは使えません
  [new RegExp(String.raw`^(?:コンセント|電源|充電)${POWER_DENIAL}$`), 'denied'],
  // USBなし・USBポートなし・USBは使えません（USB が無いだけで、電源が無いとは読まない）
  [new RegExp(String.raw`^usb${POWER_DENIAL}$`), 'noUsb'],
  // 有料充電スポット・ChargeSPOT・チャージスポット設置
  [
    new RegExp(
      String.raw`^${PAID_WORD}(?:スポット|器|スタンド)?(?:${HAS}|設置|設置済み)?$`,
    ),
    'paid',
  ],
  // 有料の充電器あり・充電スポット有料
  [new RegExp(String.raw`^有料の?充電(?:器|スポット)${HAS}?$`), 'paid'],
  [/^充電(?:器|スポット)(?:は|が|も)?有料$/, 'paid'],
  // コンセント有料・充電は有料・有料のコンセントあり（その電源そのものが有料）
  [new RegExp(String.raw`^有料の?(?:コンセント|電源)${HAS}?$`), 'charged'],
  [/^(?:コンセント|電源|充電)(?:は|が|も)?有料$/, 'charged'],
  [/^usb(?:は|が|も)?有料$/, 'usbCharged'],
  // 有料充電なし
  [
    new RegExp(String.raw`^${PAID_WORD}(?:スポット)?(?:は|が|も)?${NONE}$`),
    'ignored',
  ],
];

type FacilityReading = RoofReading | PowerReading;
const ALL_FORMS: readonly Form<FacilityReading>[] = [
  ...ROOF_FORMS,
  ...POWER_FORMS,
];
/** 打ち消しの読み方。語だけの節（「屋根」）の後ろにこれが続く文は、語だけの節を読まない（「屋根・電源なし」） */
const DENIALS: ReadonlySet<FacilityReading> = new Set([
  'noRoof',
  'notIndoor',
  'denied',
  'ignored',
  'noUsb',
]);

/**
 * 中立の文（屋根・電源の語を含まない、設備の項目だけの文）の部品。
 * 設備の名詞・数・あり／なしだけを許す。時間・曜日・料金だけの語・場所（階・入口）・状態（故障・工事・閉鎖）・
 * 限定（のみ・一部・専用・会員用）は入れない（入れると、屋根・電源への注記を中立と読んでしまう）。
 */
const MATERIAL = String.raw`(?:木製|金属製|石製|鉄製|竹製|樹脂製|プラスチック製|コンクリート製)`;
/**
 * 座るもの・机。電源の利用条件が書かれやすいので、語尾は「あり」「なし」と数だけ（「可」「不可」「×」は許さない）。
 * 机の語（サイドテーブル・小テーブル・机・テーブル・デスク）は ITEM_TERMS.desk と対応する
 */
const SEAT_ITEM = String.raw`(?:ベンチ|椅子|イス|いす|チェア|ソファー?|スツール|カウンター|サイドテーブル|小テーブル|テーブル|机|デスク|背もたれ|ひじ掛け|肘掛け)`;
/** トイレ・お手洗い・化粧室・自販機・自動販売機は ITEM_TERMS.toilet・vendingMachine と対応する */
const OTHER_ITEM = String.raw`(?:トイレ|お手洗い|化粧室|おむつ替え|授乳室|自販機|自動販売機|wi-?fi|無線lan|空調|冷暖房|エアコン|冷房|暖房|喫煙所|喫煙スペース|喫煙ルーム|灰皿|水飲み場|水道|手洗い場|ゴミ箱|ごみ箱|時計|照明|街灯|段差|スロープ|エレベーター|エスカレーター|手すり|駐輪場|駐車場|売店)`;
/** 「〇〇用」は決めた語だけ（利用できる人・時間を限る「会員用」「宿泊者用」「夜間用」は入れない） */
const FOR_USE = String.raw`(?:テスト|車椅子|車いす|ベビーカー|子供|子ども|こども|幼児)用`;
const NEUTRAL_MODIFIER = String.raw`(?:(?:${FOR_USE}|親子|${MATERIAL}|[0-9]+人掛け|背もたれ(?:付き|つき|あり|なし)|多目的|多機能|車いす対応|車椅子対応|バリアフリー)の?)`;
const NEUTRAL_COUNT = String.raw`(?:約?[0-9]+(?:台|脚|基|席|個|卓|人掛け|か所|ヶ所|カ所|箇所))?`;
const YES_NO = String.raw`(?:${HAS}|${NONE})?`;
const INSTALLED = String.raw`(?:${HAS}|${NONE}|付き|つき|完備|設置済み|設置)?`;
/** トイレ・机・自販機の語（ITEM_TERMS と同じ） */
const ITEM_WORD = String.raw`(?:${Object.values(ITEM_TERMS)
  .map((term) => term.source)
  .join('|')})`;
/** 設備の項目の形（節全体が一致するときだけ中立） */
const NEUTRAL_FORMS: readonly RegExp[] = [
  // トイレ:あり・トイレはなし・机はありません・自販機があります（屋根の決まった形「屋根:なし」「屋根はありません」と同じ
  // 「は・が・も」とコロン。トイレ・机・自販機の語だけ。「×」「不可」や空白入りは読まない）
  new RegExp(String.raw`^${ITEM_WORD}(?:は|が|も)?:?(?:${HAS}|${NONE})$`),
  // ベンチ・ベンチ3台・木製ベンチ・テスト用ベンチ・背もたれなし・テーブルあり
  new RegExp(
    String.raw`^${NEUTRAL_MODIFIER}{0,3}${SEAT_ITEM}${NEUTRAL_COUNT}${YES_NO}$`,
  ),
  // トイレあり・Wi-Fiなし・段差なし・多目的トイレ・冷暖房完備・駐輪場
  new RegExp(
    String.raw`^${NEUTRAL_MODIFIER}{0,3}${OTHER_ITEM}${NEUTRAL_COUNT}${INSTALLED}$`,
  ),
  // 有料駐車場あり・公衆トイレ（「有料」「無料」は駐車場・駐輪場・トイレの前だけ）
  new RegExp(
    String.raw`^(?:有料|無料|公衆)の?(?:駐車場|駐輪場|トイレ)${NEUTRAL_COUNT}${INSTALLED}$`,
  ),
  // フリーWi-Fi・無料Wi-Fi
  new RegExp(
    String.raw`^(?:フリー|無料|公衆)の?(?:wi-?fi|無線lan)${INSTALLED}$`,
  ),
  // カウンター席・テーブル席・座席あり・席なし（修飾は付けない。「会員専用席」「一部席のみ」「席不可」は合わない）
  new RegExp(
    String.raw`^(?:カウンター|テーブル|ソファー?|ベンチ)?(?:席|座席)${NEUTRAL_COUNT}${YES_NO}$`,
  ),
  // 禁煙・金属製・2席・3人掛け
  new RegExp(
    String.raw`^(?:全面禁煙|禁煙|分煙|喫煙可|${MATERIAL}|約?[0-9]+席|[0-9]+人掛け)$`,
  ),
];
/**
 * 行の末尾のかっこの中に書いてよい形（設備そのものの説明と、記録・未確認の断り書きだけ）。
 * 料金・時間・利用できる人・状態（「有料」「平日のみ」「宿泊者専用」「故障中」）は入れない。
 */
const PAREN_FORMS: readonly RegExp[] = [
  // OSM上の記録・地図上の記録・交通局の設置案内あり
  /^(?:osm|openstreetmap|地図)上の記録$/,
  /^交通局の設置案内あり$/,
  // 現物未確認・空席は未確認・現況（「現況・空席は未確認」の前半）
  /^(?:現物|現況|現在の状態|空席)(?:は?未確認)?$/,
  // 背もたれあり・ひじ掛けなし・木製・3人掛け・2席
  new RegExp(String.raw`^(?:背もたれ|ひじ掛け|肘掛け)(?:${HAS}|${NONE})$`),
  new RegExp(String.raw`^(?:${MATERIAL}|約?[0-9]+(?:席|台|脚|基|人掛け))$`),
];
const NEUTRAL_PREFIX = /^osm上のタグ:/;
/** 行の末尾のかっこ1組（前に本文があり、行の最後で閉じる） */
const TRAILING_PARENS = /^([^()]+)\(([^()]*)\)$/;

function everyClause(text: string, forms: readonly RegExp[]): boolean {
  const clauses = text.split(CLAUSE_SEPARATORS).filter(Boolean);
  return (
    clauses.length > 0 &&
    clauses.every((clause) => forms.some((form) => form.test(clause)))
  );
}

/**
 * 中立の文：屋根・電源の語を含まず、節のすべてが設備の項目の形に合う（「ベンチ3台」「トイレあり・自販機」）。
 * 行の先頭の「OSM上のタグ：」は取り除く。行の末尾のかっこは、中身も決まった形に合うときだけ許す（「ベンチ（背もたれあり）」）。
 */
function isNeutral(item: string): boolean {
  if (ROOF_TERMS.test(item) || POWER_TERMS.test(item)) return false;
  const body = item.replace(NEUTRAL_PREFIX, '');
  const parens = TRAILING_PARENS.exec(body);
  if (!parens) return everyClause(body, NEUTRAL_FORMS);
  const [, before = '', inside = ''] = parens;
  return everyClause(inside, PAREN_FORMS) && everyClause(before, NEUTRAL_FORMS);
}

/** 文の全体が「語＋空白＋あり・なし」の2つだけのとき、空白を取り除く（「屋根 あり」「電源 なし」） */
const SPACED_ENDING = new RegExp(
  String.raw`^(屋根|コンセント|usb|電源|充電) +(${HAS}|${NONE})$`,
);

/**
 * 設備の文から、terms（屋根または電源の語）を含む節ごとに読み方を1つ集める。
 * 文は、区切りで分けた節のすべてが決まった形（屋根・電源のどちらでもよい）に合うときだけ読む。
 * 読めない文は、中立の文（設備の項目だけ）でない限り unclear を足す。屋根・電源のどちらの語を含むか、
 * 語を含まないかは区別しない（「電源あり Wi-Fiなし」「屋内は有料」「館内工事中」「故障中」「2階」は、屋根・電源の両方を決められなくする）。
 * 空の文は数えない。
 */
function readFacilities<R extends FacilityReading>(
  spot: Spot,
  terms: RegExp,
  forms: readonly Form<R>[],
): ReadonlySet<R | 'unclear'> {
  const found = new Set<R | 'unclear'>();
  for (const raw of spot.facilities) {
    const item = normalizeFacility(raw).replace(SPACED_ENDING, '$1$2');
    if (item === '') continue;
    const clauses = item.split(CLAUSE_SEPARATORS).filter(Boolean);
    const readings = clauses.map(
      (clause) => ALL_FORMS.find(([form]) => form.test(clause))?.[1],
    );
    const readable =
      clauses.length > 0 && readings.every((reading) => reading !== undefined);
    if (!readable) {
      if (!isNeutral(item)) found.add('unclear');
      continue;
    }
    clauses.forEach((clause, at) => {
      const term = terms.exec(clause);
      if (!term) return;
      const bareBeforeDenial =
        term[0] === clause &&
        readings.slice(at + 1).some((later) => later && DENIALS.has(later));
      const reading = bareBeforeDenial
        ? undefined
        : forms.find(([form]) => form.test(clause))?.[1];
      found.add(reading ?? 'unclear');
    });
  }
  return found;
}

/** 設備の文から読んだ屋根の根拠（unclear は、決まった形に合わない文があった） */
function readRoofText(spot: Spot) {
  return readFacilities(spot, ROOF_TERMS, ROOF_FORMS);
}

/**
 * 屋根の区分をスポットごとに1つ決める（バッジ・ワンタップ・検索条件・設備タグが同じ値を使う）。
 * null は不明。肯定の根拠と打ち消しの根拠が両方あれば不明、決められない文があっても不明にする。
 * amenities.roofLevel は、設備の文とはっきり矛盾しなければその値（決められない文だけでは変えない）。
 * amenities.indoor が false なだけでは「屋根なし」にしない（管理画面はチェックなしを false で保存する）。
 */
function resolveRoofLevel(spot: Spot): RoofLevel | null {
  const text = readRoofText(spot);
  const explicit = spot.amenities?.roofLevel;
  if (explicit) {
    const contradicted =
      explicit === 'outdoor'
        ? text.has('roofed') || text.has('indoor')
        : text.has('noRoof') ||
          (explicit === 'indoor' && text.has('notIndoor'));
    return contradicted ? null : explicit;
  }
  const affirmed =
    text.has('roofed') || text.has('indoor') || spot.amenities?.indoor === true;
  const denied = text.has('noRoof') || text.has('notIndoor');
  if (text.has('unclear') || (affirmed && denied)) return null;
  if (text.has('noRoof')) return 'outdoor';
  if (text.has('roofed')) return 'roofed';
  return affirmed ? 'indoor' : null;
}

/** 電源の区分。available＝あり、paid_nearby＝有料充電が近くにある、none＝なし、null＝不明 */
type PowerState = 'available' | 'paid_nearby' | 'none' | null;

/** 設備の文から読んだ電源の根拠（unclear は、決まった形に合わない文があった） */
function readPowerText(spot: Spot) {
  return readFacilities(spot, POWER_TERMS, POWER_FORMS);
}

function explicitPowerLevels(spot: Spot): readonly PowerLevel[] | null {
  const a = spot.amenities;
  if (a?.powerLevels && a.powerLevels.length > 0) return a.powerLevels;
  return a?.powerLevel ? [a.powerLevel] : null;
}

/**
 * 電源の区分をスポットごとに1つ決める（バッジ・ワンタップ・検索条件・設備タグが同じ値を使う）。
 * 肯定の根拠と打ち消しの根拠が両方あれば不明、決められない文があっても不明にする。
 * 種類の指定（powerLevels・powerLevel）は、設備の文とはっきり矛盾しなければその値（決められない文だけでは変えない）。
 * amenities.power が false なだけでは「なし」にしない（管理画面はチェックなしを false で保存する）。
 * 「USBなし」は USB が無いとだけ読む。USB があるという根拠（「USBあり」「USB有料」、種類の指定の usb・both）と矛盾すれば不明で、
 * ほかの根拠には影響しない（それだけなら不明のまま）。
 */
function resolvePowerState(spot: Spot): PowerState {
  const text = readPowerText(spot);
  const denied = text.has('denied');
  const noUsb = text.has('noUsb');
  const free = text.has('outlet') || text.has('usb') || text.has('other');
  const charged = text.has('charged') || text.has('usbCharged');
  const affirmed = free || text.has('paid') || charged;
  const levels = explicitPowerLevels(spot);
  if (levels) {
    if (levels.some((lv) => lv === 'outlet' || lv === 'usb' || lv === 'both'))
      return denied ||
        (noUsb && levels.some((lv) => lv === 'usb' || lv === 'both'))
        ? null
        : 'available';
    // 有料充電の指定は、「有料充電なし」の文とも矛盾する
    if (levels.includes('paid_nearby'))
      return denied || text.has('ignored') ? null : 'paid_nearby';
    return affirmed ? null : 'none';
  }
  if (
    text.has('unclear') ||
    (affirmed && denied) ||
    (noUsb && (text.has('usb') || text.has('usbCharged')))
  )
    return null;
  // 「コンセント有料」は有料充電として出す。無料と読める根拠（コンセントあり・power: true）もあれば不明
  if (charged)
    return free || spot.amenities?.power === true ? null : 'paid_nearby';
  if (spot.amenities?.power === true) return denied ? null : 'available';
  if (denied) return 'none';
  // コンセント・USB が書いてあれば、有料充電の記載があっても「あり」（種類の指定と同じ順）
  if (text.has('outlet') || text.has('usb')) return 'available';
  if (text.has('paid')) return 'paid_nearby';
  return text.has('other') ? 'available' : null;
}

/**
 * トイレ・机・自販機の文の根拠。yes＝ある、no＝無い、side＝サイドテーブル・小テーブルがある、
 * noSide＝サイドテーブル・小テーブルが無い（机が無いとは言っていない）、
 * remark＝その項目の語を含む行が決まった形に合わない・読み方が決まらない（注記付き。指定値の「あり」も不明にする）、
 * unclear＝どの項目の語も含まない読めない行がある（指定値は変えない）
 */
type ItemReading = 'yes' | 'no' | 'side' | 'noSide' | 'remark' | 'unclear';
/** 節の語尾が打ち消し（トイレなし・机はありません） */
const ENDS_WITH_NONE = new RegExp(String.raw`${NONE}$`);
/** 節の語尾が肯定と明記されている（トイレあり・冷暖房完備・自販機設置） */
const ENDS_WITH_HAS = new RegExp(
  String.raw`(?:${HAS}|付き|つき|完備|設置済み|設置)$`,
);
const SIDE_TABLE = /サイドテーブル|小テーブル/;

/**
 * 設備の文から、トイレ・机・自販機の根拠を集める（屋根・電源と同じ考え方）。
 * - 項目の語を含む文は、文の全体が中立の文（isNeutral）のときだけ根拠にする。合わなければその項目は remark
 *   （「トイレ（故障中）」「トイレなし・現在工事中」「屋根あり・トイレあり」「トイレは2階」）。
 * - 根拠にできる文では、語を含む節ごとに、語尾が打ち消しなら「無い」、それ以外は「ある」と読む。
 *   語尾に肯定（あり・完備・設置など）が明記されていない節の後ろに打ち消しの節が続く文
 *   （「トイレ・自販機なし」「多目的トイレ・自販機なし」「トイレ3か所・自販機なし」）は、その節の項目を remark にする
 *   （打ち消しが前の節にもかかるかもしれないため）。
 * - どの項目の語も含まず、屋根・電源の決まった形でも中立の文でもない文（「故障中」「2階」「ロッカー」）が1つでもあれば、
 *   どの設備への注記か分からないので3項目とも unclear（屋根・電源を「？」にする文と同じ）。
 */
function readItemText(spot: Spot): Record<TextItem, Set<ItemReading>> {
  const found: Record<TextItem, Set<ItemReading>> = {
    toilet: new Set(),
    desk: new Set(),
    vendingMachine: new Set(),
  };
  for (const raw of spot.facilities) {
    const item = normalizeFacility(raw).replace(SPACED_ENDING, '$1$2');
    if (item === '') continue;
    const named = TEXT_ITEMS.filter((key) => ITEM_TERMS[key].test(item));
    if (named.length === 0) {
      const clauses = item.split(CLAUSE_SEPARATORS).filter(Boolean);
      const readable =
        clauses.length > 0 &&
        clauses.every((clause) =>
          ALL_FORMS.some(([form]) => form.test(clause)),
        );
      if (!readable && !isNeutral(item))
        TEXT_ITEMS.forEach((key) => found[key].add('unclear'));
      continue;
    }
    if (!isNeutral(item)) {
      named.forEach((key) => found[key].add('remark'));
      continue;
    }
    // 中立の文なので、先頭の「OSM上のタグ：」と末尾のかっこ（設備の説明・未確認の断り書きだけ）は読まなくてよい
    const body = item.replace(NEUTRAL_PREFIX, '');
    const text = TRAILING_PARENS.exec(body)?.[1] ?? body;
    const clauses = text.split(CLAUSE_SEPARATORS).filter(Boolean);
    clauses.forEach((clause, at) => {
      const denied = ENDS_WITH_NONE.test(clause);
      for (const key of named) {
        const term = ITEM_TERMS[key].exec(clause);
        if (!term) continue;
        if (
          !denied &&
          !ENDS_WITH_HAS.test(clause) &&
          clauses.slice(at + 1).some((later) => ENDS_WITH_NONE.test(later))
        ) {
          found[key].add('remark');
          continue;
        }
        const side = key === 'desk' && SIDE_TABLE.test(clause);
        if (side) found[key].add(denied ? 'noSide' : 'side');
        else found[key].add(denied ? 'no' : 'yes');
      }
    });
  }
  return found;
}

/**
 * トイレ・自販機の区分をスポットごとに1つ決める（ワンタップ・設備タグが同じ値を使う）。true＝あり、false＝なし、null＝不明。
 * amenities の true／false は、設備の文とはっきり矛盾しなければその値（どの項目の語も含まない読めない文だけでは変えない）。
 * true でも、その項目の語を含む行が形に合わない（「トイレ（故障中）」など。remark）ときは不明にする（故障・注記付きを利用可としない）。
 * false（管理画面の「なし」）は「なし」の根拠にする。
 */
function resolveItemState(
  spot: Spot,
  key: 'toilet' | 'vendingMachine',
): boolean | null {
  const text = readItemText(spot)[key];
  const explicit = spot.amenities?.[key];
  if (explicit === true)
    return text.has('no') || text.has('remark') ? null : true;
  if (explicit === false) return text.has('yes') ? null : false;
  if (
    text.has('unclear') ||
    text.has('remark') ||
    (text.has('yes') && text.has('no'))
  )
    return null;
  if (text.has('yes')) return true;
  return text.has('no') ? false : null;
}

/**
 * 机の区分をスポットごとに1つ決める（ワンタップ「机あり」・検索条件「机の有無」・設備タグが同じ値を使う）。null は不明。
 * 指定値は deskLevel を desk より先に見て、設備の文や desk とはっきり矛盾しなければその値。
 * 指定値が yes・side_table でも、机の語を含む行が形に合わない（「机（故障中）」など。remark）ときは不明にする。
 * 文だけのときは、机ありとサイドテーブルの両方があれば机あり（yes）を先にする。
 * 「サイドテーブルなし」はサイドテーブルが無いとだけ読み、サイドテーブルがあるという根拠とだけ矛盾する。
 */
function resolveDeskLevel(spot: Spot): DeskLevel | null {
  const text = readItemText(spot).desk;
  const a = spot.amenities;
  const explicit =
    a?.deskLevel ??
    (a?.desk === true ? 'yes' : a?.desk === false ? 'no' : undefined);
  if (explicit) {
    const affirmed = a?.desk === true || text.has('yes') || text.has('side');
    const denied = a?.desk === false || text.has('no');
    const contradicted =
      explicit === 'no'
        ? affirmed
        : denied ||
          text.has('remark') ||
          (explicit === 'side_table' && text.has('noSide'));
    return contradicted ? null : explicit;
  }
  const affirmed = text.has('yes') || text.has('side');
  if (
    text.has('unclear') ||
    text.has('remark') ||
    (affirmed && text.has('no')) ||
    (text.has('side') && text.has('noSide'))
  )
    return null;
  if (text.has('yes')) return 'yes';
  if (text.has('side')) return 'side_table';
  return text.has('no') ? 'no' : null;
}

const SEATING_PATTERNS: Record<SeatingType, RegExp> = {
  bench: /ベンチ/,
  chair: /椅子|イス|チェア/,
  sofa: /ソファ/,
  bench_backrest: /背もたれ.*ベンチ|ベンチ.*背もたれあり/,
  bench_backless: /背もたれなし.*ベンチ|ベンチ.*背もたれなし/,
  single_chair: /1人掛け|一人掛け|椅子|イス|チェア/,
  counter: /カウンター/,
  other: /ソファ|スツール|縁台|座れる|腰掛け/,
};

function spotFeatureText(spot: Spot): string {
  return [...spot.facilities, spot.conditions, spot.seatDetail ?? '']
    .join(' ')
    .normalize('NFKC');
}

export function hasAmenity(spot: Spot, key: AmenityKey): boolean {
  // 屋内は「屋内」「屋根あり」、充電は「あり」「有料充電が近くにある」のときだけ一致させる
  if (key === 'indoor') {
    const level = resolveRoofLevel(spot);
    return level === 'indoor' || level === 'roofed';
  }
  if (key === 'power') {
    const state = resolvePowerState(spot);
    return state === 'available' || state === 'paid_nearby';
  }
  // 机は「机あり」「サイドテーブル」、トイレ・自販機は「あり」のときだけ一致させる（不明・なしは一致しない）
  if (key === 'desk') {
    const level = resolveDeskLevel(spot);
    return level === 'yes' || level === 'side_table';
  }
  return resolveItemState(spot, key) === true;
}

export function hasFreeAccess(spot: Spot): boolean {
  if (spot.cost === 'unknown' || spot.cost === 'paid') return false;
  const tier = spot.amenities?.costTier;
  if (tier === 'paid' || tier === 'unknown') return false;
  if (tier === 'free' || tier === 'conditional_free') return true;
  return spot.cost === 'free';
}

export function hasSmokingSpace(spot: Spot): boolean {
  if (spot.category === 'smoking') return true;
  const level = spot.amenities?.smokingLevel;
  if (level === 'allowed' || level === 'no_smoking_nearby') return true;
  if (level === 'no_smoking') return false;
  const text = spotFeatureText(spot);
  if (/近くに喫煙所なし|喫煙所なし/.test(text)) return false;
  if (/喫煙可|喫煙所|喫煙スペース|喫煙ルーム|分煙/.test(text)) return true;
  return false;
}

export function hasSeatingType(spot: Spot, type: SeatingType): boolean {
  const explicitTypes = spot.amenities?.seatingTypes;
  if (explicitTypes && explicitTypes.length > 0) {
    if (explicitTypes.includes(type)) return true;
    // 'single_chair' ⇔ 'chair' の意味的互換
    if (type === 'single_chair' && explicitTypes.includes('chair')) return true;
    if (type === 'chair' && explicitTypes.includes('single_chair')) return true;
    // 'bench' は背もたれあり／なしのベンチも包含
    if (
      type === 'bench' &&
      (explicitTypes.includes('bench_backrest') ||
        explicitTypes.includes('bench_backless'))
    ) {
      return true;
    }
    // 'other' はソファ等も包含
    if (type === 'other' && explicitTypes.includes('sofa')) return true;
  }
  const pattern = SEATING_PATTERNS[type];
  return spot.facilities.some((item) => pattern.test(item));
}

/** 選んだ区分と、スポットの机の区分が同じときだけ一致する（不明はどの区分にも一致しない） */
export function matchesDeskLevel(spot: Spot, level: DeskLevel): boolean {
  return resolveDeskLevel(spot) === level;
}

/** 選んだ区分と、スポットの屋根の区分が同じときだけ一致する（不明はどの区分にも一致しない） */
export function matchesRoofLevel(spot: Spot, level: RoofLevel): boolean {
  return resolveRoofLevel(spot) === level;
}

export function matchesSmokingLevel(spot: Spot, level: SmokingLevel): boolean {
  const explicit = spot.amenities?.smokingLevel;
  if (explicit) return explicit === level;
  const text = spotFeatureText(spot);
  if (level === 'allowed') {
    return /喫煙可|喫煙可能/.test(text);
  }
  if (level === 'no_smoking_nearby') {
    return /近くに喫煙所あり|喫煙所あり|喫煙スペースあり/.test(text);
  }
  if (level === 'no_smoking') {
    if (/近くに喫煙所あり|喫煙所あり|喫煙可/.test(text)) return false;
    return /禁煙/.test(text);
  }
  return false;
}

export function matchesCostTier(
  spot: Spot,
  tier: Exclude<CostTier, 'unknown'>,
): boolean {
  if (spot.cost === 'unknown') return false;
  const explicit = spot.amenities?.costTier;
  if (explicit) {
    if (explicit === 'unknown') return false;
    return explicit === tier;
  }
  const cond = spot.conditions.normalize('NFKC');
  if (tier === 'paid') {
    return spot.cost === 'paid';
  }
  const isConditional =
    spot.cost === 'free' &&
    /施設利用者|購入者|店舗利用者|条件付き無料|ワンドリンク|入館者/.test(cond);
  if (tier === 'conditional_free') {
    return isConditional;
  }
  if (tier === 'free') {
    return spot.cost === 'free' && !isConditional;
  }
  return false;
}

export function matchesAcLevel(spot: Spot, level: AcLevel): boolean {
  const explicit = spot.amenities?.acLevel;
  if (explicit) return explicit === level;
  const facText = spot.facilities.join(' ').normalize('NFKC');
  if (level === 'strong') return /空調あり|冷暖房完備|しっかり効/.test(facText);
  if (level === 'weak') return /空調弱め|微風/.test(facText);
  if (level === 'none') return /空調なし/.test(facText);
  return false;
}

export function matchesWifiLevel(spot: Spot, level: WifiLevel): boolean {
  const explicit = spot.amenities?.wifiLevel;
  if (explicit) return explicit === level;
  const facText = spot.facilities.join(' ').normalize('NFKC');
  if (level === 'yes') {
    if (/Wi-?Fiなし/i.test(facText)) return false;
    return /Wi-?Fi|ワイファイ|無線LAN/i.test(facText);
  }
  if (level === 'no') {
    return /Wi-?Fiなし/i.test(facText);
  }
  return false;
}

export function matchesPowerLevel(spot: Spot, level: PowerLevel): boolean {
  const state = resolvePowerState(spot);
  // 「なし」は電源の区分が「なし」のときだけ。区分が「なし」「不明」のスポットは種類にも一致しない
  if (level === 'none') return state === 'none';
  if (state === null || state === 'none') return false;
  const explicitList = explicitPowerLevels(spot);
  if (explicitList) {
    if (explicitList.includes(level)) return true;
    if (
      (level === 'outlet' || level === 'usb') &&
      explicitList.includes('both')
    ) {
      return true;
    }
    return false;
  }
  const text = readPowerText(spot);
  if (level === 'both') return text.has('outlet') && text.has('usb');
  if (level === 'outlet') return text.has('outlet');
  if (level === 'usb') return text.has('usb');
  return text.has('paid') || text.has('charged') || text.has('usbCharged');
}

export function matchesSeatCapacity(
  spot: Spot,
  capacity: SeatCapacity,
): boolean {
  return spot.seatCapacity === capacity;
}

/** 喫煙所カテゴリで屋内／屋外が確認済みのものだけ一致させる（未確認は含めない） */
export function matchesSmokingArea(spot: Spot, area: SmokingArea): boolean {
  return spot.category === 'smoking' && spot.smokingArea === area;
}

export function matchesStayDuration(
  spot: Spot,
  duration: StayDuration,
): boolean {
  const a = spot.amenities;
  if (a?.stayDurations && a.stayDurations.length > 0) {
    return a.stayDurations.includes(duration);
  }
  if (a?.stayDuration) {
    return a.stayDuration === duration;
  }
  return false;
}

/**
 * 「指定なし」と個別選択肢の排他＆複数選択（OR）トグルヘルパー：
 * - 個別条件を選択すると「指定なし（空配列）」は自動的に解除され、その条件がONになる
 * - 既に選ばれている条件をもう一度押すとOFFになる（すべて外れたら空配列＝指定なしに戻る）
 */
export function toggleMultiFilterOption<T extends string>(
  current: readonly T[] | undefined,
  value: T,
): T[] {
  const list = current ?? [];
  if (list.includes(value)) {
    return list.filter((item) => item !== value);
  }
  return [...list, value];
}

export function matchesSpotQuery(spot: Spot, rawQuery: string): boolean {
  const normalizedQuery = rawQuery
    .trim()
    .normalize('NFKC')
    .toLocaleLowerCase('ja');
  if (!normalizedQuery) return true;
  const haystack = [
    spot.name,
    spot.address,
    spot.accessNote ?? '',
    ...spot.facilities,
  ]
    .join(' ')
    .normalize('NFKC')
    .toLocaleLowerCase('ja');
  return haystack.includes(normalizedQuery);
}

export function distanceMeters(a: Coordinates, b: Coordinates): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

export function searchSpots(
  spots: Spot[],
  origin: Coordinates,
  filters: Filters,
  _today?: string,
): SearchResult[] {
  void _today;
  const q = filters.query.trim().normalize('NFKC').toLocaleLowerCase('ja');
  const seatingTypes = filters.seatingTypes ?? [];
  const deskLevels = filters.deskLevels ?? [];
  const roofLevels = filters.roofLevels ?? [];
  const smokingLevels = filters.smokingLevels ?? [];
  const costTiers = filters.costTiers ?? [];
  const acLevels = filters.acLevels ?? [];
  const wifiLevels = filters.wifiLevels ?? [];
  const powerLevels = filters.powerLevels ?? [];
  const seatCapacities = filters.seatCapacities ?? [];
  const smokingAreas = filters.smokingAreas ?? [];
  const stayDurations = filters.stayDurations ?? [];

  return spots
    .map((spot) => ({ spot, distance: distanceMeters(origin, spot) }))
    .filter(({ spot: s, distance }) => {
      if (distance > filters.radius) return false;
      if (filters.category !== 'all' && s.category !== filters.category)
        return false;
      if (filters.freeOnly && !hasFreeAccess(s)) return false;
      if (filters.smokingSpace && !hasSmokingSpace(s)) return false;
      if (filters.indoor && !hasAmenity(s, 'indoor')) return false;
      if (filters.toilet && !hasAmenity(s, 'toilet')) return false;
      if (filters.power && !hasAmenity(s, 'power')) return false;
      if (filters.desk && !hasAmenity(s, 'desk')) return false;
      if (filters.vendingMachine && !hasAmenity(s, 'vendingMachine'))
        return false;
      if (
        filters.seatingType !== 'all' &&
        !hasSeatingType(s, filters.seatingType)
      ) {
        return false;
      }
      if (
        seatingTypes.length > 0 &&
        !seatingTypes.some((t) => hasSeatingType(s, t))
      ) {
        return false;
      }
      if (
        deskLevels.length > 0 &&
        !deskLevels.some((lv) => matchesDeskLevel(s, lv))
      ) {
        return false;
      }
      if (
        roofLevels.length > 0 &&
        !roofLevels.some((lv) => matchesRoofLevel(s, lv))
      ) {
        return false;
      }
      if (
        smokingLevels.length > 0 &&
        !smokingLevels.some((lv) => matchesSmokingLevel(s, lv))
      ) {
        return false;
      }
      if (
        costTiers.length > 0 &&
        !costTiers.some((tier) => matchesCostTier(s, tier))
      ) {
        return false;
      }
      if (
        acLevels.length > 0 &&
        !acLevels.some((lv) => matchesAcLevel(s, lv))
      ) {
        return false;
      }
      if (
        wifiLevels.length > 0 &&
        !wifiLevels.some((lv) => matchesWifiLevel(s, lv))
      ) {
        return false;
      }
      if (
        powerLevels.length > 0 &&
        !powerLevels.some((lv) => matchesPowerLevel(s, lv))
      ) {
        return false;
      }
      if (
        seatCapacities.length > 0 &&
        !seatCapacities.some((c) => matchesSeatCapacity(s, c))
      ) {
        return false;
      }
      if (
        smokingAreas.length > 0 &&
        !smokingAreas.some((a) => matchesSmokingArea(s, a))
      ) {
        return false;
      }
      if (
        stayDurations.length > 0 &&
        !stayDurations.some((dur) => matchesStayDuration(s, dur))
      ) {
        return false;
      }
      return matchesSpotQuery(s, q);
    })
    .sort(
      (a, b) =>
        a.distance - b.distance ||
        (a.spot.id < b.spot.id ? -1 : a.spot.id > b.spot.id ? 1 : 0),
    );
}

export function formatDistance(meters: number): string {
  if (meters < 10) return '10m未満';
  const rounded = Math.round(meters / 10) * 10;
  return rounded < 1000 ? `約${rounded}m` : `約${(meters / 1000).toFixed(1)}km`;
}

export function calcWalkingMinutes(distanceMeters: number): number {
  const safeMeters = Number.isFinite(distanceMeters)
    ? Math.max(0, distanceMeters)
    : 0;
  return Math.max(1, Math.ceil(safeMeters / WALKING_METERS_PER_MINUTE));
}

export function formatWalkingDistance(distanceMeters: number): string {
  const safeMeters = Number.isFinite(distanceMeters)
    ? Math.max(0, distanceMeters)
    : 0;
  const minutes = calcWalkingMinutes(safeMeters);
  if (safeMeters < 1000) {
    const metersInt = Math.max(1, Math.round(safeMeters));
    return `ここから${metersInt}m・徒歩約${minutes}分`;
  }
  const km = (safeMeters / 1000).toFixed(1);
  return `ここから${km}km・徒歩約${minutes}分`;
}

export function getSpotAmenityTags(spot: Spot): string[] {
  const tags: string[] = [];
  if (hasAmenity(spot, 'indoor')) tags.push('屋内');
  if (hasAmenity(spot, 'toilet')) tags.push('トイレ');
  if (hasAmenity(spot, 'power')) tags.push('充電');
  if (hasAmenity(spot, 'desk')) tags.push('机');
  if (hasSmokingSpace(spot)) tags.push('喫煙スペース');
  if (hasSeatingType(spot, 'bench')) tags.push('ベンチ');
  if (hasSeatingType(spot, 'chair')) tags.push('椅子');
  if (hasSeatingType(spot, 'sofa')) tags.push('ソファ');
  if (hasSeatingType(spot, 'counter')) tags.push('カウンター');
  if (hasAmenity(spot, 'vendingMachine')) tags.push('自販機');
  if (matchesWifiLevel(spot, 'yes')) tags.push('Wi-Fi');
  return tags;
}

/** 徒歩分数の計算に使う速度（m/分）。不動産表示の目安と同じ80m/分。直線距離なので実際の道のりより短めに出る */
export const WALKING_METERS_PER_MINUTE = 80;

/** 一覧カードで大きく出す短い徒歩表記（例：「約3分」） */
export function formatWalkingMinutesShort(meters: number): string {
  return `約${calcWalkingMinutes(meters)}分`;
}

export type KeyBadgeKind = 'roof' | 'seats' | 'power' | 'smoking' | 'cost';
/** good=助かる / caution=条件あり / neutral=なし・有料 / unknown=未確認 */
export type KeyBadgeTone = 'good' | 'caution' | 'neutral' | 'unknown';
export interface KeyBadge {
  kind: KeyBadgeKind;
  label: string;
  tone: KeyBadgeTone;
}

function roofBadge(spot: Spot): KeyBadge {
  const level = resolveRoofLevel(spot);
  if (level === 'indoor') return { kind: 'roof', label: '屋内', tone: 'good' };
  if (level === 'roofed')
    return { kind: 'roof', label: '屋根あり', tone: 'good' };
  if (level === 'outdoor')
    return { kind: 'roof', label: '屋根なし', tone: 'neutral' };
  return { kind: 'roof', label: '屋根？', tone: 'unknown' };
}

function seatsBadge(spot: Spot): KeyBadge {
  if (spot.seatCapacity)
    return {
      kind: 'seats',
      label: `${seatCapacityLabels[spot.seatCapacity]}座れる`,
      tone: spot.seatCapacity === '1-2' ? 'neutral' : 'good',
    };
  return { kind: 'seats', label: '座れる人数？', tone: 'unknown' };
}

function powerBadge(spot: Spot): KeyBadge {
  const state = resolvePowerState(spot);
  if (state === 'available')
    return { kind: 'power', label: '電源あり', tone: 'good' };
  if (state === 'paid_nearby')
    return { kind: 'power', label: '有料充電あり', tone: 'caution' };
  if (state === 'none')
    return { kind: 'power', label: '電源なし', tone: 'neutral' };
  return { kind: 'power', label: '電源？', tone: 'unknown' };
}

/** 喫煙できる場所だけに出す。喫煙場所そのものの屋内／屋外を示す */
function smokingBadge(spot: Spot): KeyBadge | null {
  if (matchesSmokingLevel(spot, 'no_smoking_nearby'))
    return { kind: 'smoking', label: '近くに喫煙所', tone: 'caution' };
  if (!hasSmokingSpace(spot)) return null;
  // 屋内／屋外は喫煙区画そのものの確認値だけを使い、施設全体の屋根から推測しない
  if (spot.smokingArea === 'indoor')
    return { kind: 'smoking', label: '喫煙所・屋内', tone: 'good' };
  if (spot.smokingArea === 'outdoor')
    return { kind: 'smoking', label: '喫煙所・屋外', tone: 'neutral' };
  return { kind: 'smoking', label: '喫煙所・屋内外？', tone: 'unknown' };
}

function costBadge(spot: Spot): KeyBadge {
  if (matchesCostTier(spot, 'free'))
    return { kind: 'cost', label: '無料', tone: 'good' };
  if (matchesCostTier(spot, 'conditional_free'))
    return { kind: 'cost', label: '条件付き無料', tone: 'caution' };
  if (matchesCostTier(spot, 'paid'))
    return { kind: 'cost', label: '有料', tone: 'neutral' };
  return { kind: 'cost', label: '料金？', tone: 'unknown' };
}

/**
 * 各スポットで必ず見せる項目（2026-12-05 ユーザー指定）：
 * 屋根の有無・座れる人数・電源・（喫煙所なら）屋内か屋外か。加えて無料優先のため料金。
 * 根拠がないものは「？（未確認）」にし、あり・無料とは表示しない。
 */
export function getKeyBadges(spot: Spot): KeyBadge[] {
  const smoking = smokingBadge(spot);
  return [
    roofBadge(spot),
    seatsBadge(spot),
    powerBadge(spot),
    ...(smoking ? [smoking] : []),
    costBadge(spot),
  ];
}

/** キーバッジと重複するタグを除いた設備タグ */
export function getExtraAmenityTags(spot: Spot): string[] {
  const shown = new Set(['屋内', '充電', '喫煙スペース']);
  return getSpotAmenityTags(spot).filter((tag) => !shown.has(tag));
}

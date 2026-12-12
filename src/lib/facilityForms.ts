/**
 * 設備の文（facilities）の語と決まった形。屋根・電源・設備の項目の読み方の部品をここに置く。
 * 読み取りは facilityText.ts、項目ごとの判定は facilityLevels.ts、検索条件の述語は spotPredicates.ts。
 * 依存の向きは search → spotPredicates → facilityLevels → facilityText → facilityForms の一方向だけ
 */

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
const SEAT_ITEM = String.raw`(?:ベンチ|椅子|イス|いす|チェア|ソファー?|スツール|縁台|腰掛け|カウンター|サイドテーブル|小テーブル|テーブル|机|デスク|背もたれ|ひじ掛け|肘掛け)`;
/** トイレ・お手洗い・化粧室・自販機・自動販売機は ITEM_TERMS.toilet・vendingMachine と対応する */
const OTHER_ITEM = String.raw`(?:トイレ|お手洗い|化粧室|おむつ替え|授乳室|自販機|自動販売機|wi-?fi|無線lan|ワイファイ|空調|冷暖房|エアコン|冷房|暖房|喫煙所|喫煙スペース|喫煙ルーム|灰皿|水飲み場|水道|手洗い場|ゴミ箱|ごみ箱|時計|照明|街灯|段差|スロープ|エレベーター|エスカレーター|手すり|駐輪場|駐車場|売店)`;
/**
 * 喫煙・Wi-Fi・空調・椅子の種類の語のうち、「は・が・も」とコロンを付けて読む語（Wi-Fiはありません・喫煙所はなし・ソファ：なし）。
 * カウンターは入れない（「カウンター席はあり」と同じく、電源の利用条件の書き方と区別できないため）
 */
const OTHER_ITEM_WORD = String.raw`(?:喫煙所|喫煙スペース|喫煙ルーム|wi-?fi|無線lan|ワイファイ|空調|冷暖房|エアコン|冷房|暖房|ベンチ|椅子|イス|いす|チェア|ソファー?|スツール|縁台|腰掛け)`;
/** 空調の語（OTHER_ITEM の空調の語と同じ） */
const AC_WORD = String.raw`(?:空調|冷暖房|エアコン|冷房|暖房)`;
/** 「〇〇用」は決めた語だけ（利用できる人・時間を限る「会員用」「宿泊者用」「夜間用」は入れない） */
const FOR_USE = String.raw`(?:テスト|車椅子|車いす|車イス|ベビーカー|子供|子ども|こども|幼児)用`;
const NEUTRAL_MODIFIER = String.raw`(?:(?:${FOR_USE}|親子|${MATERIAL}|[1-9][0-9]*人掛け|背もたれ(?:付き|つき|あり|なし)|多目的|多機能|車いす対応|車椅子対応|車イス対応|バリアフリー)の?)`;
/** 数の助数詞（設備の名前だけの行の数 NEUTRAL_COUNT と、ゆるく読む行の数 LOOSE_COUNT が使う） */
const SEAT_COUNTER = String.raw`(?:台|脚|基|席|個|卓|人掛け|か所|ヶ所|カ所|箇所)`;
const NEUTRAL_COUNT = String.raw`(?:約?[1-9][0-9]*${SEAT_COUNTER})?`;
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
  // Wi-Fiはありません・喫煙所はなし・ソファ:なし・空調:あり（上と同じ形。喫煙・Wi-Fi・空調・椅子の種類の語）
  new RegExp(String.raw`^${OTHER_ITEM_WORD}(?:は|が|も)?:?(?:${HAS}|${NONE})$`),
  // 近くに喫煙所あり・近くに喫煙所なし
  new RegExp(String.raw`^近くに(?:喫煙所|喫煙スペース)(?:${HAS}|${NONE})$`),
  // 空調弱め・エアコンは弱め
  new RegExp(String.raw`^${AC_WORD}(?:は|が)?弱め$`),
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
  // 禁煙・喫煙可能・金属製・2席・3人掛け
  new RegExp(
    String.raw`^(?:全面禁煙|禁煙|分煙|喫煙可能?|${MATERIAL}|約?[1-9][0-9]*席|[1-9][0-9]*人掛け)$`,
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
  new RegExp(
    String.raw`^(?:${MATERIAL}|約?[1-9][0-9]*(?:席|台|脚|基|人掛け))$`,
  ),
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

export {
  AC_WORD,
  ALL_FORMS,
  CLAUSE_SEPARATORS,
  DENIALS,
  HAS,
  ITEM_TERMS,
  ITEM_WORD,
  MATERIAL,
  NEUTRAL_COUNT,
  NEUTRAL_PREFIX,
  NONE,
  PAREN_FORMS,
  POWER_FORMS,
  POWER_TERMS,
  ROOF_FORMS,
  ROOF_TERMS,
  SEAT_COUNTER,
  SPACED_ENDING,
  TRAILING_PARENS,
  everyClause,
  isNeutral,
  normalizeFacility,
};
export type {
  AmenityKey,
  FacilityReading,
  Form,
  PowerReading,
  RoofReading,
  TextItem,
};

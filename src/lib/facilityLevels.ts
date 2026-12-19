/**
 * 項目ごとの判定（屋根・電源・トイレ・自販機・机・喫煙・空調・Wi-Fi・席の種類）。
 * 設備の文の根拠は facilityText.ts から受け取り、指定値（amenities）と合わせて1つの区分に決める
 */
import type {
  AcLevel,
  DeskLevel,
  PowerLevel,
  RoofLevel,
  SeatingType,
  SmokingLevel,
  Spot,
  WifiLevel,
} from './validation';
import {
  readItemText,
  readOtherText,
  readPowerText,
  readRoofText,
} from './facilityText';
import type { OtherItem } from './facilityText';
import { normalizeFacility } from './facilityForms';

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

/** トイレの語 */
const TOILET_WORD = /トイレ|お手洗い|化粧室|便所/;
/** 使用・利用・立ち入りができないと言い切る形（「ボール遊び禁止」「乗り入れ禁止」は数えない） */
const NO_USE = String.raw`(?:使用|利用|立入|立ち入り)[はを]?(?:不可|不能|禁止|中止|停止|でき(?:ません|ない)|出来(?:ません|ない)|いただけ(?:ません|ない)|になれ(?:ません|ない))`;
/** 故障・工事・閉鎖・撤去など、使えない・無いことを示す形。終わった工事（改修済み・2020年改修）は数えない */
const UNUSABLE_TOILET = new RegExp(
  [
    NO_USE,
    '故障|破損|壊れ|調整中|閉鎖|封鎖|休止|撤去|廃止|使えません|使えない',
    '(?:工事|改修|改装|修理|修繕)(?:中|のため|により|期間|して[いお]|を(?:行っ|実施し)て[いお])',
    '(?:トイレ|お手洗い|化粧室|便所)[はがも:]?(?:なくな|無くな|不可|[×✕✖✗])',
    '^(?:公衆|多目的|共用)?(?:トイレ|お手洗い|化粧室|便所)[はがも:]?(?:なし|ない|ありません|無(?!料))',
  ].join('|'),
);
/** トイレ以外の設備・決まりの話（ペット同伴の利用禁止・自販機故障中など） */
const OTHER_SUBJECT = String.raw`(?:喫煙|ペット|火気|飲食|自販機|自動販売機|ゴミ|ごみ|駐車|駐輪|車いす|車椅子|おむつ|ベンチ|椅子|電源|コンセント|充電|wi-?fi|遊具|水飲み|エレベーター)`;
const OTHER_SUBJECT_WORD = new RegExp(OTHER_SUBJECT);
/** 「車いす利用不可」「火気使用禁止」のような、トイレ以外に掛かる禁止。読む前に取り除く */
const OTHER_NO_USE = new RegExp(
  String.raw`${OTHER_SUBJECT}[^、。()・]{0,6}?${NO_USE}`,
  'g',
);
/** 別の設備が原因でトイレが使えない文（「電源設備の故障により閉鎖中」）は読みとばさない */
const CAUSE = /により|のため/;
/** 起きるかもしれないことへの断り（利用できない場合があります・工事による規制）。使えないとは言い切っていない */
const POSSIBLE = /場合|規制/;
/** 時間帯・時期・場所を限った閉鎖（夜間は閉鎖・改札外からは利用できません） */
const LIMITED =
  /夜間|深夜|早朝|[0-9]時|時間|[月火水木金土日]曜|年末年始|[春夏秋冬][季期]|休館日|定休|閉館後|終電|改札外/;
/** いま使えないことを示す形。時間帯や日付の語があっても、使えないと読む */
const ONGOING =
  /故障|壊れ|当面|(?:閉鎖|封鎖|休止|中止|停止|工事|改修|改装|修理|修繕|調整)中|[0-9]日[^、]*(?:から|まで)/;

/**
 * カテゴリがトイレのスポットに、いま使えない・無いという記載があるか。
 * 故障などは conditions に書く決まり（docs/ADDING_SPOTS.md）なので、facilities の行と conditions の文の両方を見る
 */
function isToiletUnusable(spot: Spot): boolean {
  return [...spot.facilities, ...spot.conditions.split(/[。\n]/)].some(
    (raw) => {
      const text = normalizeFacility(raw).replace(OTHER_NO_USE, '');
      if (!UNUSABLE_TOILET.test(text)) return false;
      if (
        OTHER_SUBJECT_WORD.test(text) &&
        !TOILET_WORD.test(text) &&
        !CAUSE.test(text)
      )
        return false;
      if (ONGOING.test(text)) return true;
      return !POSSIBLE.test(text) && !LIMITED.test(text);
    },
  );
}

/**
 * トイレ・自販機の区分をスポットごとに1つ決める（ワンタップ・設備タグが同じ値を使う）。true＝あり、false＝なし、null＝不明。
 * amenities の true／false は、設備の文とはっきり矛盾しなければその値（どの項目の語も含まない読めない文だけでは変えない）。
 * true でも、その項目の語を含む行が形に合わない（「トイレ（故障中）」など。remark）ときは不明にする（故障・注記付きを利用可としない）。
 * false（管理画面の「なし」）は「なし」の根拠にする。
 * カテゴリがトイレのスポットは、それ自体がトイレなので「あり」にする（公衆トイレの文は「（現物・清潔さは未確認）」などの断り書きで
 * remark になり、ワンタップ「トイレ」からすべて消えていた）。「なし」の根拠があれば通常の決め方に戻し、使えない記載があれば不明にする。
 */
function resolveItemState(
  spot: Spot,
  key: 'toilet' | 'vendingMachine',
): boolean | null {
  const text = readItemText(spot)[key];
  const explicit = spot.amenities?.[key];
  if (
    key === 'toilet' &&
    spot.category === 'toilet' &&
    explicit !== false &&
    !text.has('no')
  )
    return isToiletUnusable(spot) ? null : true;
  return decideItem(text, explicit);
}

/** 文の根拠と指定値（true＝あり、false＝なし）から、あり／なし／不明を決める（トイレ・自販機・Wi-Fi が同じ決め方） */
function decideItem(
  text: ReadonlySet<string>,
  explicit: boolean | undefined,
): boolean | null {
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

/**
 * 喫煙の区分。SmokingLevel に加えて、space＝喫煙所・喫煙スペースがある（喫煙可・禁煙の区分は書いていない）、
 * none＝喫煙所が無い（禁煙とは書いていない）、null＝不明
 */
type SmokingState = SmokingLevel | 'space' | 'none' | null;

/**
 * 喫煙の区分をスポットごとに1つ決める（ワンタップ「喫煙スペース」・検索条件「喫煙環境」・設備タグ・喫煙のバッジが同じ値を使う）。
 * 文は facilities だけを読む（conditions の「園内禁煙」などは読まない。2026-12-08 の既定の案）。
 * smokingLevel は、設備の文とはっきり矛盾しなければその値。喫煙できる側の指定値は、喫煙の語を含む行が形に合わない（remark）ときも不明。
 * 文だけのときは、喫煙所の「あり」と「なし」、喫煙可と禁煙・喫煙所なしが両方あれば不明。禁煙と喫煙所ありの両方は「近くに喫煙所あり」。
 * カテゴリ（category: 'smoking'）はここでは見ない（hasSmokingSpace が見る）
 */
function resolveSmokingState(spot: Spot): SmokingState {
  const text = readOtherText(spot).smoking;
  const allowed = text.has('allowed');
  const nearby = text.has('nearby');
  const space = allowed || nearby || text.has('yes');
  const banned = text.has('noSmoking');
  const none = text.has('no');
  const explicit = spot.amenities?.smokingLevel;
  if (explicit) {
    const contradicted =
      explicit === 'no_smoking'
        ? space
        : none ||
          text.has('remark') ||
          (explicit === 'allowed' ? banned : allowed);
    return contradicted ? null : explicit;
  }
  if (
    text.has('unclear') ||
    text.has('remark') ||
    (space && none) ||
    (allowed && banned)
  )
    return null;
  if (allowed) return 'allowed';
  if (nearby) return 'no_smoking_nearby';
  if (space) return 'space';
  if (banned) return 'no_smoking';
  return none ? 'none' : null;
}

/**
 * 空調の区分（検索条件「空調の有無」が使う）。null は不明。
 * 文は決まった形だけを読む：空調あり・冷暖房完備・エアコンあり＝strong、空調弱め＝weak、空調なし・空調ありません＝none。
 * 語だけ（「冷暖房」）は強さが分からないので、どの区分にもしない。acLevel は、設備の文とはっきり矛盾しなければその値
 */
function resolveAcLevel(spot: Spot): AcLevel | null {
  const text = readOtherText(spot).ac;
  const strong = text.has('strong');
  const weak = text.has('weak');
  const present = strong || weak || text.has('yes');
  const none = text.has('no');
  const explicit = spot.amenities?.acLevel;
  if (explicit) {
    const contradicted =
      explicit === 'none'
        ? present
        : none || text.has('remark') || (explicit === 'strong' ? weak : strong);
    return contradicted ? null : explicit;
  }
  if (
    text.has('unclear') ||
    text.has('remark') ||
    (present && none) ||
    (strong && weak)
  )
    return null;
  if (strong) return 'strong';
  if (weak) return 'weak';
  return none ? 'none' : null;
}

/** Wi-Fi の区分（検索条件「フリーWi-Fiの有無」・設備タグが使う）。トイレ・自販機と同じ決め方 */
function resolveWifiLevel(spot: Spot): WifiLevel | null {
  const explicit = spot.amenities?.wifiLevel;
  const state = decideItem(
    readOtherText(spot).wifi,
    explicit === undefined ? undefined : explicit === 'yes',
  );
  return state === null ? null : state ? 'yes' : 'no';
}

/** 指定値の席の種類のうち、その種類を満たすもの（single_chair⇔chair、bench は背もたれあり／なしを含む、other はソファを含む） */
const SEATING_COVERS: Record<SeatingType, readonly SeatingType[]> = {
  bench: ['bench', 'bench_backrest', 'bench_backless'],
  chair: ['chair', 'single_chair'],
  single_chair: ['single_chair', 'chair'],
  sofa: ['sofa'],
  counter: ['counter'],
  other: ['other', 'sofa'],
  bench_backrest: ['bench_backrest'],
  bench_backless: ['bench_backless'],
};
/** 席の種類ごとに、文の根拠を見る項目（single_chair は椅子の語も、other はソファの語も見る） */
const SEATING_ITEMS: Record<SeatingType, readonly OtherItem[]> = {
  bench: ['bench'],
  chair: ['chair'],
  single_chair: ['single', 'chair'],
  sofa: ['sofa'],
  counter: ['counter'],
  other: ['stool', 'sofa'],
  bench_backrest: ['bench'],
  bench_backless: ['bench'],
};

type OtherText = ReturnType<typeof readOtherText>;

/** その項目が文で「ある」と読める（打ち消し・注記・読めない文が無い） */
function seatAffirmed(text: OtherText, key: OtherItem): boolean {
  const set = text[key];
  return (
    (set.has('yes') || set.has('backrest') || set.has('backless')) &&
    !set.has('no') &&
    !set.has('remark') &&
    !set.has('unclear')
  );
}

/** 文が、その種類の席があることと食い違う（打ち消し・注記付き、背もたれのあり／なしの食い違い） */
function seatContradicted(text: OtherText, type: SeatingType): boolean {
  // 「その他」の指定はソファとは限らないので、ソファの打ち消しとは食い違わない
  const keys = type === 'other' ? (['stool'] as const) : SEATING_ITEMS[type];
  const denied = keys.some(
    (key) => text[key].has('no') || text[key].has('remark'),
  );
  if (type === 'bench_backrest') return denied || text.bench.has('backless');
  if (type === 'bench_backless') return denied || text.bench.has('backrest');
  return denied;
}

export {
  SEATING_COVERS,
  SEATING_ITEMS,
  explicitPowerLevels,
  resolveAcLevel,
  resolveDeskLevel,
  resolveItemState,
  resolvePowerState,
  resolveRoofLevel,
  resolveSmokingState,
  resolveWifiLevel,
  seatAffirmed,
  seatContradicted,
};

/**
 * 設備の文（facilities）の読み取り。屋根・電源の根拠と、トイレ・机・自販機、喫煙・Wi-Fi・空調・椅子の種類の根拠を集める。
 * 語と決まった形は facilityForms.ts、項目ごとの判定は facilityLevels.ts
 */
import type { Spot } from './validation';
import {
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
} from './facilityForms';
import type {
  FacilityReading,
  Form,
  PowerReading,
  RoofReading,
  TextItem,
} from './facilityForms';

type ReadCache<T> = WeakMap<readonly string[], { text: string; value: T }>;

/**
 * 設備の文の読みの控え。1つのスポットの判定（タグ・バッジ・検索条件）は同じ facilities を何度も読むので、
 * 配列ごとに1回だけ読む。配列の中身が変わっていれば読み直す。返した値は書き換えない
 */
function cached<T>(
  store: ReadCache<T>,
  facilities: readonly string[],
  read: () => T,
): T {
  const text = facilities.join('\u0000');
  const hit = store.get(facilities);
  if (hit && hit.text === text) return hit.value;
  const value = read();
  store.set(facilities, { text, value });
  return value;
}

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
const roofCache: ReadCache<ReadonlySet<RoofReading | 'unclear'>> =
  new WeakMap();
function readRoofText(spot: Spot) {
  return cached(roofCache, spot.facilities, () =>
    readFacilities(spot, ROOF_TERMS, ROOF_FORMS),
  );
}

/** 設備の文から読んだ電源の根拠（unclear は、決まった形に合わない文があった） */
const powerCache: ReadCache<ReadonlySet<PowerReading | 'unclear'>> =
  new WeakMap();
function readPowerText(spot: Spot) {
  return cached(powerCache, spot.facilities, () =>
    readFacilities(spot, POWER_TERMS, POWER_FORMS),
  );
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
 * 設備の文を項目ごとに読む組（トイレ・机・自販機の組と、喫煙・Wi-Fi・空調・椅子の種類の組）。
 * terms は項目の語、read は根拠にできる節の読み方（denied は節の語尾が打ち消し、line は行の全体）。
 */
interface ItemGroup<K extends string, R extends string> {
  terms: Readonly<Record<K, RegExp>>;
  read: (key: K, clause: string, denied: boolean, line: string) => R;
  /** この語を含む行は、読めなくても unclear にしない（ほかの組の項目への注記と分かる行） */
  others?: RegExp;
  /** 語尾が打ち消しでも、打ち消しに数えない節（席の形の説明「背もたれなし」） */
  notDenial?: RegExp;
  /**
   * 中立の文でない行も読む項目（椅子の種類）。seat はその項目の語のどれか。ending は「あり」と読める節の終わりの形（語＋数＋あり・設置など）。
   * 詳しくは readLooseClauses と readItemLines
   */
  loose?: { keys: ReadonlySet<K>; seat: RegExp; ending: RegExp };
}
/** 利用できないことを示す注記（ゆるく読む行の、前置きの節に書かれた注記を読まないための念押し。主な守りは ending の許可の形） */
const UNUSABLE =
  /故障|こしょう|コショウ|破損|壊れ|修理|工事|改修|改装|撤去|廃止|閉鎖|閉館|封鎖|停止|休止|中止|不可|不能|禁止|未設置|予定|使えません|使えない|つかえません|できません|できない|出来ません|出来ない|いただけません|なくな|[×✕✖✗?？]|(?<![a-z])ng(?![a-z])/;
/**
 * ゆるく読む行の、場所の前置き（「〜に」）にあれば、その項目を不明にする形（否定・不可・未・過去・休止・故障など。不明も含む）。
 * 場所の名前の一部（あんない・すずらん・みずべ・無料・未来・休憩）では当たらないようにしてある。
 * 「不」「無」は原則として止め、場所の名前として通す例外（不忍池の不忍、無料、無量寺の無量）だけを並べる
 * （否定・利用不可・条件の熟語は一覧にしきれないため。2026-12-08 修正1周目、指揮役の決定）。過去の元々・もともと・旧（旧庁舎に）も止める（修正2周目）。
 * どこにも・何処にも・いずこにもは、後ろに別の「〜に」が続く形（どこにも広場にベンチ）を止めるために置く
 * （「どこにもベンチ」は LOOSE_PREFIX が「〜に」で終わる場所しか許さないので、ここに来る前に未確認になる）
 */
const PREFIX_DENIAL =
  /(?<!ん)な[いく]|ません|(?<=[かがさざただなばまらわ])ず|無(?!料|量)|不(?!忍)|どこにも|何処にも|いずこにも|未(?!来)|休(?!憩)|閉|故障|撤去|停止|中止|工事|禁止|以前|かつて|過去|昔|元々|もともと|旧|取り外|外され|跡地/;
/**
 * ゆるく読む行の、場所の前置き（「〜に」）にあれば、その項目を未確認にする条件の形（2026-12-08 指揮役の決定）：
 * 限定（のみ・専用）、曜日（月曜〜日曜）・休日、時間帯（営業時間・夜間・10時・10:00）、催し、季節・期間（夏季・3月）、範囲（〜）、
 * 利用者・料金（有料・有償・会員・予約・貸切・要申請・許可制・仮設）、天候（晴れ・雨天）、頻度（時に・たまに・時々）、
 * 以外・日没。条件付きを無条件の「あり」と見せないため。
 * 1文字の春・夏・秋・冬・朝・昼・夜・夕・雨は、それだけに「に」が付いた前置き（夜に・冬に）だけを止める。
 * それ以外の1文字の語、単独の「時」（時計台）、から・まで、無料は場所の名前に多いので入れない
 */
const PREFIX_CONDITION =
  /のみ|だけ|限定|限り|専用|土日|[月火水木金土日]曜|祝日|祝祭日|休日|平日|週末|曜日|営業時間|開館時間|開園時間|時間内|時間外|時間帯|営業中|開館中|夜間|早朝|深夜|日中|夕方|[0-9]時|[0-9]:[0-9]{2}|イベント|催事|催し|開催|季節|シーズン|季|夏期|冬期|春期|秋期|夏場|冬場|夏休み|冬休み|春休み|期間|時期|[0-9]月|[〜~]|有料|会員|利用者|宿泊者|購入者|来館者|入館者|入園者|予約|臨時|仮設|雨天|晴天|雨の日|晴れ|天候|時に|ときに|たまに|まれに|稀に|時々|ときどき|有償|以外|貸切|貸し切り|日没|要申請|許可制|(?:^|・)[朝昼夜夕春夏秋冬雨]に$/;
/**
 * 座席の形の修飾（1人掛けの・背もたれ付きの・背もたれのある・木製の・屋根付きの・屋根のある）。
 * 屋根付きは屋根の決まった形（屋根付きベンチ）として勧めている書き方なので、椅子の種類でも読む（屋根の判定は readRoofText のまま）
 */
const SEAT_SHAPE = String.raw`(?:(?:[1-9][0-9]*人掛け|一人掛け|(?:背もたれ|ひじ掛け|肘掛け|屋根)(?:付き|つき|あり|なし|のある|のない)|${MATERIAL})の?)`;
/**
 * ゆるく読む行で、椅子の語の前に許す前置き（許可の形）：場所を表す「〜に」（公園の入口に・噴水ひろば・せせらぎ周辺に）、階だけの「〜の」（2階の・地下1階の・B1階の）と、そのあとの座席の形の修飾だけ。
 * ほかの「の」で終わる場所の説明（休憩所の・本館2階の）・利用条件（有料・会員用）・時期（土日のみ・冬季は）・
 * 過去（以前は・旧）などは許さない（2026-12-08 修正2周目、指揮役の決定）。
 * 「〜には」「〜にも」（入口にはベンチ・関係者にはベンチ・真夏にはベンチ）は、条件・利用者の限定に多い形なので許さない（2026-12-09 オーナーの決定）。
 * 「〜に」の中に否定（PREFIX_DENIAL）や条件（PREFIX_CONDITION。土日のみ広場に・会員専用ラウンジに）があれば許さない
 */
const LOOSE_PREFIX = new RegExp(
  String.raw`^(.*に)?(?:(?:地下|b)?[1-9][0-9]*階の)?${SEAT_SHAPE}{0,3}$`,
);
function allowedPrefix(prefix: string): boolean {
  const match = LOOSE_PREFIX.exec(prefix);
  const place = match?.[1];
  return (
    !!match &&
    !(place && (PREFIX_DENIAL.test(place) || PREFIX_CONDITION.test(place)))
  );
}
/** 末尾の決まった断り書きのかっこを除いた後に残っていれば、ゆるく読まないかっこ・括弧 */
const BRACKETS = /[()[\]【】「」『』〈〉《》<>{}]/;
/**
 * ゆるく読む行の数：NEUTRAL_COUNT（1以上の数）に加えて、数台・複数（台）・3〜4台（1以上の数の範囲）。
 * 設備の名前だけの行（NEUTRAL_COUNT）には足さない（屋根・電源の判定を変えないため）
 */
const LOOSE_COUNT = String.raw`(?:${NEUTRAL_COUNT}|数${SEAT_COUNTER}|複数${SEAT_COUNTER}?|[1-9][0-9]*[〜~-][1-9][0-9]*${SEAT_COUNTER})`;
/** 数だけの節（「ベンチ 3台」の「3台」「ベンチ 数台」の「数台」） */
const COUNT_ONLY = new RegExp(String.raw`^${LOOSE_COUNT}$`);
/**
 * ゆるく読む行の末尾のかっこに書いてよい形：PAREN_FORMS に加えて、屋根あり・屋根付き（「ベンチ（屋根あり）」）。
 * 屋根の判定（readRoofText）は変えない。屋根なしは読まない
 */
const LOOSE_PAREN_FORMS: readonly RegExp[] = [
  ...PAREN_FORMS,
  /^屋根(?:あり|有り|付き|つき)$/,
];

/**
 * ゆるく読む行（中立の文でない、椅子の種類の語を含む行）を節に分ける。読まない行は null。
 * 行の末尾のかっこは、中身が決まった断り書き（LOOSE_PAREN_FORMS。「空席は未確認」「現物未確認」「屋根あり」など）のときだけ取り除き、
 * それ以外のかっこ・括弧が残る行、利用できない注記（UNUSABLE）がある行は読まない。
 * 最初に椅子の語を含む節より後ろは、椅子の語を含む節か数だけの節でなければ読まない（「ベンチ 2階」「ベンチ 故障中」）。
 * 前置きの節（「噴水ひろば」）は場所の説明として許す
 */
function readLooseClauses(item: string, seat: RegExp): string[] | null {
  if (UNUSABLE.test(item)) return null;
  const parens = TRAILING_PARENS.exec(item);
  const body =
    parens && everyClause(parens[2] ?? '', LOOSE_PAREN_FORMS)
      ? (parens[1] ?? '')
      : item;
  if (BRACKETS.test(body)) return null;
  const clauses = body.split(CLAUSE_SEPARATORS).filter(Boolean);
  const first = clauses.findIndex((clause) => seat.test(clause));
  const tailOk = clauses
    .slice(first + 1)
    .every((clause) => seat.test(clause) || COUNT_ONLY.test(clause));
  return first >= 0 && tailOk ? clauses : null;
}

/**
 * 設備の文から、組の項目の根拠を集める（屋根・電源と同じ考え方）。
 * - 項目の語を含む文は、文の全体が中立の文（isNeutral）のときだけ根拠にする。合わなければその項目は remark
 *   （「トイレ（故障中）」「トイレなし・現在工事中」「屋根あり・トイレあり」「トイレは2階」）。
 *   ただし loose の項目は、利用できない注記が無ければ、かっこも区切りにして節ごとに読む（場所の説明・断り書き付きの行）。
 * - 根拠にできる文では、語を含む節ごとに、語尾が打ち消しなら「無い」、それ以外は read の読み方にする。
 *   語尾に肯定（あり・完備・設置など）が明記されていない節の後ろに打ち消しの節が続く文
 *   （「トイレ・自販機なし」「多目的トイレ・自販機なし」「トイレ3か所・自販機なし」）は、その節の項目を remark にする
 *   （打ち消しが前の節にもかかるかもしれないため）。
 * - 組のどの項目の語も（others の語も）含まず、屋根・電源の決まった形でも中立の文でもない文（「故障中」「2階」「ロッカー」）が
 *   1つでもあれば、どの設備への注記か分からないので組の項目すべてを unclear にする（屋根・電源を「？」にする文と同じ）。
 */
function readItemLines<K extends string, R extends string>(
  spot: Spot,
  group: ItemGroup<K, R>,
): Record<K, Set<R | 'remark' | 'unclear'>> {
  const keys = Object.keys(group.terms) as K[];
  const found = Object.fromEntries(
    keys.map((key) => [key, new Set()]),
  ) as Record<K, Set<R | 'remark' | 'unclear'>>;
  const isDenial = (clause: string) =>
    ENDS_WITH_NONE.test(clause) && !group.notDenial?.test(clause);
  for (const raw of spot.facilities) {
    const item = normalizeFacility(raw).replace(SPACED_ENDING, '$1$2');
    if (item === '') continue;
    let named = keys.filter((key) => group.terms[key].test(item));
    if (named.length === 0) {
      if (group.others?.test(item)) continue;
      const clauses = item.split(CLAUSE_SEPARATORS).filter(Boolean);
      const readable =
        clauses.length > 0 &&
        clauses.every((clause) =>
          ALL_FORMS.some(([form]) => form.test(clause)),
        );
      if (!readable && !isNeutral(item))
        keys.forEach((key) => found[key].add('unclear'));
      continue;
    }
    let clauses: string[];
    const neutral = isNeutral(item);
    if (neutral) {
      // 中立の文なので、先頭の「OSM上のタグ：」と末尾のかっこ（設備の説明・未確認の断り書きだけ）は読まなくてよい
      const body = item.replace(NEUTRAL_PREFIX, '');
      const text = TRAILING_PARENS.exec(body)?.[1] ?? body;
      clauses = text.split(CLAUSE_SEPARATORS).filter(Boolean);
    } else {
      const loose = group.loose;
      const looseNamed = named.filter((key) => loose?.keys.has(key));
      const read = loose ? readLooseClauses(item, loose.seat) : null;
      named.forEach((key) => {
        if (!read || !looseNamed.includes(key)) found[key].add('remark');
      });
      if (!read || looseNamed.length === 0) continue;
      named = looseNamed;
      clauses = read;
    }
    clauses.forEach((clause, at) => {
      const denied = isDenial(clause);
      // ゆるく読む行は、節の終わりが許可の形（語＋数＋あり・設置など）のときだけ「あり」と読む
      const ending =
        neutral || denied ? null : (group.loose?.ending.exec(clause) ?? null);
      for (const key of named) {
        if (!group.terms[key].test(clause)) continue;
        if (
          !denied &&
          !ENDS_WITH_HAS.test(clause) &&
          clauses.slice(at + 1).some(isDenial)
        ) {
          found[key].add('remark');
          continue;
        }
        if (!neutral && !denied) {
          // 前置きは許可の形だけ（allowedPrefix）。行で最初の椅子の節は、同じ行の前の節も前置きに含める
          // （「噴水ひろば・せせらぎ周辺に椅子」）。後に続く椅子の節（「・ベンチ」）は節の中だけを見る
          const first = !clauses
            .slice(0, at)
            .some((before) => group.loose?.seat.test(before));
          const inside = ending ? clause.slice(0, ending.index) : '';
          const prefix = first
            ? [...clauses.slice(0, at), inside].join('・')
            : inside;
          if (!ending || !allowedPrefix(prefix.replace(/^・+|・+$/g, ''))) {
            found[key].add('remark');
            continue;
          }
          // 語が節の終わりの部分に無い（「1人掛けの椅子」の1人掛け）ときは、その語の根拠にしない
          if (!group.terms[key].test(ending[0])) continue;
        }
        found[key].add(group.read(key, clause, denied, item));
      }
    });
  }
  return found;
}

const TOILET_DESK_VENDING: ItemGroup<TextItem, ItemReading> = {
  terms: ITEM_TERMS,
  read: (key, clause, denied) => {
    if (key === 'desk' && SIDE_TABLE.test(clause))
      return denied ? 'noSide' : 'side';
    return denied ? 'no' : 'yes';
  },
};

/** 設備の文から、トイレ・机・自販機の根拠を集める（readItemLines） */
const itemCache: ReadCache<
  Record<TextItem, Set<ItemReading | 'remark' | 'unclear'>>
> = new WeakMap();
function readItemText(spot: Spot) {
  return cached(itemCache, spot.facilities, () =>
    readItemLines(spot, TOILET_DESK_VENDING),
  );
}

/**
 * 喫煙・Wi-Fi・空調・椅子の種類の語（下の readOtherText で読む）。語を足すときは、設備の名前だけの行の部品
 * （OTHER_ITEM・SEAT_ITEM・OTHER_ITEM_WORD）にも足す。椅子の語から車いす・車椅子と、カタカナ・ひらがなの語の一部の「イス」「いす」は除く。
 * single は1人掛け、stool はスツール・縁台・腰掛け（席のタイプの「その他」）
 */
const OTHER_TERMS = {
  smoking: /喫煙所|喫煙スペース|喫煙ルーム|喫煙可|分煙|禁煙/,
  wifi: /wi-?fi|無線lan|ワイファイ/,
  ac: new RegExp(AC_WORD),
  bench: /ベンチ/,
  chair:
    /(?<!車)椅子|(?<![ァ-ヺー車])イス(?![ァ-ヺー])|(?<![ぁ-ゖ車])いす(?!み)|チェア/,
  sofa: /ソファ/,
  counter: /カウンター/,
  single: /(?<![0-9])1人掛け|一人掛け/,
  stool: /スツール|縁台|腰掛け/,
} as const;
type OtherItem = keyof typeof OTHER_TERMS;
/**
 * 喫煙・Wi-Fi・空調・椅子の種類の文の根拠。yes＝ある（空調は強さ不明）、no＝無い、
 * allowed＝喫煙可、nearby＝喫煙所あり（近くに喫煙所あり）、noSmoking＝禁煙、strong＝空調あり・冷暖房完備、weak＝空調弱め、
 * backrest／backless＝背もたれあり／なしのベンチ
 */
type OtherReading =
  | 'yes'
  | 'no'
  | 'allowed'
  | 'nearby'
  | 'noSmoking'
  | 'strong'
  | 'weak'
  | 'backrest'
  | 'backless';
const BACKREST = /背もたれ(?:あり|有り|有|付き|つき|付)/;
const BACKLESS = /背もたれ(?:なし|無し)/;
const SEAT_ITEMS = [
  'bench',
  'chair',
  'sofa',
  'counter',
  'single',
  'stool',
] as const;
const SEAT_WORD = String.raw`(?:${SEAT_ITEMS.map((key) => OTHER_TERMS[key].source).join('|')})`;
/**
 * ゆるく読む行で「あり」と読める節の終わり（許可の形）：前置き（場所など）＋椅子の語＋（席）＋（数。数台・3〜4台も）＋（あり・完備・付き・設置）。
 * 「ベンチ無」「ベンチ未設置」「ベンチ設置予定」「ベンチはありませんでした」「ベンチ?」「ベンチ0〜2台」などは合わないので不明
 */
const SEAT_ENDING = new RegExp(
  String.raw`${SEAT_WORD}席?${LOOSE_COUNT}(?:${HAS}|完備|付き|つき|設置|設置済み|設置あり)?$`,
);

const OTHER_ITEMS: ItemGroup<OtherItem, OtherReading> = {
  terms: OTHER_TERMS,
  read: (key, clause, denied, line) => {
    if (denied) return 'no';
    if (key === 'smoking') {
      if (/禁煙/.test(clause)) return 'noSmoking';
      if (/喫煙可/.test(clause)) return 'allowed';
      return /喫煙所|喫煙スペース/.test(clause) && ENDS_WITH_HAS.test(clause)
        ? 'nearby'
        : 'yes';
    }
    if (key === 'ac') {
      // 「冷房あり」「暖房あり」だけでは、空調がしっかり効くとは読まない（区分なし）
      if (ENDS_WITH_HAS.test(clause))
        return /空調|冷暖房|エアコン/.test(clause) ? 'strong' : 'yes';
      return /弱め$/.test(clause) ? 'weak' : 'yes';
    }
    if (key === 'bench') {
      const backrest = BACKREST.test(line);
      const backless = BACKLESS.test(line);
      if (backrest !== backless) return backrest ? 'backrest' : 'backless';
    }
    return 'yes';
  },
  others: new RegExp(ITEM_WORD),
  notDenial: new RegExp(
    String.raw`(?:背もたれ|ひじ掛け|肘掛け)(?:は|が|も)?:?${NONE}$`,
  ),
  loose: {
    keys: new Set(SEAT_ITEMS),
    seat: new RegExp(SEAT_WORD),
    ending: SEAT_ENDING,
  },
};

/**
 * 設備の文から、喫煙・Wi-Fi・空調・椅子の種類の根拠を集める（トイレ・机・自販機と同じ読み方）。
 * 違いは3つ：トイレ・机・自販機の語を含む行は unclear にしない（その行はそれらへの注記と分かる）、
 * 「背もたれなし」「ひじ掛けなし」は席の形の説明なので打ち消しに数えない（「ベンチ・背もたれなし」はベンチあり）、
 * 椅子の種類は、場所の説明・断り書き付きの行（「噴水ひろば周辺に椅子・ベンチ（空席は未確認）」）も読む（2026-12-08 指揮役の決定）。
 * ただし「あり」と読むのは節の終わりが許可の形（SEAT_ENDING）のときだけで、決まった断り書き以外のかっこ・利用できない注記・
 * 後ろに続く別のことがあれば remark、節の語尾が打ち消しなら「無い」（修正1周目で、注記を列挙する方式から許可の形の方式にした）
 */
const otherCache: ReadCache<
  Record<OtherItem, Set<OtherReading | 'remark' | 'unclear'>>
> = new WeakMap();
function readOtherText(spot: Spot) {
  return cached(otherCache, spot.facilities, () =>
    readItemLines(spot, OTHER_ITEMS),
  );
}

export { readItemText, readOtherText, readPowerText, readRoofText };
export type { OtherItem };

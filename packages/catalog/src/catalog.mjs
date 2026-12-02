// 오후상점 상품 기준 데이터.
// - 판매 조건(가격·옵션·온도대·초기 재고)은 서버가 신뢰하는 기준이다. 서버는 이 파일을 그대로 읽어 금액을 다시 계산한다.
// - 편성(오후 한 상, 함께 곁들이면 좋은, 한 줄 소개, 배지, 진열 순서)은 기본값만 여기 두고,
//   MD가 관리자에서 바꾼 값은 상점 세션별 shop_merch 테이블에 저장한다. 읽을 때 mergeMerch로 합친다.
// 브랜드와 상품은 모두 가상이다. 실제 브랜드의 이름·문구·이미지를 쓰지 않는다.
// 타입은 JSDoc으로 붙인다. 빌드 없이 브라우저와 Node가 같은 파일을 읽고, tsc(checkJs)가 검사한다.

/**
 * @typedef {object} Brand
 * @property {string} id
 * @property {string} name
 * @property {string} reading 한글 읽기
 * @property {string} category
 * @property {string} origin
 * @property {string} line 한 줄 소개
 * @property {string} headline 브랜드관 첫 줄
 * @property {string} story 두세 문장
 * @property {[string, string][]} facts [이름, 값] 세 가지
 * @property {string} source 원산지·제조 표시
 * @property {string} keep 보관 안내
 */

/**
 * @typedef {object} Variant
 * @property {string} id
 * @property {string} label
 * @property {number} price 원
 * @property {number} stock 체험 세션의 초기 재고
 */

/**
 * @typedef {object} ProductBase
 * @property {string} id
 * @property {string} brand 브랜드 id
 * @property {string} name
 * @property {string} english
 * @property {string} note
 * @property {string} [guide] 옵션 고르는 법
 * @property {"상온" | "냉장"} temp
 * @property {boolean} gift 선물 포장 가능
 * @property {string} storage
 * @property {string} shelf
 */

/** @typedef {ProductBase & { variants: [string, string, number, number][] }} ProductSource */
/** @typedef {ProductBase & { group: string, variants: Variant[] }} Product */

/**
 * @typedef {object} QuoteLine
 * @property {Pick<Variant, "price">} variant
 * @property {number} qty
 */

/**
 * @typedef {object} Quote
 * @property {number} subtotal
 * @property {number} fee 배송비
 * @property {number} total
 */

/** @typedef {"sets" | "pairs" | "blurbs" | "badges" | "order" | "banner" | "layout" | "detail"} MerchKind */

/**
 * @typedef {object} MerchSet
 * @property {string} id
 * @property {string} title
 * @property {string} line
 * @property {string[]} items SKU 키(상품 id/옵션 id) 2~4개
 */

/**
 * @typedef {object} MerchBanner
 * @property {string} title 1~30자
 * @property {string} line 1~60자
 * @property {string} image bannerImages의 id
 * @property {string} link "sets"(오늘의 오후 한 상 목록) 또는 상품 id
 */

/**
 * @typedef {object} BannerImage
 * @property {string} id
 * @property {string} label 관리자에 보이는 이름
 * @property {string} src 가로 사진
 * @property {string} [mobile] 휴대폰용 세로 사진
 */

/**
 * @typedef {object} Merch
 * @property {MerchBanner | null} banner null이면 첫 번째 한 상을 따른다
 * @property {string[]} layout 홈 영역 순서(homeSections의 id)
 * @property {MerchSet[]} sets
 * @property {Record<string, string[]>} pairs
 * @property {Record<string, string[]>} detail 상품 상세에서 구매 영역 아래에 보일 영역(detailSections의 id) 순서. 빠진 영역은 숨김
 * @property {Record<string, string>} blurbs
 * @property {Record<string, string>} badges
 * @property {string[]} order
 */

/** @typedef {MerchSet[] | MerchBanner | string[] | string} MerchValue */
/** @typedef {{ kind: string, key: string, value: unknown }} MerchRow */

export const shopName = { name: "오후상점", english: "Afternoon Store" };
export const shipping = { threshold: 35000, fee: 3000 };

// 브랜드관(29CM 브랜드 페이지처럼 들어가면 그 브랜드의 느낌이 나는 곳)에 쓰는 문구.
// headline: 브랜드관 첫 줄, story: 두세 문장, facts: 숫자·사실 세 가지(산지·방식·보관처럼 고객이 고르는 근거).
// 색·글꼴은 tokens.css의 [data-brand], 이미지 경로는 아래 imagePath.
/** @type {Brand[]} */
export const brands = [
  {
    id: "uji-hours",
    name: "Uji Hours",
    reading: "우지 아워스",
    category: "말차 디저트",
    origin: "자체 개발",
    line: "말차의 쌉쌀함을 단계별로 고를 수 있게 만든 오후상점의 말차 디저트 브랜드",
    headline: "말차의 진하기를 고르는 시간",
    story:
      "교토 우지의 말차를 받아 국내에서 굽고 거릅니다. 처음 드시는 분과 매일 드시는 분이 찾는 쌉쌀함이 달라서, 같은 찻잎을 블렌딩 비율로 나눠 1·3·5단계로 고를 수 있게 했습니다.",
    facts: [
      ["산지", "교토 우지 말차"],
      ["진하기", "1 · 3 · 5단계"],
      ["보관", "상온, 선물 상자"],
    ],
    source: "말차 산지 일본 교토 우지 · 국내 제조",
    keep: "직사광선과 습기를 피해 상온 보관",
  },
  {
    id: "le-blanc",
    name: "Le Blanc",
    reading: "르 블랑",
    category: "발효 버터",
    origin: "수입",
    line: "크림을 하루 발효해 만든 프랑스 버터. 고소함 뒤에 가벼운 산미가 남습니다",
    headline: "하루를 기다린 크림",
    story:
      "프랑스 서부 목장의 크림을 하루 동안 발효한 뒤 천천히 저어 만듭니다. 고소함 다음에 가벼운 산미가 남아 빵에 얇게 바르는 것만으로 맛이 달라집니다. 냉장 상태 그대로 받으실 수 있게 냉장 포장으로 보냅니다.",
    facts: [
      ["원산지", "프랑스 서부"],
      ["크림 발효", "하루"],
      ["배송", "냉장 포장"],
    ],
    source: "원산지 프랑스 · 오후상점 수입",
    keep: "버터는 0~10℃ 냉장, 쿠키 틴은 상온 보관",
  },
  {
    id: "ceylon-day",
    name: "Ceylon Day",
    reading: "실론 데이",
    category: "홍차",
    origin: "수입",
    line: "스리랑카 고지대 찻잎으로 매일 마시기 좋은 홍차를 고릅니다",
    headline: "매일 우려도 질리지 않는 홍차",
    story:
      "스리랑카 고지대에서 자란 찻잎으로 떫지 않게 우러나는 홍차를 고릅니다. 매일 마실 티백과, 맛을 골라 보는 선물 틴을 함께 둡니다.",
    facts: [
      ["산지", "스리랑카 고지대"],
      ["구성", "티백 10 · 20개, 선물 틴"],
      ["보관", "밀봉해 상온"],
    ],
    source: "원산지 스리랑카 · 오후상점 수입",
    keep: "개봉 후 밀봉해 습기 없는 곳에 상온 보관",
  },
  {
    id: "afternoon-bake",
    name: "오후상점 베이크",
    reading: "오후상점 베이크",
    category: "베이크",
    origin: "자체 개발",
    line: "르 블랑 버터로 작게 나눠 굽는 오후상점의 파운드와 프리저브",
    headline: "들여온 버터로 직접 굽습니다",
    story:
      "오후상점이 수입하는 르 블랑 버터로 파운드를 굽고, 딸기 과육을 살려 프리저브를 졸입니다. 차 한 잔 옆에 두기 좋은 크기로 작게 나눠 만듭니다.",
    facts: [
      ["버터", "르 블랑(프랑스)"],
      ["제조", "국내, 소량"],
      ["보관", "상온, 개봉 후 냉장"],
    ],
    source: "국내 제조 · 버터 르 블랑(프랑스)",
    keep: "상온 보관, 개봉 후에는 냉장",
  },
];

// 이미지 경로 규칙. 파일이 아직 없으면 화면은 브랜드 바탕색 판으로 대신 보여 준다.
// 브랜드·매장은 휴대폰용 세로 사진을 같은 이름 뒤에 -m을 붙여 둔다.
/** @type {Record<"product" | "brand" | "set" | "store", (id: string) => string>} */
export const imagePath = {
  product: (id) => "/img/products/" + id + ".jpg",
  brand: (id) => "/img/brands/" + id + ".jpg",
  set: (id) => "/img/sets/" + id + ".jpg",
  store: (id) => "/img/stores/" + id + ".jpg",
};

// ── 매장 ─────────────────────────────────────────────────────────────────
// 가상 매장이다. 주소·동네 이름·지도·전화번호를 두지 않는다(결정 022).
// 매장과 브랜드는 따로 두고 brands로 연결한다. 연결된 브랜드관에만 '매장에서' 영역이 생기고,
// 매장에서 받을 수 있는 상품(픽업)도 이 연결로 정한다. 문구는 무엇을, 몇 분, 예약이 필요한지만 쓴다.

/**
 * @typedef {object} StoreSpot 자리 안내 한 칸. 입구에서 가까운 순서
 * @property {string} name
 * @property {string} where 매장 안 위치
 * @property {string} note 그 자리에서 하는 것
 */

/**
 * @typedef {object} StoreActivity 매장에서 하는 것
 * @property {"tasting" | "pickup"} id
 * @property {string} title
 * @property {string} summary 브랜드관에 보이는 한 줄
 * @property {string} detail 매장 페이지 설명
 * @property {[string, string][]} facts [이름, 값] 시간·예약 여부
 * @property {string} action 매장 페이지 버튼 이름
 */

/**
 * @typedef {object} Store
 * @property {string} id
 * @property {string} name
 * @property {string} line 매장 페이지 첫 줄
 * @property {string[]} brands 매장에 자리가 있는 브랜드 id
 * @property {[string, string][]} hours [이름, 시간] 한국 시간
 * @property {StoreSpot[]} spots
 * @property {StoreActivity[]} activities
 * @property {PickupRule} pickup
 */

/**
 * @typedef {object} PickupRule 픽업 시간 규칙(한국 시간). 매장 페이지의 픽업 시간 문구도 이 값으로 만든다
 * @property {string} first 첫 픽업 시간 "HH:MM"
 * @property {string} last 마지막 픽업 시간 "HH:MM"
 * @property {number} step 간격(분)
 * @property {number} lead 주문 시각부터 고를 수 있는 가장 이른 시간까지(분)
 * @property {number} days 오늘부터 고를 수 있는 날 수(2 = 오늘·내일)
 */

/** @type {PickupRule} */
const teaHousePickup = {
  first: "11:30",
  last: "19:30",
  step: 30,
  lead: 60,
  days: 2,
};

/** @type {Store[]} */
export const stores = [
  {
    id: "uji-hours-tea-house",
    name: "Uji Hours 티 하우스",
    line: "Uji Hours 단독 매장. 말차 진하기를 마셔 보고 고르고, 웹에서 주문한 상품을 받습니다.",
    brands: ["uji-hours"],
    hours: [
      ["매장", "매일 11:00~20:00"],
      ["시음", "12:00~19:00 · 예약"],
      [
        "픽업",
        `${teaHousePickup.first}~${teaHousePickup.last} · ${teaHousePickup.step}분 단위`,
      ],
    ],
    spots: [
      {
        name: "픽업 선반",
        where: "입구 옆",
        note: "웹에서 주문한 상품을 받습니다",
      },
      {
        name: "시음 바",
        where: "안쪽",
        note: "진하기 1·3·5단계를 한 잔씩 비교합니다",
      },
    ],
    activities: [
      {
        id: "tasting",
        title: "진하기 비교 시음",
        summary: "1·3·5단계를 한 잔씩 비교, 15분 · 예약",
        detail:
          "같은 찻잎으로 블렌딩 비율만 다른 1·3·5단계 말차를 한 잔씩 마셔 보고, 파우더를 고를 단계를 정합니다.",
        facts: [
          ["시간", "15분"],
          ["예약", "필요"],
          ["운영", "12:00~19:00"],
        ],
        action: "시음 예약",
      },
      {
        id: "pickup",
        title: "매장 픽업",
        summary: "웹에서 주문하고 매장에서 받기 · 배송비 없음",
        detail:
          "웹에서 주문할 때 받을 시간을 고르고, 그 시간에 픽업 선반에서 받습니다. 주문한 시각 1시간 뒤부터 오늘과 내일 중에 고릅니다.",
        facts: [
          [
            "시간",
            `${teaHousePickup.first}~${teaHousePickup.last}, ${teaHousePickup.step}분 단위`,
          ],
          ["배송비", "없음"],
        ],
        action: "매장 픽업 주문",
      },
    ],
    pickup: teaHousePickup,
  },
];

// 없는 브랜드를 연결하면 불러오는 순간 실패한다(상품의 brandOf와 같다).
for (const s of stores)
  for (const id of s.brands)
    if (!brands.some((b) => b.id === id))
      throw new Error("매장에 연결한 브랜드가 없다: " + id);

/**
 * @param {string} id
 * @returns {Store | undefined}
 */
export function store(id) {
  return stores.find((s) => s.id === id);
}

/**
 * 이 매장에서 받을 수 있는 상품인가. 상품의 브랜드에 매장 자리가 있으면 받을 수 있다(결정 022)
 * @param {Pick<Store, "brands">} s
 * @param {Pick<ProductBase, "brand">} product
 */
export function canPickup(s, product) {
  return s.brands.includes(product.brand);
}

const KST = 9 * 60 * 60_000;
/** @param {number} n */
const pad = (n) => String(n).padStart(2, "0");
/** @param {string} hhmm */
const minutesOf = (hhmm) =>
  Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * 지금 고를 수 있는 픽업 시간, 이른 순. 값은 한국 시간 "YYYY-MM-DDTHH:mm+09:00"이다.
 * 주문 시각은 분 단위로 본다(18:30:59 주문도 18:30 주문이라 19:30을 고를 수 있다).
 * 서버는 받은 픽업 시간이 이 목록에 있는지로 검사한다. 화면과 서버가 같은 함수를 쓴다.
 * @param {Pick<Store, "pickup">} s
 * @param {Date} now
 * @returns {string[]}
 */
export function pickupSlots(s, now) {
  const { first, last, step, lead, days } = s.pickup;
  const minute = Math.floor(now.getTime() / 60_000) * 60_000;
  // 한국 시간의 날짜를 UTC 읽기 함수로 꺼낸다
  const today = new Date(minute + KST);
  /** @type {string[]} */
  const slots = [];
  for (let d = 0; d < days; d++) {
    const midnight = Date.UTC(
      today.getUTCFullYear(),
      today.getUTCMonth(),
      today.getUTCDate() + d,
    );
    for (let m = minutesOf(first); m <= minutesOf(last); m += step) {
      if (midnight + m * 60_000 - KST < minute + lead * 60_000) continue;
      const day = new Date(midnight);
      slots.push(
        `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}T${pad(Math.floor(m / 60))}:${pad(m % 60)}+09:00`,
      );
    }
  }
  return slots;
}

/**
 * 이 브랜드의 자리가 있는 매장
 * @param {string} brandId
 * @returns {Store[]}
 */
export function storesOf(brandId) {
  return stores.filter((s) => s.brands.includes(brandId));
}

// variants: [옵션 id, 표시 이름, 가격, 초기 재고]
// 초기 재고에 품절(얼 그레이 20개 0)과 품절 임박(말차 휘낭시에 2)을 하나씩 둔다. 관리자에 할 일이 생기게 하려는 값이다.
/** @type {Product[]} */
export const products = /** @satisfies {ProductSource[]} */ ([
  {
    id: "matcha-financier",
    brand: "uji-hours",
    name: "말차 휘낭시에 4개입",
    english: "Matcha Financier",
    note: "말차를 반죽에 넉넉히 넣고 가장자리만 노릇하게 구웠습니다. 겉은 바삭하고 속은 촉촉해 차 한 잔과 두 개면 오후가 충분합니다.",
    temp: "상온",
    gift: true,
    storage: "직사광선을 피해 상온 보관",
    shelf: "제조일로부터 21일",
    variants: [["box4", "상자", 18000, 2]],
  },
  {
    id: "matcha-baum",
    brand: "uji-hours",
    name: "말차 바움쿠헨 3개입",
    english: "Matcha Baumkuchen",
    note: "얇은 결을 한 겹씩 쌓아 구운 말차 바움쿠헨. 결마다 말차 향이 고르게 배어 있어 얇게 잘라 나눠 먹기 좋습니다.",
    temp: "상온",
    gift: true,
    storage: "직사광선을 피해 상온 보관",
    shelf: "제조일로부터 30일",
    variants: [["box3", "상자", 19000, 8]],
  },
  {
    id: "matcha-powder",
    brand: "uji-hours",
    name: "말차 파우더 30g",
    english: "Matcha Powder",
    note: "라테와 베이킹에 쓰는 말차 파우더. 같은 찻잎을 블렌딩 비율로 나눠 쌉쌀한 정도를 1·3·5단계로 고를 수 있습니다.",
    guide:
      "처음이라면 3단계를 권합니다. 우유에 타서 드신다면 1단계도 충분히 진하고, 물에 타서 쌉쌀함을 즐기신다면 5단계가 맞습니다.",
    temp: "상온",
    gift: false,
    storage: "개봉 후 밀봉해 냉장 보관하면 색과 향이 오래갑니다",
    shelf: "제조일로부터 12개월",
    variants: [
      ["level1", "1단계 · 부드럽게", 24000, 6],
      ["level3", "3단계 · 기본", 24000, 9],
      ["level5", "5단계 · 진하게", 24000, 4],
    ],
  },
  {
    id: "butter",
    brand: "le-blanc",
    name: "발효 버터 250g",
    english: "Cultured Butter",
    note: "크림을 발효한 뒤 천천히 저어 만든 버터. 빵에 얇게 바르면 고소함 다음에 가벼운 산미가 남습니다. 가염은 굵은 소금 알갱이가 씹힙니다.",
    temp: "냉장",
    gift: false,
    storage: "0~10℃ 냉장 보관 · 냉장 포장으로 발송",
    shelf: "제조일로부터 120일",
    variants: [
      ["unsalted", "무염", 15900, 12],
      ["salted", "가염", 16900, 7],
    ],
  },
  {
    id: "butter-cookie",
    brand: "le-blanc",
    name: "버터 쿠키 틴",
    english: "Butter Cookie Tin",
    note: "르 블랑 버터 비율을 높여 구운 쿠키를 틴에 담았습니다. 상온으로 오래 두고 꺼내 먹기 좋고, 다 먹은 틴은 차 보관함이 됩니다.",
    temp: "상온",
    gift: true,
    storage: "뚜껑을 닫아 상온 보관",
    shelf: "제조일로부터 6개월",
    variants: [["tin", "틴", 22000, 10]],
  },
  {
    id: "tea",
    brand: "ceylon-day",
    name: "얼 그레이",
    english: "Earl Grey",
    note: "실론 홍차에 베르가모트 향을 은은하게 더했습니다. 진하게 우려도 떫지 않아 버터 파운드나 말차 디저트와 잘 맞습니다.",
    temp: "상온",
    gift: false,
    storage: "개봉 후 밀봉해 상온 보관",
    shelf: "제조일로부터 24개월",
    variants: [
      ["ten", "티백 10개", 12000, 7],
      ["twenty", "티백 20개", 21000, 0],
    ],
  },
  {
    id: "tea-gift",
    brand: "ceylon-day",
    name: "실론 홍차 선물 틴 3종",
    english: "Ceylon Tea Trio",
    note: "얼 그레이, 실론 블랙, 밀크티용 블렌드를 작은 틴 세 개에 나눠 담았습니다. 홍차를 막 시작하는 분께 맛을 고르는 재미를 드리는 선물입니다.",
    temp: "상온",
    gift: true,
    storage: "개봉 후 밀봉해 상온 보관",
    shelf: "제조일로부터 24개월",
    variants: [["tin3", "선물 틴", 28000, 5]],
  },
  {
    id: "cake",
    brand: "afternoon-bake",
    name: "버터 파운드 220g",
    english: "Butter Pound",
    note: "르 블랑 발효 버터로 구운 파운드. 노릇한 가장자리와 촘촘한 속살이라 한 조각씩 잘라 오후의 차에 곁들이기 좋습니다.",
    temp: "상온",
    gift: false,
    storage: "상온 보관, 개봉 후 냉장",
    shelf: "제조일로부터 10일",
    variants: [["half", "한 개", 10000, 9]],
  },
  {
    id: "jam",
    brand: "afternoon-bake",
    name: "딸기 프리저브 120g",
    english: "Strawberry Preserve",
    note: "딸기 과육을 살려 졸인 프리저브. 버터를 바른 파운드나 따뜻한 토스트, 플레인 요거트에 올려 드세요.",
    temp: "상온",
    gift: false,
    storage: "상온 보관, 개봉 후 냉장해 2주 안에",
    shelf: "제조일로부터 12개월",
    variants: [["small", "한 병", 8500, 8]],
  },
]).map((product) => ({
  ...product,
  // 필터와 카드 위 작은 글씨는 group을 쓴다. 브랜드 이름으로 둔다.
  group: brandOf(product).name,
  variants: product.variants.map(([id, label, price, stock]) => ({
    id,
    label,
    price,
    stock,
  })),
}));

/**
 * 상품 데이터가 없는 브랜드를 가리키면 불러오는 순간 실패한다.
 * @param {Pick<ProductBase, "brand">} product
 * @returns {Brand}
 */
function brandOf(product) {
  const found = brands.find((b) => b.id === product.brand);
  if (!found) throw new Error("브랜드가 없다: " + product.brand);
  return found;
}
/**
 * @param {string} id
 * @returns {Brand | undefined}
 */
export function brand(id) {
  return brands.find((b) => b.id === id);
}

/**
 * 주문 금액. 서버는 화면이 보낸 금액을 믿지 않고 이 함수로 다시 계산한다.
 * 매장 픽업이면 배송비가 없다.
 * @param {QuoteLine[]} lines
 * @param {{ pickup?: boolean }} [receive]
 * @returns {Quote}
 */
export function quote(lines, receive = {}) {
  const subtotal = lines.reduce(
    (sum, line) => sum + line.variant.price * line.qty,
    0,
  );
  const fee =
    !receive.pickup && subtotal && subtotal < shipping.threshold
      ? shipping.fee
      : 0;
  return { subtotal, fee, total: subtotal + fee };
}

// ── MD 편성 ──────────────────────────────────────────────────────────────
// 추천 알고리즘이 아니라 MD가 고른 편성이다. 아래는 기본값이고, 관리자에서 바꾼 값이 있으면 그 값을 쓴다.
// shop_merch 행 하나 = (kind, key, value). kind별 key와 value:
//   sets   key "all"       value [{ id, title, line, items: [SKU 키 2~4개] }] 1~3개
//   pairs  key 상품 id     value [상품 id 0~3개]
//   blurbs key 상품 id     value 한 줄 소개 문자열(1~50자)
//   badges key 상품 id     value badgeOptions 중 하나, 또는 ""(배지 없음)
//   order  key "all"       value [상품 id] 진열 순서(빠진 상품은 기본 순서대로 뒤에 붙인다)
//   banner key "all"       value { title, line, image, link } 홈 배너. 행이 없으면 첫 번째 한 상을 따른다
//   layout key "all"       value [홈 영역 id] 영역 순서(빠진 영역은 기본 순서대로 뒤에 붙인다)
//   detail key 상품 id     value [상세 영역 id 0~2개] 보일 영역과 순서(빠진 영역은 숨긴다)
/** @type {MerchKind[]} */
export const merchKinds = [
  "sets",
  "pairs",
  "blurbs",
  "badges",
  "order",
  "banner",
  "layout",
  "detail",
];
/** @type {string[]} */
export const badgeOptions = ["신상품", "선물 추천", "한정"];

// 홈 배너에 고를 수 있는 준비된 가로 사진. 이미지 업로드는 받지 않는다.
/** @type {BannerImage[]} */
export const bannerImages = [
  {
    id: "home",
    label: "오후의 차 한 상 (홈 기본 사진)",
    src: "/img/home/hero.jpg",
    mobile: "/img/home/hero-m.jpg",
  },
  .../** @type {[string, string][]} */ ([
    ["matcha-earl-grey", "말차와 얼 그레이"],
    ["butter-table", "버터를 가장 맛있게"],
    ["gift-tins", "선물하기 좋은 오후"],
  ]).map(([id, title]) => ({
    id: "set-" + id,
    label: `한 상 사진 · ${title}`,
    src: imagePath.set(id),
  })),
  ...brands.map((b) => ({
    id: "brand-" + b.id,
    label: `${b.name} 브랜드 사진`,
    src: imagePath.brand(b.id),
    mobile: imagePath.brand(b.id).replace(/\.jpg$/, "-m.jpg"),
  })),
];
// 홈에서 위치를 바꿀 수 있는 영역. 상단 소개와 배너는 맨 위에 고정이다.
/** @type {{ id: string, label: string }[]} */
export const homeSections = [
  { id: "sets", label: "오늘의 오후 한 상" },
  { id: "brands", label: "브랜드" },
  { id: "gift", label: "선물하기 좋은" },
  { id: "all", label: "전체 상품" },
];

// 상품 상세에서 순서와 표시 여부를 바꿀 수 있는 영역. 사진·옵션·가격·구매 영역은 위에 고정이다.
/** @type {{ id: string, label: string }[]} */
export const detailSections = [
  { id: "pairs", label: "함께 곁들이면 좋은" },
  { id: "story", label: "브랜드 이야기" },
];

/** @type {Merch} */
export const merchDefaults = {
  banner: null,
  layout: homeSections.map((s) => s.id),
  sets: [
    {
      id: "matcha-earl-grey",
      title: "말차와 얼 그레이",
      line: "쌉쌀한 말차 휘낭시에에 베르가모트 향 홍차 한 잔",
      items: ["matcha-financier/box4", "tea/ten"],
    },
    {
      id: "butter-table",
      title: "버터를 가장 맛있게",
      line: "발효 버터를 바른 파운드 한 조각, 딸기 프리저브를 조금",
      items: ["butter/unsalted", "cake/half", "jam/small"],
    },
    {
      id: "gift-tins",
      title: "선물하기 좋은 오후",
      line: "상온으로 오래 두고 나눠 먹기 좋은 틴 두 개",
      items: ["tea-gift/tin3", "butter-cookie/tin"],
    },
  ],
  // 브랜드를 넘나들게 고른다: 말차 디저트 → 홍차, 버터 → 파운드·프리저브
  pairs: {
    "matcha-financier": ["tea", "butter-cookie", "matcha-baum"],
    "matcha-baum": ["tea", "matcha-financier"],
    "matcha-powder": ["cake", "matcha-financier"],
    butter: ["cake", "jam", "tea"],
    "butter-cookie": ["tea", "matcha-baum"],
    tea: ["cake", "matcha-financier", "butter-cookie"],
    "tea-gift": ["butter-cookie", "matcha-baum"],
    cake: ["butter", "jam", "tea"],
    jam: ["cake", "butter"],
  },
  detail: Object.fromEntries(
    products.map((p) => [p.id, detailSections.map((s) => s.id)]),
  ),
  blurbs: {
    "matcha-financier": "가장자리는 바삭, 속은 촉촉한 말차",
    "matcha-baum": "결마다 말차 향이 밴 얇은 바움쿠헨",
    "matcha-powder": "쌉쌀함을 1·3·5단계로 고르는 말차",
    butter: "고소함 뒤에 가벼운 산미, 냉장 배송",
    "butter-cookie": "버터 향이 진한 쿠키, 틴은 차 보관함으로",
    tea: "떫지 않게 우러나는 베르가모트 홍차",
    "tea-gift": "세 가지 맛을 골라 마시는 홍차 선물",
    cake: "르 블랑 버터로 구운 촘촘한 파운드",
    jam: "과육을 살려 졸인 딸기 프리저브",
  },
  badges: {
    "matcha-baum": "신상품",
    "tea-gift": "선물 추천",
    "butter-cookie": "선물 추천",
  },
  order: [
    "matcha-financier",
    "butter",
    "tea",
    "cake",
    "matcha-baum",
    "butter-cookie",
    "tea-gift",
    "matcha-powder",
    "jam",
  ],
};

const productIds = new Set(products.map((p) => p.id));
const skuKeys = new Set(
  products.flatMap((p) => p.variants.map((v) => p.id + "/" + v.id)),
);
/**
 * @param {unknown} id
 * @returns {id is string}
 */
const isProductId = (id) => typeof id === "string" && productIds.has(id);
/**
 * @param {unknown} key
 * @returns {key is string}
 */
const isSkuKey = (key) => typeof key === "string" && skuKeys.has(key);
/**
 * @param {unknown} value
 * @param {number} max
 */
const text = (value, max) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.trim().length <= max
    ? value.trim()
    : undefined;
/** @param {unknown[]} list */
const unique = (list) => new Set(list).size === list.length;
/**
 * 객체가 아니면 undefined(`value?.name`과 같다)
 * @param {unknown} value
 * @param {string} name
 * @returns {unknown}
 */
const field = (value, name) =>
  typeof value === "object" && value !== null
    ? /** @type {Record<string, unknown>} */ (value)[name]
    : undefined;

/**
 * 고른 id를 앞에 두고 빠진 것은 기본 순서대로 뒤에 붙인다. 모르는 id와 중복은 버린다
 * @param {unknown[]} value
 * @param {string[]} all 기본 순서
 * @returns {string[]}
 */
function ordered(value, all) {
  const ids = value.filter(
    /** @returns {id is string} */ (id) =>
      typeof id === "string" && all.includes(id),
  );
  const listed = ids.filter((id, i) => ids.indexOf(id) === i);
  return [...listed, ...all.filter((id) => !listed.includes(id))];
}

/**
 * @param {unknown} value
 * @returns {MerchBanner | undefined}
 */
function cleanBanner(value) {
  const title = text(field(value, "title"), 30);
  const line = text(field(value, "line"), 60);
  const image = field(value, "image");
  const link = field(value, "link");
  if (
    !title ||
    !line ||
    !bannerImages.some((i) => i.id === image) ||
    !(link === "sets" || isProductId(link))
  )
    return;
  return { title, line, image: /** @type {string} */ (image), link };
}

/**
 * @param {unknown} set
 * @returns {MerchSet | undefined}
 */
function cleanSet(set) {
  const id = field(set, "id");
  const title = text(field(set, "title"), 30);
  const line = text(field(set, "line"), 60);
  const items = field(set, "items");
  if (
    !title ||
    !line ||
    typeof id !== "string" ||
    !/^[a-z0-9-]{1,40}$/.test(id) ||
    !Array.isArray(items) ||
    items.length < 2 ||
    items.length > 4 ||
    !unique(items) ||
    !items.every(isSkuKey)
  )
    return;
  return { id, title, line, items: [...items] };
}

// 편성 값 하나를 검사해 정리한 값을 돌려준다. 맞지 않으면 undefined.
// 읽을 때는 오래된 행(삭제된 상품 등)이 상점을 깨지 않게 걸러내고, 편성 쓰기 API는 같은 함수로 입력을 거절한다.
/**
 * @param {string} kind
 * @param {string} key
 * @param {unknown} value
 * @returns {MerchValue | undefined}
 */
export function cleanMerch(kind, key, value) {
  if (kind === "sets") {
    if (key !== "all" || !Array.isArray(value)) return;
    if (value.length < 1 || value.length > 3) return;
    /** @type {MerchSet[]} */
    const sets = [];
    for (const set of /** @type {unknown[]} */ (value)) {
      const clean = cleanSet(set);
      if (!clean) return;
      sets.push(clean);
    }
    if (!unique(sets.map((s) => s.id))) return;
    return sets;
  }
  if (kind === "order") {
    if (key !== "all" || !Array.isArray(value)) return;
    return ordered(value, merchDefaults.order);
  }
  if (kind === "layout") {
    if (key !== "all" || !Array.isArray(value)) return;
    return ordered(value, merchDefaults.layout);
  }
  if (kind === "banner") return key === "all" ? cleanBanner(value) : undefined;
  if (!productIds.has(key)) return;
  if (kind === "pairs") {
    if (!Array.isArray(value)) return;
    const ids = /** @type {unknown[]} */ (value).filter(isProductId);
    if (
      ids.length !== value.length ||
      ids.length > 3 ||
      !unique(ids) ||
      ids.includes(key)
    )
      return;
    return ids;
  }
  if (kind === "detail") {
    if (!Array.isArray(value)) return;
    const shown = /** @type {unknown[]} */ (value).filter(
      /** @returns {id is string} */ (id) =>
        detailSections.some((s) => s.id === id),
    );
    return shown.length === value.length && unique(shown) ? shown : undefined;
  }
  if (kind === "blurbs") return text(value, 50);
  if (kind === "badges")
    return typeof value === "string" &&
      (value === "" || badgeOptions.includes(value))
      ? value
      : undefined;
}

// 기본 편성 위에 저장된 편성 행을 덮어쓴다. rows: [{ kind, key, value }]
/**
 * @param {MerchRow[]} [rows]
 * @returns {Merch}
 */
export function mergeMerch(rows = []) {
  const merged = structuredClone(merchDefaults);
  for (const { kind, key, value } of rows) {
    const clean = cleanMerch(kind, key, value);
    if (clean === undefined) continue;
    if (kind === "sets") merged.sets = /** @type {MerchSet[]} */ (clean);
    else if (kind === "order") merged.order = /** @type {string[]} */ (clean);
    else if (kind === "layout") merged.layout = /** @type {string[]} */ (clean);
    else if (kind === "banner")
      merged.banner = /** @type {MerchBanner} */ (clean);
    else if (kind === "pairs")
      merged.pairs[key] = /** @type {string[]} */ (clean);
    else if (kind === "detail")
      merged.detail[key] = /** @type {string[]} */ (clean);
    else if (kind === "blurbs")
      merged.blurbs[key] = /** @type {string} */ (clean);
    else if (kind === "badges")
      merged.badges[key] = /** @type {string} */ (clean);
  }
  // 빈 배지("")는 "기본 배지를 뗐다"는 뜻이다. 합친 결과에서는 키를 뺀다
  merged.badges = Object.fromEntries(
    Object.entries(merged.badges).filter(([, badge]) => badge),
  );
  return merged;
}

// 홈 배너로 보일 값. 배너를 따로 편성하지 않았으면 첫 번째 한 상의 제목·소개, 홈 사진, 한 상 목록 연결이다.
/**
 * @param {Pick<Merch, "banner" | "sets">} merch
 * @returns {MerchBanner}
 */
export function bannerOf(merch) {
  if (merch.banner) return merch.banner;
  const first = merch.sets[0];
  return {
    title: first?.title ?? shopName.name,
    line: first?.line ?? "",
    image: "home",
    link: "sets",
  };
}

// ── 샘플 주문서 ──────────────────────────────────────────────────────────
/** @type {string[]} */
export const addresses = [
  "샘플 집 · 오후길 1, 101호",
  "샘플 사무실 · 오후길 2, 202호",
];
/** @type {string[]} */
export const deliveryNotes = ["문 앞에 놓아 주세요", "경비실에 맡겨 주세요"];

// ── 상품 이미지 자리 ─────────────────────────────────────────────────────
// 브랜드 바탕색 판 위에 상품 사진을 얹는다. 사진이 아직 없으면(404) 사진을 숨기고,
// 판에 브랜드명과 상품명만 조용히 남긴다(가짜 포장 그림을 그리지 않는다). 스타일은 pack.css.
/** @param {Product} p */
export function art(p) {
  const b = brandOf(p);
  return `<div class="art" data-brand="${b.id}" data-product="${p.id}"><span class="art-label" aria-hidden="true"><span class="art-brand">${b.name}</span><span class="art-name">${p.english}</span></span><img src="${imagePath.product(p.id)}" alt="${p.name}" loading="lazy" onerror="this.remove()"></div>`;
}
